/* gui_gl_backend */

#include "gui_gl.h"
#include "gui_gl_context.c"

/* plumbing */

static zan_gl_api gl;
#define ZGL_MAX 0x8008
#define ZGL_FUNC_ADD 0x8006
static void (*zgl_blend_equation)(zgl_enum);
static int g_gl_state = 0;   /* 0 untried, 1 ready, -1 unusable */

#define ZGL_IF 38
#define ZGL_RING_SLOTS 4

typedef enum {
    ZGL_MODE_NONE = 0,
    ZGL_MODE_BLEND,     /* unified shapes + text, source-over / dual-source LCD */
    ZGL_MODE_REPLACE,
    ZGL_MODE_UNION
} zgl_mode;

#define ZGL_K_RECT    0
#define ZGL_K_CIRCLE  1
#define ZGL_K_RADIAL  2
#define ZGL_K_SECTOR  3
#define ZGL_K_CAPSULE 4
#define ZGL_K_TEXT1   5
#define ZGL_K_TEXT4   6
#define ZGL_K_UNION   7
#define ZGL_K_TEXTRGBA 9
#define ZGL_K_SURFACE 8
#define ZGL_K_BITMAP  10
#define ZGL_K_SHADOW  11
#define ZGL_K_SURFACE_FAST 12
#define ZGL_K_LAYER   13

#define ZGL_TILE 64

typedef struct {
    zgl_uint tex, fbo;
    zgl_uint cov_tex, cov_fbo;
    int w, h;
    int gpu_ahead;
    int cpu_ahead;
    int opaque_dst;
    unsigned char *shadow;
    int shadow_valid;
    int base_kind;         /* 0=unknown, 1=clear_color, 2=snapshot */
    int base_slot;
    uint64_t base_gen;
    u32 base_color;
    int base_x0, base_y0, base_x1, base_y1;
    uint64_t mut_tiles[32]; /* 64x32 spatial tile dirty mask over [0..w, 0..h] */
} zgl_target;

static zgl_target g_zgl_targets[64];
static uint64_t g_zgl_snap_gen = 1;

static void zgl_target_invalidate_base(zgl_target *t) {
    if (!t) return;
    t->base_kind = 0;
    memset(t->mut_tiles, 0xFF, sizeof(t->mut_tiles));
}

static void zgl_target_reset_base_clear(zgl_target *t, u32 color) {
    if (!t) return;
    t->base_kind = 1;
    t->base_slot = -1;
    t->base_gen = 0;
    t->base_color = color;
    t->base_x0 = 0;
    t->base_y0 = 0;
    t->base_x1 = t->w;
    t->base_y1 = t->h;
    memset(t->mut_tiles, 0, sizeof(t->mut_tiles));
}

static void zgl_target_reset_base_snap(zgl_target *t, int slot, uint64_t gen,
                                       int x0, int y0, int x1, int y1) {
    if (!t) return;
    t->base_kind = 2;
    t->base_slot = slot;
    t->base_gen = gen;
    t->base_color = 0;
    t->base_x0 = x0;
    t->base_y0 = y0;
    t->base_x1 = x1;
    t->base_y1 = y1;
    memset(t->mut_tiles, 0, sizeof(t->mut_tiles));
}

static void zgl_target_mark_dirty(zgl_target *t, int x0, int y0, int x1, int y1) {
    if (!t || t->base_kind == 0 || t->w <= 0 || t->h <= 0) return;
    if (x0 < 0) x0 = 0;
    if (y0 < 0) y0 = 0;
    if (x1 > t->w) x1 = t->w;
    if (y1 > t->h) y1 = t->h;
    if (x1 <= x0 || y1 <= y0) return;
    int tx0 = (int)(((int64_t)x0 * 64) / t->w);
    int tx1 = (int)(((int64_t)(x1 - 1) * 64) / t->w);
    int ty0 = (int)(((int64_t)y0 * 32) / t->h);
    int ty1 = (int)(((int64_t)(y1 - 1) * 32) / t->h);
    if (tx0 < 0) tx0 = 0;
    if (tx1 > 63) tx1 = 63;
    if (ty0 < 0) ty0 = 0;
    if (ty1 > 31) ty1 = 31;
    uint64_t mask = (tx1 - tx0 >= 63)
        ? ~((uint64_t)0)
        : ((((uint64_t)1 << (tx1 - tx0 + 1)) - 1) << tx0);
    for (int ty = ty0; ty <= ty1; ty++) {
        t->mut_tiles[ty] |= mask;
    }
}

static int zgl_target_tiles_clean(const zgl_target *t, int x0, int y0, int x1, int y1) {
    if (!t || t->base_kind == 0 || t->w <= 0 || t->h <= 0) return 0;
    if (x0 < t->base_x0 || y0 < t->base_y0 || x1 > t->base_x1 || y1 > t->base_y1) return 0;
    if (x1 <= x0 || y1 <= y0) return 1;
    int tx0 = (int)(((int64_t)x0 * 64) / t->w);
    int tx1 = (int)(((int64_t)(x1 - 1) * 64) / t->w);
    int ty0 = (int)(((int64_t)y0 * 32) / t->h);
    int ty1 = (int)(((int64_t)(y1 - 1) * 32) / t->h);
    if (tx0 < 0) tx0 = 0;
    if (tx1 > 63) tx1 = 63;
    if (ty0 < 0) ty0 = 0;
    if (ty1 > 31) ty1 = 31;
    uint64_t mask = (tx1 - tx0 >= 63)
        ? ~((uint64_t)0)
        : ((((uint64_t)1 << (tx1 - tx0 + 1)) - 1) << tx0);
    for (int ty = ty0; ty <= ty1; ty++) {
        if (t->mut_tiles[ty] & mask) return 0;
    }
    return 1;
}

/* Like the CPU cache, slots are global and the latest capture owns the slot. */
typedef struct {
    zgl_uint tex, fbo;
    int sid, x, y, w, h, opaque;
    uint64_t gen;
} zgl_snapshot;
static zgl_snapshot g_zgl_snapshots[ZAN_SNAP_CACHE_MAX_SLOTS];

static void zgl_snapshot_drop(zgl_snapshot *c) {
    if (c->fbo) gl.DeleteFramebuffers(1, &c->fbo);
    if (c->tex) gl.DeleteTextures(1, &c->tex);
    memset(c, 0, sizeof(*c));
}

static void zgl_snapshots_drop_surface(int sid) {
    for (int i = 0; i < ZAN_SNAP_CACHE_MAX_SLOTS; i++) {
        zgl_snapshot *c = &g_zgl_snapshots[i];
        if (c->fbo && c->sid == sid) zgl_snapshot_drop(c);
    }
}

/* GPU 模糊缓存：按 slot 复用 Dual-Kawase 结果纹理，共用单张 blur_cache_fbo 避免切肤时反复建 FBO 与同步 CheckFramebufferStatus 阻塞管线。 */
#define ZGL_BLUR_CACHE_SLOTS 64
typedef struct {
    zgl_uint tex;
    int valid;
    int sid, x, y, w, h, radius;
    int bw, bh;
    int cap_w, cap_h;
    float cu0, cv0, cu1, cv1;
    int base_kind;
    int base_slot;
    uint64_t base_gen;
    u32 base_color;
} zgl_blur_cache_entry;
static zgl_blur_cache_entry g_zgl_blurs[ZGL_BLUR_CACHE_SLOTS];

static void zgl_blur_cache_drop(zgl_blur_cache_entry *c) {
    if (c->tex) gl.DeleteTextures(1, &c->tex);
    memset(c, 0, sizeof(*c));
}

static void zgl_blurs_drop_surface(int sid) {
    for (int i = 0; i < ZGL_BLUR_CACHE_SLOTS; i++) {
        if (g_zgl_blurs[i].tex && g_zgl_blurs[i].sid == sid)
            zgl_blur_cache_drop(&g_zgl_blurs[i]);
    }
}

static void zgl_blurs_drop_all(void) {
    for (int i = 0; i < ZGL_BLUR_CACHE_SLOTS; i++) {
        if (g_zgl_blurs[i].tex)
            zgl_blur_cache_drop(&g_zgl_blurs[i]);
    }
}

static struct {
    zgl_uint prog_shape, vao[ZGL_RING_SLOTS], vbo[ZGL_RING_SLOTS];
    zgl_uint prog_blur, prog_blur_comp, blur_vao;
    zgl_int  u_viewport_shape, u_atlas1, u_atlas4, u_coverage,
             u_destination, u_straight_over;
    zgl_int  u_blur_tex, u_blur_uvrect, u_blur_step, u_blur_clamp, u_blur_mode;
    zgl_int  u_bcomp_tex, u_bcomp_vp, u_bcomp_rect, u_bcomp_uvrect, u_bcomp_shape, u_bcomp_clip;
    zgl_uint blur_tex[2], blur_fbo[2];
    zgl_uint blur_cache_fbo;
    int      blur_cache_fbo_checked;
    int      blur_cap_w, blur_cap_h;
    zgl_uint atlas1, atlas4;
    zgl_int  u_atlas2;
    zgl_uint bitmap_tex;
    float   *verts;
    size_t   count, cap;             /* in floats */
    size_t   vbo_cap_quads[ZGL_RING_SLOTS];
    int      ring_idx;
    int      has_shader_over;
    float    over_x0, over_y0, over_x1, over_y1;
    float    over_sum_area;
    zgl_mode mode;
    zan_surface_t *target;
    int      is_gles;
    /* Lightweight GL state cache to avoid redundant driver calls across flushes */
    zgl_uint st_fbo;
    zgl_uint st_prog;
    zgl_uint st_vao;
    int      st_vp_w, st_vp_h;
    int      st_shape_vp_w, st_shape_vp_h;
    int      st_blend;     /* 0=unknown, 1=off, 2=unified_blend, 4=union_max */
    int      st_atlases_bound;
    int      st_straight_over;
} g_zgl;

static void zgl_invalidate_state(void) {
    g_zgl.st_fbo = 0;
    g_zgl.st_prog = 0;
    g_zgl.st_vao = 0;
    g_zgl.st_vp_w = 0;
    g_zgl.st_vp_h = 0;
    g_zgl.st_shape_vp_w = 0;
    g_zgl.st_shape_vp_h = 0;
    g_zgl.st_blend = 0;
    g_zgl.st_atlases_bound = 0;
}

#include "gui_gl_shaders.c"

static zgl_target *zgl_target_of(zan_surface_t *s) {
    if (s->id < 0 || s->id >= (int)(sizeof(g_zgl_targets) / sizeof(g_zgl_targets[0])))
        return NULL;
    zgl_target *t = &g_zgl_targets[s->id];
    if (t->fbo && (t->w != s->width || t->h != s->height)) {
        if (g_zgl.st_fbo == t->fbo || g_zgl.st_fbo == t->cov_fbo) g_zgl.st_fbo = 0;
        zgl_snapshots_drop_surface(s->id);
        gl.DeleteFramebuffers(1, &t->fbo);
        gl.DeleteTextures(1, &t->tex);
        if (t->cov_fbo) gl.DeleteFramebuffers(1, &t->cov_fbo);
        if (t->cov_tex) gl.DeleteTextures(1, &t->cov_tex);
        free(t->shadow);
        memset(t, 0, sizeof(*t));
    }
    if (!t->fbo) {
        gl.GenTextures(1, &t->tex);
        gl.BindTexture(ZGL_TEXTURE_2D, t->tex);
        gl.TexParameteri(ZGL_TEXTURE_2D, ZGL_TEXTURE_MIN_FILTER, ZGL_NEAREST);
        gl.TexParameteri(ZGL_TEXTURE_2D, ZGL_TEXTURE_MAG_FILTER, ZGL_NEAREST);
        gl.TexParameteri(ZGL_TEXTURE_2D, ZGL_TEXTURE_WRAP_S, ZGL_CLAMP_TO_EDGE);
        gl.TexParameteri(ZGL_TEXTURE_2D, ZGL_TEXTURE_WRAP_T, ZGL_CLAMP_TO_EDGE);
        zgl_enum color_fmt = g_zgl.is_gles ? ZGL_RGBA : ZGL_BGRA;
        gl.TexImage2D(ZGL_TEXTURE_2D, 0, ZGL_RGBA8, s->width, s->height, 0,
                      color_fmt, ZGL_UNSIGNED_BYTE, NULL);
        gl.GenFramebuffers(1, &t->fbo);
        gl.BindFramebuffer(ZGL_FRAMEBUFFER, t->fbo);
        gl.FramebufferTexture2D(ZGL_FRAMEBUFFER, ZGL_COLOR_ATTACHMENT0,
                                ZGL_TEXTURE_2D, t->tex, 0);
        if (gl.CheckFramebufferStatus(ZGL_FRAMEBUFFER) != ZGL_FRAMEBUFFER_COMPLETE) {
            gl.DeleteFramebuffers(1, &t->fbo);
            gl.DeleteTextures(1, &t->tex);
            memset(t, 0, sizeof(*t));
            return NULL;
        }
        t->w = s->width;
        t->h = s->height;
        /* Lazy shadow allocation: pure-GPU surfaces never allocate a CPU shadow
         * copy or upload empty zeroed tiles on create/resize. */
        t->shadow = NULL;
        t->shadow_valid = 0;
        if (s->painted) {
            t->cpu_ahead = 1;
        } else {
            gl.Disable(ZGL_SCISSOR_TEST);
            gl.ClearColor(0.0f, 0.0f, 0.0f, 0.0f);
            gl.Clear(ZGL_COLOR_BUFFER_BIT);
            t->cpu_ahead = 0;
        }
        g_zgl.st_fbo = t->fbo;
    }
    return t;
}

static void zgl_flush(void);

static void zgl_shadow_store(zan_surface_t *s, zgl_target *t,
                             int x, int y, int tw, int th) {
    size_t row = (size_t)tw * 4;
    for (int r = 0; r < th; r++)
        memcpy(t->shadow + ((size_t)(y + r) * (size_t)s->width + (size_t)x) * 4,
               s->pixels + (size_t)(y + r) * (size_t)s->stride + (size_t)x,
               row);
}

static int zgl_tile_dirty(zan_surface_t *s, zgl_target *t,
                          int x, int y, int tw, int th) {
    size_t row = (size_t)tw * 4;
    for (int r = 0; r < th; r++) {
        if (memcmp(t->shadow + ((size_t)(y + r) * (size_t)s->width + (size_t)x) * 4,
                   s->pixels + (size_t)(y + r) * (size_t)s->stride + (size_t)x,
                   row) != 0)
            return 1;
    }
    return 0;
}

static void zgl_swizzle_rb_copy(u32 *dst, const u32 *src, int n) {
    for (int i = 0; i < n; i++) {
        u32 px = src[i];
        dst[i] = (px & 0xFF00FF00u) | ((px & 0x00FF0000u) >> 16) | ((px & 0x000000FFu) << 16);
    }
}

static void zgl_upload(zan_surface_t *s, zgl_target *t) {
    if (!t->cpu_ahead) return;
    if (!t->shadow && s->width > 0 && s->height > 0) {
        t->shadow = (unsigned char *)malloc((size_t)s->width * (size_t)s->height * 4);
        t->shadow_valid = 0;
    }
    gl.BindTexture(ZGL_TEXTURE_2D, t->tex);
    gl.PixelStorei(ZGL_UNPACK_ROW_LENGTH, 0);
    if (!t->shadow) {
        if (g_zgl.is_gles) {
            u32 *rowbuf = (u32 *)malloc((size_t)s->width * sizeof(u32));
            if (rowbuf) {
                for (int y = 0; y < s->height; y++) {
                    zgl_swizzle_rb_copy(rowbuf, s->pixels + (size_t)y * (size_t)s->stride, s->width);
                    gl.TexSubImage2D(ZGL_TEXTURE_2D, 0, 0, s->height - 1 - y,
                                     s->width, 1, ZGL_RGBA, ZGL_UNSIGNED_BYTE, rowbuf);
                }
                free(rowbuf);
            }
        } else {
            for (int y = 0; y < s->height; y++) {
                gl.TexSubImage2D(ZGL_TEXTURE_2D, 0, 0, s->height - 1 - y,
                                 s->width, 1, ZGL_BGRA, ZGL_UNSIGNED_BYTE,
                                 s->pixels + (size_t)y * (size_t)s->stride);
            }
        }
        t->cpu_ahead = 0;
        t->opaque_dst = 0;
        zgl_target_invalidate_base(t);
        return;
    }
    u32 tile[ZGL_TILE * ZGL_TILE];
    zgl_enum color_fmt = g_zgl.is_gles ? ZGL_RGBA : ZGL_BGRA;
    for (int y = 0; y < s->height; y += ZGL_TILE) {
        int th = s->height - y < ZGL_TILE ? s->height - y : ZGL_TILE;
        for (int x = 0; x < s->width; x += ZGL_TILE) {
            int tw = s->width - x < ZGL_TILE ? s->width - x : ZGL_TILE;
            if (t->shadow_valid && !zgl_tile_dirty(s, t, x, y, tw, th)) continue;
            for (int row = 0; row < th; row++) {
                const u32 *src_row = s->pixels + (size_t)(y + th - 1 - row) * s->stride + x;
                if (g_zgl.is_gles)
                    zgl_swizzle_rb_copy(tile + row * tw, src_row, tw);
                else
                    memcpy(tile + row * tw, src_row, (size_t)tw * sizeof(u32));
            }
            gl.TexSubImage2D(ZGL_TEXTURE_2D, 0, x, s->height - y - th, tw, th,
                             color_fmt, ZGL_UNSIGNED_BYTE, tile);
            zgl_shadow_store(s, t, x, y, tw, th);
        }
    }
    t->shadow_valid = 1;
    t->cpu_ahead = 0;
    t->opaque_dst = 0;
    zgl_target_invalidate_base(t);
}

static unsigned char *g_zgl_rb = NULL;
static size_t g_zgl_rb_cap = 0;

static void zgl_readback(zan_surface_t *s, zgl_target *t) {
    if (!t->gpu_ahead) return;
    if (s->width <= 0 || s->height <= 0) return;
    gl.BindFramebuffer(ZGL_FRAMEBUFFER, t->fbo);
    g_zgl.st_fbo = t->fbo;
    size_t row = (size_t)s->width * 4;
    size_t need = row * (size_t)s->height;
    if (need > g_zgl_rb_cap) {
        unsigned char *ng = (unsigned char *)realloc(g_zgl_rb, need);
        if (!ng) return;
        g_zgl_rb = ng;
        g_zgl_rb_cap = need;
    }
    zgl_enum color_fmt = g_zgl.is_gles ? ZGL_RGBA : ZGL_BGRA;
    gl.ReadPixels(0, 0, s->width, s->height, color_fmt, ZGL_UNSIGNED_BYTE,
                  g_zgl_rb);
    for (int y = 0; y < s->height; y++) {
        const u32 *src_row = (const u32 *)(g_zgl_rb + row * (size_t)(s->height - 1 - y));
        u32 *dst_row = s->pixels + (size_t)y * (size_t)s->stride;
        if (g_zgl.is_gles)
            zgl_swizzle_rb_copy(dst_row, src_row, s->width);
        else
            memcpy(dst_row, src_row, row);
    }
    if (t->shadow) {
        zgl_shadow_store(s, t, 0, 0, s->width, s->height);
        t->shadow_valid = 1;
    }
    t->gpu_ahead = 0;
}

static void gl_sync_to_cpu(zan_surface_t *s) {
    if (g_gl_state <= 0) return;
    zgl_flush();
    zgl_target *t = zgl_target_of(s);
    if (!t) return;
    zgl_readback(s, t);
    t->cpu_ahead = 1;
}

static void (*g_gpu_cleanup[8])(int32_t);
static int g_gpu_cleanup_count;
static uint64_t g_gpu_epoch = 1;

EXPORT i32 zan_gui_gpu_register_cleanup(void (*cleanup)(int32_t)) {
    if (!cleanup) return 0;
    for (int i = 0; i < g_gpu_cleanup_count; i++)
        if (g_gpu_cleanup[i] == cleanup) return 1;
    if (g_gpu_cleanup_count == 8) return 0;
    g_gpu_cleanup[g_gpu_cleanup_count++] = cleanup;
    return 1;
}

static void zgl_cleanup_extensions(int surface_id) {
    for (int i = 0; i < g_gpu_cleanup_count; i++)
        g_gpu_cleanup[i](surface_id);
}

static void gl_sync_from_cpu(zan_surface_t *s) {
    if (g_gl_state <= 0) return;
    zgl_target *t = zgl_target_of(s);
    if (!t) return;
    if (g_zgl.target && g_zgl.target != s) zgl_flush();
    zgl_upload(s, t);
}

/* batching */

static void zgl_flush(void) {
    if (!g_zgl.count || !g_zgl.target) {
        g_zgl.count = 0;
        g_zgl.has_shader_over = 0;
        g_zgl.over_sum_area = 0.0f;
        return;
    }
    zan_surface_t *s = g_zgl.target;
    zgl_target *t = zgl_target_of(s);
    if (!t) {
        g_zgl.count = 0;
        g_zgl.has_shader_over = 0;
        g_zgl.over_sum_area = 0.0f;
        return;
    }

    zgl_uint want_fbo = (g_zgl.mode == ZGL_MODE_UNION) ? t->cov_fbo : t->fbo;
    if (g_zgl.st_fbo != want_fbo) {
        gl.BindFramebuffer(ZGL_FRAMEBUFFER, want_fbo);
        g_zgl.st_fbo = want_fbo;
    }
    if (g_zgl.st_vp_w != t->w || g_zgl.st_vp_h != t->h) {
        gl.Viewport(0, 0, t->w, t->h);
        g_zgl.st_vp_w = t->w;
        g_zgl.st_vp_h = t->h;
    }
    const size_t qstride = (size_t)ZGL_IF * sizeof(float);
    size_t nquads = g_zgl.count / ZGL_IF;
    size_t vbytes = nquads * qstride;
    int slot = g_zgl.ring_idx;
    g_zgl.ring_idx = (slot + 1) & (ZGL_RING_SLOTS - 1);
    zgl_uint cur_vao = g_zgl.vao[slot];
    zgl_uint cur_vbo = g_zgl.vbo[slot];
    if (g_zgl.st_vao != cur_vao) {
        gl.BindVertexArray(cur_vao);
        g_zgl.st_vao = cur_vao;
    }
    gl.BindBuffer(ZGL_ARRAY_BUFFER, cur_vbo);
    if (gl.BufferSubData) {
        if (nquads > g_zgl.vbo_cap_quads[slot]) {
            size_t new_cap = g_zgl.vbo_cap_quads[slot] ? g_zgl.vbo_cap_quads[slot] : 2048;
            while (new_cap < nquads) new_cap *= 2;
            gl.BufferData(ZGL_ARRAY_BUFFER, (zgl_sizeiptr)(new_cap * qstride),
                          NULL, ZGL_STREAM_DRAW);
            g_zgl.vbo_cap_quads[slot] = new_cap;
        }
        gl.BufferSubData(ZGL_ARRAY_BUFFER, 0, (zgl_sizeiptr)vbytes, g_zgl.verts);
    } else {
        gl.BufferData(ZGL_ARRAY_BUFFER, (zgl_sizeiptr)vbytes,
                      g_zgl.verts, ZGL_STREAM_DRAW);
    }
    int shader_over = g_zgl.has_shader_over;
    static zgl_uint snap_tex, snap_fbo; static int snap_w, snap_h;

    if (g_zgl.st_prog != g_zgl.prog_shape) {
        gl.UseProgram(g_zgl.prog_shape);
        g_zgl.st_prog = g_zgl.prog_shape;
    }
    if (g_zgl.st_shape_vp_w != t->w || g_zgl.st_shape_vp_h != t->h) {
        gl.Uniform2f(g_zgl.u_viewport_shape, (float)t->w, (float)t->h);
        g_zgl.st_shape_vp_w = t->w;
        g_zgl.st_shape_vp_h = t->h;
    }
    if (!g_zgl.st_atlases_bound) {
        gl.ActiveTexture(ZGL_TEXTURE3);
        gl.BindTexture(ZGL_TEXTURE_2D, g_zgl.atlas1);
        gl.ActiveTexture(ZGL_TEXTURE4);
        gl.BindTexture(ZGL_TEXTURE_2D, g_zgl.atlas4);
        g_zgl.st_atlases_bound = 1;
    }
    gl.ActiveTexture(ZGL_TEXTURE0);
    if (g_zgl.mode == ZGL_MODE_UNION) {
        gl.BindTexture(ZGL_TEXTURE_2D, 0);
    } else if (shader_over) {
        if (snap_w != t->w || snap_h != t->h) {
            if (snap_tex) { gl.DeleteTextures(1, &snap_tex); gl.DeleteFramebuffers(1, &snap_fbo); snap_tex = snap_fbo = 0; }
            snap_w = snap_h = 0;
            gl.GenTextures(1, &snap_tex);
            gl.BindTexture(ZGL_TEXTURE_2D, snap_tex);
            gl.TexParameteri(ZGL_TEXTURE_2D, ZGL_TEXTURE_MIN_FILTER, ZGL_NEAREST);
            gl.TexParameteri(ZGL_TEXTURE_2D, ZGL_TEXTURE_MAG_FILTER, ZGL_NEAREST);
            gl.TexParameteri(ZGL_TEXTURE_2D, ZGL_TEXTURE_WRAP_S, ZGL_CLAMP_TO_EDGE);
            gl.TexParameteri(ZGL_TEXTURE_2D, ZGL_TEXTURE_WRAP_T, ZGL_CLAMP_TO_EDGE);
            zgl_enum color_fmt = g_zgl.is_gles ? ZGL_RGBA : ZGL_BGRA;
            gl.TexImage2D(ZGL_TEXTURE_2D, 0, ZGL_RGBA8, t->w, t->h, 0,
                          color_fmt, ZGL_UNSIGNED_BYTE, NULL);
            gl.GenFramebuffers(1, &snap_fbo);
            gl.BindFramebuffer(ZGL_FRAMEBUFFER, snap_fbo);
            gl.FramebufferTexture2D(ZGL_FRAMEBUFFER, ZGL_COLOR_ATTACHMENT0,
                                    ZGL_TEXTURE_2D, snap_tex, 0);
            if (gl.CheckFramebufferStatus(ZGL_FRAMEBUFFER) != ZGL_FRAMEBUFFER_COMPLETE) {
                gl.DeleteFramebuffers(1, &snap_fbo); gl.DeleteTextures(1, &snap_tex);
                snap_tex = snap_fbo = 0; snap_w = snap_h = 0;
            } else snap_w = t->w, snap_h = t->h;
        } else {
            gl.BindTexture(ZGL_TEXTURE_2D, snap_tex);
        }
        if (snap_tex) {
            int bx0 = clamp_i((int)floorf(g_zgl.over_x0) - 1, 0, t->w);
            int by0 = clamp_i((int)floorf(g_zgl.over_y0) - 1, 0, t->h);
            int bx1 = clamp_i((int)ceilf(g_zgl.over_x1) + 1, 0, t->w);
            int by1 = clamp_i((int)ceilf(g_zgl.over_y1) + 1, 0, t->h);
            if (bx1 > bx0 && by1 > by0) {
                int gy0 = t->h - by1;
                int gy1 = t->h - by0;
                gl.BindFramebuffer(ZGL_READ_FRAMEBUFFER, t->fbo);
                gl.BindFramebuffer(ZGL_DRAW_FRAMEBUFFER, snap_fbo);
                gl.BlitFramebuffer(bx0, gy0, bx1, gy1, bx0, gy0, bx1, gy1,
                                   ZGL_COLOR_BUFFER_BIT, ZGL_NEAREST);
                gl.BindFramebuffer(ZGL_FRAMEBUFFER, t->fbo);
            }
            gl.ActiveTexture(ZGL_TEXTURE1);
            gl.BindTexture(ZGL_TEXTURE_2D, snap_tex);
            gl.ActiveTexture(ZGL_TEXTURE0);
        } else {
            shader_over = 0;
        }
    }
    int straight_over = (g_zgl.mode == ZGL_MODE_BLEND && !t->opaque_dst && shader_over) ? 1 : 0;
    if (g_zgl.u_straight_over >= 0 && g_zgl.st_straight_over != straight_over) {
        gl.Uniform1i(g_zgl.u_straight_over, straight_over);
        g_zgl.st_straight_over = straight_over;
    }
    if (g_zgl.mode != ZGL_MODE_UNION) {
        gl.BindTexture(ZGL_TEXTURE_2D, t->cov_tex);
    }
    if (g_zgl.bitmap_tex) {
        gl.ActiveTexture(ZGL_TEXTURE2);
        gl.BindTexture(ZGL_TEXTURE_2D, g_zgl.bitmap_tex);
        gl.ActiveTexture(ZGL_TEXTURE0);
    }
    if (g_zgl.mode == ZGL_MODE_UNION) {
        if (g_zgl.st_blend != 4) {
            gl.Enable(ZGL_BLEND);
            zgl_blend_equation(ZGL_MAX);
            gl.BlendFuncSeparate(ZGL_SRC_ALPHA, ZGL_ONE_MINUS_SRC_ALPHA,
                                 ZGL_ONE, ZGL_ONE_MINUS_SRC_ALPHA);
            g_zgl.st_blend = 4;
        }
    } else if (g_zgl.mode == ZGL_MODE_REPLACE || shader_over) {
        if (g_zgl.st_blend != 1) {
            zgl_blend_equation(ZGL_FUNC_ADD);
            gl.Disable(ZGL_BLEND);
            g_zgl.st_blend = 1;
        }
    } else {
        if (g_zgl.st_blend != 2) {
            zgl_blend_equation(ZGL_FUNC_ADD);
            gl.Enable(ZGL_BLEND);
            if (g_zgl.is_gles) {
                gl.BlendFuncSeparate(ZGL_SRC_ALPHA, ZGL_ONE_MINUS_SRC_ALPHA,
                                     ZGL_ONE, ZGL_ONE_MINUS_SRC_ALPHA);
            } else {
                gl.BlendFuncSeparate(ZGL_SRC1_COLOR, ZGL_ONE_MINUS_SRC1_COLOR,
                                     ZGL_ONE, ZGL_ONE_MINUS_SRC1_ALPHA);
            }
            g_zgl.st_blend = 2;
        }
    }

    gl.DrawArraysInstanced(ZGL_TRIANGLE_STRIP, 0, 4, (zgl_sizei)nquads);
    g_zgl.count = 0;
    g_zgl.has_shader_over = 0;
    g_zgl.over_sum_area = 0.0f;
    if (g_zgl.mode != ZGL_MODE_UNION) t->gpu_ahead = 1;
}

static int zgl_begin_slow(zan_surface_t *s, zgl_mode mode) {
    if (g_gl_state <= 0) return 0;
    zgl_target *t = zgl_target_of(s);
    if (!t) return 0;
    if (g_zgl.target != s || g_zgl.mode != mode) {
        zgl_flush();
        g_zgl.target = s;
        g_zgl.mode = mode;
    }
    zgl_upload(s, t);
    return 1;
}

static inline int zgl_begin(zan_surface_t *s, zgl_mode mode) {
    if (g_gl_state <= 0) return 0;
    if (g_zgl.target == s && g_zgl.mode == mode && s->id >= 0 && s->id < 64) {
        zgl_target *t = &g_zgl_targets[s->id];
        if (t->fbo && t->w == s->width && t->h == s->height && !t->cpu_ahead) {
            return 1;
        }
    }
    return zgl_begin_slow(s, mode);
}

typedef struct {
    float cx, cy;
    float hw, hh;
    float radius, stroke;
    int   kind;
    float p0, p1, p2;          /* kind-specific */
    float col0[4], col1[4], col2[4];
    float seg[4];
    float u0, v0, u1, v1;
} zgl_quad;

static inline void zgl_color(float *out, u32 c, int force_opaque) {
    const float inv255 = 1.0f / 255.0f;
    out[0] = (float)((c >> 16) & 0xFF) * inv255;
    out[1] = (float)((c >> 8) & 0xFF) * inv255;
    out[2] = (float)(c & 0xFF) * inv255;
    u32 a = (c >> 24) & 0xFF;
    out[3] = force_opaque ? 1.0f : (float)a * inv255;
}

static inline float *zgl_alloc_quad(zan_surface_t *s, int kind,
                                    float *px0, float *py0, float *px1, float *py1,
                                    float *ocx0, float *ocy0, float *ocx1, float *ocy1) {
    float cx0 = (float)s->clip_x0, cy0 = (float)s->clip_y0;
    float cx1 = (float)s->clip_x1, cy1 = (float)s->clip_y1;
    float x0 = *px0, y0 = *py0, x1 = *px1, y1 = *py1;
    if (x0 < cx0) x0 = cx0;
    if (y0 < cy0) y0 = cy0;
    if (x1 > cx1) x1 = cx1;
    if (y1 > cy1) y1 = cy1;
    if (x1 <= x0 || y1 <= y0) return NULL;

    zgl_target *tq = (s->id >= 0 && s->id < 64) ? &g_zgl_targets[s->id] : zgl_target_of(s);
    int transparent_blend = (g_zgl.mode == ZGL_MODE_BLEND && tq && !tq->opaque_dst);
    if (transparent_blend && g_zgl.count > 0) {
        int need_flush = 0;
        if (g_zgl.has_shader_over) {
            /* If the new quad does not overlap any existing quad in the batch and the
             * union snap_tex blit stays compact, keep batching so glyphs/disjoint HUD
             * elements draw in one instanced call + one snap blit instead of one per quad. */
            float ux0 = x0 < g_zgl.over_x0 ? x0 : g_zgl.over_x0;
            float uy0 = y0 < g_zgl.over_y0 ? y0 : g_zgl.over_y0;
            float ux1 = x1 > g_zgl.over_x1 ? x1 : g_zgl.over_x1;
            float uy1 = y1 > g_zgl.over_y1 ? y1 : g_zgl.over_y1;
            float uarea = (ux1 - ux0) * (uy1 - uy0);
            float qarea = (x1 - x0) * (y1 - y0);
            size_t nq = g_zgl.count / (size_t)ZGL_IF;
            if (nq >= 256 || uarea > (g_zgl.over_sum_area + qarea) * 4.0f + 65536.0f) {
                need_flush = 1;
            } else if (!(x1 <= g_zgl.over_x0 || x0 >= g_zgl.over_x1 || y1 <= g_zgl.over_y0 || y0 >= g_zgl.over_y1)) {
                float qx0 = floorf(x0), qy0 = floorf(y0), qx1 = ceilf(x1), qy1 = ceilf(y1);
                const float *qv = g_zgl.verts;
                for (size_t qi = 0; qi < nq; qi++, qv += ZGL_IF) {
                    if (floorf(qv[0]) < qx1 && ceilf(qv[2]) > qx0 && floorf(qv[1]) < qy1 && ceilf(qv[3]) > qy0) {
                        need_flush = 1;
                        break;
                    }
                }
            }
        } else {
            need_flush = 1;
        }
        if (need_flush) zgl_flush();
    }

    if (g_zgl.mode != ZGL_MODE_UNION && s->id >= 0 && s->id < 64) {
        int ix0 = (x0 >= 0.0f) ? (int)x0 : (int)floorf(x0);
        int iy0 = (y0 >= 0.0f) ? (int)y0 : (int)floorf(y0);
        int ix1 = (int)x1; if ((float)ix1 < x1) ix1++;
        int iy1 = (int)y1; if ((float)iy1 < y1) iy1++;
        zgl_target_mark_dirty(&g_zgl_targets[s->id], ix0, iy0, ix1, iy1);
    }

    if (transparent_blend || kind == ZGL_K_UNION || kind == ZGL_K_SURFACE) {
        g_zgl.over_sum_area += (x1 - x0) * (y1 - y0);
        if (!g_zgl.has_shader_over) {
            g_zgl.has_shader_over = 1;
            g_zgl.over_x0 = x0; g_zgl.over_y0 = y0;
            g_zgl.over_x1 = x1; g_zgl.over_y1 = y1;
        } else {
            if (x0 < g_zgl.over_x0) g_zgl.over_x0 = x0;
            if (y0 < g_zgl.over_y0) g_zgl.over_y0 = y0;
            if (x1 > g_zgl.over_x1) g_zgl.over_x1 = x1;
            if (y1 > g_zgl.over_y1) g_zgl.over_y1 = y1;
        }
    }

    if (g_zgl.count + (size_t)ZGL_IF > g_zgl.cap) {
        size_t cap = g_zgl.cap * 2;
        float *grown = (float *)realloc(g_zgl.verts, cap * sizeof(float));
        if (grown) { g_zgl.verts = grown; g_zgl.cap = cap; }
        else { zgl_flush(); if (g_zgl.count + (size_t)ZGL_IF > g_zgl.cap) return NULL; }
    }

    *px0 = x0; *py0 = y0; *px1 = x1; *py1 = y1;
    *ocx0 = cx0; *ocy0 = cy0; *ocx1 = cx1; *ocy1 = cy1;
    float *v = g_zgl.verts + g_zgl.count;
    g_zgl.count += ZGL_IF;
    return v;
}

static void zgl_push(zan_surface_t *s, const zgl_quad *q,
                     float x0, float y0, float x1, float y1) {
    float cx0, cy0, cx1, cy1;
    float *v = zgl_alloc_quad(s, q->kind, &x0, &y0, &x1, &y1, &cx0, &cy0, &cx1, &cy1);
    if (!v) return;

    typedef struct { float d[4]; } zgl_v4;
    v[0] = x0; v[1] = y0; v[2] = x1; v[3] = y1;
    float du = q->u1 - q->u0, dv = q->v1 - q->v0;
    if (du != 0.0f || dv != 0.0f) {
        float inv_2hw = (q->hw > 0.0f) ? (1.0f / (2.0f * q->hw)) : 0.0f;
        float inv_2hh = (q->hh > 0.0f) ? (1.0f / (2.0f * q->hh)) : 0.0f;
        float min_x = q->cx - q->hw;
        float min_y = q->cy - q->hh;
        v[4] = q->u0 + du * ((x0 - min_x) * inv_2hw);
        v[5] = q->v0 + dv * ((y0 - min_y) * inv_2hh);
        v[6] = q->u0 + du * ((x1 - min_x) * inv_2hw);
        v[7] = q->v0 + dv * ((y1 - min_y) * inv_2hh);
    } else {
        v[4] = q->u0; v[5] = q->v0; v[6] = q->u0; v[7] = q->v0;
    }
    v[8]  = q->cx;          v[9]  = q->cy;
    v[10] = q->hw;          v[11] = q->hh;
    v[12] = q->radius;      v[13] = q->stroke;
    v[14] = (float)q->kind; v[15] = q->p0;
    v[16] = q->p1;          v[17] = q->p2;
    *(zgl_v4 *)(v + 18) = *(const zgl_v4 *)q->col0;
    *(zgl_v4 *)(v + 22) = *(const zgl_v4 *)q->col1;
    *(zgl_v4 *)(v + 26) = *(const zgl_v4 *)q->col2;
    v[30] = cx0;            v[31] = cy0;
    v[32] = cx1;            v[33] = cy1;
    *(zgl_v4 *)(v + 34) = *(const zgl_v4 *)q->seg;
}

/* primitives */

static void zgl_rect_quad(zan_surface_t *s, int x, int y, int w, int h,
                          int radius, int corners, int stroke, int gdir,
                          u32 c0, u32 c1, u32 via, int opaque) {
    float x0 = (float)x, y0 = (float)y;
    float x1 = (float)(x + w), y1 = (float)(y + h);
    float cx0, cy0, cx1, cy1;
    float *v = zgl_alloc_quad(s, ZGL_K_RECT, &x0, &y0, &x1, &y1, &cx0, &cy0, &cx1, &cy1);
    if (!v) return;
    float hw = (float)w * 0.5f, hh = (float)h * 0.5f;
    int r = radius;
    if (r < 0) r = 0;
    if (r > 0 && (corners & 15) == 0) r = 0;
    if (r > w / 2) r = w / 2;
    if (r > h / 2) r = h / 2;
    v[0] = x0; v[1] = y0; v[2] = x1; v[3] = y1;
    v[4] = 0.0f; v[5] = 0.0f; v[6] = 0.0f; v[7] = 0.0f;
    v[8] = (float)x + hw; v[9] = (float)y + hh;
    v[10] = hw; v[11] = hh;
    v[12] = (float)r; v[13] = (float)stroke;
    v[14] = (float)ZGL_K_RECT; v[15] = (float)(corners & 15);
    v[16] = (via != 0) ? 1.0f : 0.0f; v[17] = (float)gdir;
    zgl_color(v + 18, c0, opaque);
    zgl_color(v + 22, c1, opaque);
    zgl_color(v + 26, via, opaque);
    v[30] = cx0; v[31] = cy0; v[32] = cx1; v[33] = cy1;
    v[34] = 0.0f; v[35] = 0.0f; v[36] = 0.0f; v[37] = 0.0f;
}

#include "gui_gl_draw.c"

/* text */

typedef struct {
    uint32_t id, rev;
    int sx, sy;          /* origin of this piece inside the source tile */
    int x, y, w, h;
    int bpp;
} zgl_tile_slot;

#define ZGL_TILES 4096
#define ZGL_TILES_MASK (ZGL_TILES - 1)
static zgl_tile_slot g_zgl_tiles[ZGL_TILES];
typedef struct {
    uint64_t serial;
    int x, y, w, h;
} zgl_icon_slot;
#define ZGL_ICON_SLOTS 1024
#define ZGL_ICON_SLOTS_MASK (ZGL_ICON_SLOTS - 1)
static zgl_icon_slot g_zgl_icon_slots[ZGL_ICON_SLOTS];
static struct { int x, y, row_h; } g_zgl_shelf[2];   /* [0] = R8, [1] = RGBA8 */

static void zgl_atlas_reset(void) {
    memset(g_zgl_tiles, 0, sizeof(g_zgl_tiles));
    memset(g_zgl_icon_slots, 0, sizeof(g_zgl_icon_slots));
    memset(g_zgl_shelf, 0, sizeof(g_zgl_shelf));
}

static zgl_icon_slot *zgl_icon_atlas_upload(const zan_bitmap *img) {
    if (!img || !img->serial || !img->pixels || img->width <= 0 || img->height <= 0) return NULL;
    if (img->width > 96 || img->height > 96) return NULL;
    zgl_icon_slot *slot = &g_zgl_icon_slots[(img->serial ^ (img->serial >> 10)) & ZGL_ICON_SLOTS_MASK];
    if (slot->serial == img->serial && slot->w == img->width && slot->h == img->height) {
        return slot;
    }
    if (g_zgl_shelf[1].x + img->width > ZGL_ATLAS_DIM) {
        g_zgl_shelf[1].x = 0;
        g_zgl_shelf[1].y += g_zgl_shelf[1].row_h;
        g_zgl_shelf[1].row_h = 0;
    }
    if (g_zgl_shelf[1].y + img->height > ZGL_ATLAS_DIM) {
        zgl_flush();
        zgl_atlas_reset();
    }
    slot->serial = img->serial;
    slot->x = g_zgl_shelf[1].x;
    slot->y = g_zgl_shelf[1].y;
    slot->w = img->width;
    slot->h = img->height;
    g_zgl_shelf[1].x += img->width;
    if (img->height > g_zgl_shelf[1].row_h) g_zgl_shelf[1].row_h = img->height;

    gl.ActiveTexture(ZGL_TEXTURE4);
    gl.BindTexture(ZGL_TEXTURE_2D, g_zgl.atlas4);
    gl.PixelStorei(ZGL_UNPACK_ROW_LENGTH, img->stride);
    gl.TexSubImage2D(ZGL_TEXTURE_2D, 0, slot->x, slot->y, slot->w, slot->h,
                     g_zgl.is_gles ? ZGL_RGBA : ZGL_BGRA, ZGL_UNSIGNED_BYTE, img->pixels);
    gl.PixelStorei(ZGL_UNPACK_ROW_LENGTH, 0);
    gl.ActiveTexture(ZGL_TEXTURE0);
    return slot;
}

/* Uploads the (sx, sy, sw, sh) piece of a glyph tile into the shelf atlas.
 * Whole-string runs (ZAN_TILE_RUN / ZAN_TILE_HOST_RUN) are rasterized as one tile and
 * can be wider than the atlas, so gl_glyph_run splits them into pieces of at most
 * ZGL_ATLAS_DIM and each piece gets its own cache slot keyed by (id, sx, sy). */
static zgl_tile_slot *zgl_tile_upload(const zan_glyph_tile *tile,
                                      int sx, int sy, int sw, int sh) {
    if (!tile || tile->w <= 0 || tile->h <= 0 || !tile->cov) return NULL;
    if (sw <= 0 || sh <= 0 || sw > ZGL_ATLAS_DIM || sh > ZGL_ATLAS_DIM) return NULL;
    uint32_t key = tile->id ^ ((uint32_t)sx * 0x9E3779B1u) ^ ((uint32_t)sy * 0x85EBCA77u);
    zgl_tile_slot *slot = &g_zgl_tiles[key & ZGL_TILES_MASK];
    if (slot->id == tile->id && slot->rev == tile->rev &&
        slot->sx == sx && slot->sy == sy &&
        slot->w == sw && slot->h == sh) {
        return slot;
    }

    int shelf = (tile->bpp == 4) ? 1 : 0;
    if (g_zgl_shelf[shelf].x + sw > ZGL_ATLAS_DIM) {
        g_zgl_shelf[shelf].x = 0;
        g_zgl_shelf[shelf].y += g_zgl_shelf[shelf].row_h;
        g_zgl_shelf[shelf].row_h = 0;
    }
    if (g_zgl_shelf[shelf].y + sh > ZGL_ATLAS_DIM) {
        zgl_flush();
        zgl_atlas_reset();
    }
    slot->id = tile->id;
    slot->rev = tile->rev;
    slot->sx = sx;
    slot->sy = sy;
    slot->x = g_zgl_shelf[shelf].x;
    slot->y = g_zgl_shelf[shelf].y;
    slot->w = sw;
    slot->h = sh;
    slot->bpp = tile->bpp;
    g_zgl_shelf[shelf].x += sw;
    if (sh > g_zgl_shelf[shelf].row_h) g_zgl_shelf[shelf].row_h = sh;

    /* Shelf allocation is strictly monotonic until zgl_atlas_reset() (which already
     * flushes), so this TexSubImage2D writes into disjoint unused texels and does not
     * need to break the active unified draw batch. */
    int split = (sw != tile->w || sh != tile->h);
    const unsigned char *src = (const unsigned char *)tile->cov
        + ((size_t)sy * (size_t)tile->w + (size_t)sx) * (size_t)tile->bpp;
    gl.ActiveTexture(shelf ? ZGL_TEXTURE4 : ZGL_TEXTURE3);
    gl.BindTexture(ZGL_TEXTURE_2D, shelf ? g_zgl.atlas4 : g_zgl.atlas1);
    if (split) gl.PixelStorei(ZGL_UNPACK_ROW_LENGTH, tile->w);
    gl.TexSubImage2D(ZGL_TEXTURE_2D, 0, slot->x, slot->y, slot->w, slot->h,
                     shelf ? (g_zgl.is_gles ? ZGL_RGBA : ZGL_BGRA) : ZGL_RED,
                     ZGL_UNSIGNED_BYTE, src);
    if (split) gl.PixelStorei(ZGL_UNPACK_ROW_LENGTH, 0);
    gl.ActiveTexture(ZGL_TEXTURE0);
    return slot;
}

static void zgl_glyph_quad(zan_surface_t *s, const zgl_tile_slot *slot, int kind,
                           float bx0, float by0, const float col0[4]) {
    const float inv_dim = 1.0f / (float)ZGL_ATLAS_DIM;
    float fw = (float)slot->w, fh = (float)slot->h;
    float x0 = bx0, y0 = by0, x1 = bx0 + fw, y1 = by0 + fh;
    float cx0, cy0, cx1, cy1;
    float *v = zgl_alloc_quad(s, kind, &x0, &y0, &x1, &y1, &cx0, &cy0, &cx1, &cy1);
    if (!v) return;
    float u0 = (float)slot->x * inv_dim;
    float v0 = (float)slot->y * inv_dim;
    float u1 = (float)(slot->x + slot->w) * inv_dim;
    float v1 = (float)(slot->y + slot->h) * inv_dim;
    v[0] = x0; v[1] = y0; v[2] = x1; v[3] = y1;
    if (x0 == bx0 && y0 == by0 && x1 == bx0 + fw && y1 == by0 + fh) {
        v[4] = u0; v[5] = v0; v[6] = u1; v[7] = v1;
    } else {
        float inv_w = fw > 0.0f ? (1.0f / fw) : 0.0f;
        float inv_h = fh > 0.0f ? (1.0f / fh) : 0.0f;
        float du = u1 - u0, dv = v1 - v0;
        v[4] = u0 + du * ((x0 - bx0) * inv_w);
        v[5] = v0 + dv * ((y0 - by0) * inv_h);
        v[6] = u0 + du * ((x1 - bx0) * inv_w);
        v[7] = v0 + dv * ((y1 - by0) * inv_h);
    }
    v[8] = bx0 + fw * 0.5f; v[9] = by0 + fh * 0.5f;
    v[10] = fw * 0.5f; v[11] = fh * 0.5f;
    v[12] = 0.0f; v[13] = 0.0f;
    v[14] = (float)kind; v[15] = 0.0f;
    v[16] = 0.0f; v[17] = 0.0f;
    v[18] = col0[0]; v[19] = col0[1]; v[20] = col0[2]; v[21] = col0[3];
    v[22] = 0.0f; v[23] = 0.0f; v[24] = 0.0f; v[25] = 0.0f;
    v[26] = 0.0f; v[27] = 0.0f; v[28] = 0.0f; v[29] = 0.0f;
    v[30] = cx0; v[31] = cy0; v[32] = cx1; v[33] = cy1;
    v[34] = 0.0f; v[35] = 0.0f; v[36] = 0.0f; v[37] = 0.0f;
}

static void gl_glyph_run(zan_surface_t *s, const zan_glyph_run *run) {
    if (!run || run->count <= 0) return;
    if (!zgl_begin(s, ZGL_MODE_BLEND)) { cpu_glyph_run(s, run); return; }
    u32 color = run->color;
    if (((color >> 24) & 0xFF) == 0) color |= 0xFF000000u;
    float col0[4];
    zgl_color(col0, color, 0);
    for (int i = 0; i < run->count; i++) {
        const zan_glyph_tile *tile = run->items[i].tile;
        if (!tile || tile->w <= 0 || tile->h <= 0 || !tile->cov) continue;
        int kind = (tile->flags & ZAN_TILE_RGBA) ? ZGL_K_TEXTRGBA
                 : (tile->bpp == 4) ? ZGL_K_TEXT4 : ZGL_K_TEXT1;
        int bx = run->items[i].x, by = run->items[i].y;
        for (int sy = 0; sy < tile->h; sy += ZGL_ATLAS_DIM) {
            int sh = tile->h - sy < ZGL_ATLAS_DIM ? tile->h - sy : ZGL_ATLAS_DIM;
            for (int sx = 0; sx < tile->w; sx += ZGL_ATLAS_DIM) {
                int sw = tile->w - sx < ZGL_ATLAS_DIM ? tile->w - sx : ZGL_ATLAS_DIM;
                zgl_tile_slot *slot = zgl_tile_upload(tile, sx, sy, sw, sh);
                if (!slot) continue;
                zgl_glyph_quad(s, slot, kind, (float)(bx + sx), (float)(by + sy), col0);
            }
        }
    }
}


/* Use 64-bit endpoints before clamping, including off-surface requests. */
static int zgl_snap_edge(int origin, int extent, int limit) {
    int64_t edge = (int64_t)origin + extent;
    return edge < 0 ? 0 : edge > limit ? limit : (int)edge;
}

static zgl_target *zgl_snapshot_target(zan_surface_t *s) {
    if (!s || g_gl_state <= 0 || !zan_gl_ctx_make_current()) return NULL;
    zgl_flush();
    zgl_target *t = zgl_target_of(s);
    if (t) zgl_upload(s, t);
    return t;
}

static void gl_snapshot(zan_surface_t *s, int x, int y, int w, int h, int slot) {
    if (!s || slot < 0 || slot >= ZAN_SNAP_CACHE_MAX_SLOTS) return;
    int x0 = clamp_i(x, 0, s->width), y0 = clamp_i(y, 0, s->height);
    int x1 = zgl_snap_edge(x, w, s->width), y1 = zgl_snap_edge(y, h, s->height);
    int rw = x1 - x0, rh = y1 - y0;
    if (rw <= 0 || rh <= 0) return;
    zgl_target *t = zgl_snapshot_target(s);
    if (!t) return;
    zgl_snapshot *c = &g_zgl_snapshots[slot];
    if (!c->fbo || c->w != rw || c->h != rh) {
        size_t bytes = (size_t)rw * (size_t)rh * sizeof(u32);
        if (ZAN_SNAP_CACHE_BYTES) {
            for (int i = 0; i < ZAN_SNAP_CACHE_MAX_SLOTS; i++) {
                const zgl_snapshot *other = &g_zgl_snapshots[i];
                if (other != c && other->fbo)
                    bytes += (size_t)other->w * (size_t)other->h * sizeof(u32);
            }
            if (bytes > (size_t)ZAN_SNAP_CACHE_BYTES) {
                zgl_snapshot_drop(c);
                return;
            }
        }
        zgl_snapshot_drop(c);
        gl.GenTextures(1, &c->tex);
        gl.BindTexture(ZGL_TEXTURE_2D, c->tex);
        gl.TexParameteri(ZGL_TEXTURE_2D, ZGL_TEXTURE_MIN_FILTER, ZGL_NEAREST);
        gl.TexParameteri(ZGL_TEXTURE_2D, ZGL_TEXTURE_MAG_FILTER, ZGL_NEAREST);
        gl.TexParameteri(ZGL_TEXTURE_2D, ZGL_TEXTURE_WRAP_S, ZGL_CLAMP_TO_EDGE);
        gl.TexParameteri(ZGL_TEXTURE_2D, ZGL_TEXTURE_WRAP_T, ZGL_CLAMP_TO_EDGE);
        zgl_enum color_fmt = g_zgl.is_gles ? ZGL_RGBA : ZGL_BGRA;
        gl.TexImage2D(ZGL_TEXTURE_2D, 0, ZGL_RGBA8, rw, rh, 0,
                      color_fmt, ZGL_UNSIGNED_BYTE, NULL);
        gl.GenFramebuffers(1, &c->fbo);
        gl.BindFramebuffer(ZGL_FRAMEBUFFER, c->fbo);
        gl.FramebufferTexture2D(ZGL_FRAMEBUFFER, ZGL_COLOR_ATTACHMENT0,
                                ZGL_TEXTURE_2D, c->tex, 0);
        if (gl.CheckFramebufferStatus(ZGL_FRAMEBUFFER) != ZGL_FRAMEBUFFER_COMPLETE) {
            zgl_snapshot_drop(c);
            gl.BindFramebuffer(ZGL_FRAMEBUFFER, t->fbo);
            return;
        }
    }
    c->sid = s->id; c->x = x0; c->y = y0; c->w = rw; c->h = rh; c->opaque = t->opaque_dst;
    c->gen = ++g_zgl_snap_gen;
    /* Snapshot and patch ignore the drawing clip; restore applies it below. */
    gl.Disable(ZGL_SCISSOR_TEST);
    gl.BindFramebuffer(ZGL_READ_FRAMEBUFFER, t->fbo);
    gl.BindFramebuffer(ZGL_DRAW_FRAMEBUFFER, c->fbo);
    gl.BlitFramebuffer(x0, t->h - y1, x1, t->h - y0, 0, 0, rw, rh,
                       ZGL_COLOR_BUFFER_BIT, ZGL_NEAREST);
    gl.BindFramebuffer(ZGL_FRAMEBUFFER, t->fbo);
    g_zgl.st_fbo = t->fbo;
}

static void gl_snapshot_patch(zan_surface_t *s, int x, int y, int w, int h, int slot) {
    if (!s || slot < 0 || slot >= ZAN_SNAP_CACHE_MAX_SLOTS) return;
    zgl_target *t = zgl_snapshot_target(s);
    if (!t) return;
    zgl_snapshot *c = &g_zgl_snapshots[slot];
    if (!c->fbo || c->sid != s->id) return;
    int x0 = clamp_i(x, 0, s->width), y0 = clamp_i(y, 0, s->height);
    int x1 = zgl_snap_edge(x, w, s->width), y1 = zgl_snap_edge(y, h, s->height);
    if (x1 <= x0 || y1 <= y0 || x0 < c->x || y0 < c->y
        || x1 > c->x + c->w || y1 > c->y + c->h) return;
    if (!t->opaque_dst) c->opaque = 0;
    c->gen = ++g_zgl_snap_gen;
    gl.Disable(ZGL_SCISSOR_TEST);
    gl.BindFramebuffer(ZGL_READ_FRAMEBUFFER, t->fbo);
    gl.BindFramebuffer(ZGL_DRAW_FRAMEBUFFER, c->fbo);
    gl.BlitFramebuffer(x0, t->h - y1, x1, t->h - y0,
                       x0 - c->x, c->y + c->h - y1,
                       x1 - c->x, c->y + c->h - y0,
                       ZGL_COLOR_BUFFER_BIT, ZGL_NEAREST);
    gl.BindFramebuffer(ZGL_FRAMEBUFFER, t->fbo);
    g_zgl.st_fbo = t->fbo;
}

static int gl_restore(zan_surface_t *s, int x, int y, int w, int h, int slot, int sub_rect) {
    if (!s || slot < 0 || slot >= ZAN_SNAP_CACHE_MAX_SLOTS) return 0;
    zgl_target *t = zgl_snapshot_target(s);
    if (!t) return 0;
    zgl_snapshot *c = &g_zgl_snapshots[slot];
    if (!c->fbo || c->sid != s->id) return 0;
    int x0, y0, x1, y1;
    if (sub_rect) {
        int64_t right = (int64_t)x + w, bottom = (int64_t)y + h;
        if (right <= x || bottom <= y) return 1;
        if (x < c->x || y < c->y || right > c->x + c->w
            || bottom > c->y + c->h) return 0;
        x0 = x; y0 = y; x1 = (int)right; y1 = (int)bottom;
    } else {
        x0 = clamp_i(x, 0, s->width); y0 = clamp_i(y, 0, s->height);
        x1 = zgl_snap_edge(x, w, s->width); y1 = zgl_snap_edge(y, h, s->height);
        if (x1 <= x0 || y1 <= y0 || x0 != c->x || y0 != c->y
            || x1 - x0 != c->w || y1 - y0 != c->h) return 0;
    }
    x0 = clamp_i(x0 > s->clip_x0 ? x0 : s->clip_x0, 0, s->width);
    y0 = clamp_i(y0 > s->clip_y0 ? y0 : s->clip_y0, 0, s->height);
    x1 = clamp_i(x1 < s->clip_x1 ? x1 : s->clip_x1, 0, s->width);
    y1 = clamp_i(y1 < s->clip_y1 ? y1 : s->clip_y1, 0, s->height);
    if (x1 <= x0 || y1 <= y0) return 1;
    gl.Disable(ZGL_SCISSOR_TEST);
    gl.BindFramebuffer(ZGL_READ_FRAMEBUFFER, c->fbo);
    gl.BindFramebuffer(ZGL_DRAW_FRAMEBUFFER, t->fbo);
    gl.BlitFramebuffer(x0 - c->x, c->y + c->h - y1,
                       x1 - c->x, c->y + c->h - y0,
                       x0, t->h - y1, x1, t->h - y0,
                       ZGL_COLOR_BUFFER_BIT, ZGL_NEAREST);
    gl.BindFramebuffer(ZGL_FRAMEBUFFER, t->fbo);
    g_zgl.st_fbo = t->fbo;
    if (!c->opaque) t->opaque_dst = 0;
    else if (x0 <= 0 && y0 <= 0 && x1 >= t->w && y1 >= t->h) t->opaque_dst = 1;
    zgl_target_reset_base_snap(t, slot, c->gen, x0, y0, x1, y1);
    t->gpu_ahead = 1;
    t->cpu_ahead = 0;
    return 1;
}

static void gl_set_clip(zan_surface_t *s, int x0, int y0, int x1, int y1) {
    /* Quads embed s->clip_* per-vertex at push time; non-quad ops flush themselves. */
    (void)s; (void)x0; (void)y0; (void)x1; (void)y1;
}

static void gl_flush(zan_surface_t *s) {
    if (g_gl_state <= 0) return;
    if (g_zgl.target == s || g_zgl.count) zgl_flush();
    gl.Flush();
}

static void gl_read_pixels(zan_surface_t *s) {
    if (g_gl_state <= 0) return;
    zgl_flush();
    zgl_target *t = zgl_target_of(s);
    if (t) zgl_readback(s, t);
}

static int gl_present(zan_surface_t *s, void *native_window) {
    if (g_gl_state <= 0 || !native_window) return 0;
    zgl_flush();
    zgl_target *t = zgl_target_of(s);
    if (!t) return 0;
    zgl_upload(s, t);
    if (!zan_gl_ctx_present_begin(native_window, t->w, t->h)) return 0;

    gl.Disable(ZGL_SCISSOR_TEST);
    gl.BindFramebuffer(ZGL_READ_FRAMEBUFFER, t->fbo);
    gl.BindFramebuffer(ZGL_DRAW_FRAMEBUFFER, 0);
    gl.BlitFramebuffer(0, 0, t->w, t->h,
                       0, 0, t->w, t->h,
                       ZGL_COLOR_BUFFER_BIT, ZGL_NEAREST);
    zan_gl_ctx_present_end(native_window);
    gl.BindFramebuffer(ZGL_FRAMEBUFFER, t->fbo);
    g_zgl.st_fbo = t->fbo;
    return 1;
}

static void gl_drop_window(void *native_window) {
    if (g_gl_state <= 0 || !native_window) return;
    zan_gl_ctx_present_drop(native_window);
}

static void gl_drop_surface(zan_surface_t *s) {
    if (s->id < 0 || s->id >= (int)(sizeof(g_zgl_targets) / sizeof(g_zgl_targets[0])))
        return;
    zgl_target *t = &g_zgl_targets[s->id];
    if (g_gl_state > 0 && t->fbo) {
        if (g_zgl.target == s) zgl_flush();
        if (!zan_gl_ctx_make_current()) return;
        zgl_cleanup_extensions(s->id);
        if (g_zgl.st_fbo == t->fbo || g_zgl.st_fbo == t->cov_fbo) g_zgl.st_fbo = 0;
        gl.DeleteFramebuffers(1, &t->fbo);
        gl.DeleteTextures(1, &t->tex);
        if (t->cov_fbo) gl.DeleteFramebuffers(1, &t->cov_fbo);
        if (t->cov_tex) gl.DeleteTextures(1, &t->cov_tex);
        zgl_snapshots_drop_surface(s->id);
        zgl_blurs_drop_surface(s->id);
    }
    if (g_zgl.target == s) g_zgl.target = NULL;
    free(t->shadow);
    memset(t, 0, sizeof(*t));
}

static void gl_drop_tex(unsigned int tex) {
    if (g_gl_state > 0 && tex) {
        if (g_zgl.bitmap_tex == tex) {
            zgl_flush();
            g_zgl.bitmap_tex = 0;
        }
        zan_gl_ctx_make_current();
        gl.DeleteTextures(1, &tex);
    }
}

#define ZGL_BITMAP_CAP 2048
#define ZGL_BITMAP_HASH 4096
#define ZGL_BITMAP_HASH_MASK (ZGL_BITMAP_HASH - 1)
#if defined(__ANDROID__) || defined(__EMSCRIPTEN__)
#define ZGL_BITMAP_BYTES (64u * 1024u * 1024u)
#else
#define ZGL_BITMAP_BYTES (256u * 1024u * 1024u)
#endif

// The budget of the picture cache.  An application that draws pictures much
// bigger than the default budget -- a tileset of a high definition game, for
// instance -- raises it with the environment variable ZAN_GUI_BITMAP_MB.  A
// picture that does not fit into the budget is still drawn, but it leaves no
// room for the other pictures and the cache starts to load them again and
// again.
//
// The variable is read through the system of the platform first: a program
// that sets it while it runs (through SetEnvironmentVariable of the runtime,
// which changes the environment of the process but not the copy the C library
// keeps) is only seen there.  The C library is the second try.
static size_t zgl_bitmap_budget(void) {
    static size_t budget = 0;
    if (budget == 0) {
        budget = ZGL_BITMAP_BYTES;
        long v = 0;
#if defined(_WIN32)
        char envbuf[32];
        DWORD r = GetEnvironmentVariableA("ZAN_GUI_BITMAP_MB", envbuf, (DWORD)sizeof(envbuf));
        if (r > 0 && r < sizeof(envbuf)) v = strtol(envbuf, NULL, 10);
#endif
        if (v <= 0) {
            const char *mb = getenv("ZAN_GUI_BITMAP_MB");
            if (mb && *mb) v = strtol(mb, NULL, 10);
        }
        if (v > 0) budget = (size_t)v * 1024u * 1024u;
    }
    return budget;
}
typedef struct {
    uint64_t serial, last_use;
    zgl_uint tex;
    size_t bytes;
} zgl_bitmap_texture;
static zgl_bitmap_texture g_bitmap_textures[ZGL_BITMAP_CAP];
static int16_t g_bitmap_hash[ZGL_BITMAP_HASH]; /* 0 = empty, slot + 1 = index */
static uint64_t g_bitmap_tick;
static size_t g_bitmap_bytes;

static inline uint32_t zgl_bitmap_serial_hash(uint64_t s) {
    s ^= s >> 33;
    s *= UINT64_C(0xff51afd7ed558ccd);
    s ^= s >> 33;
    return (uint32_t)s & ZGL_BITMAP_HASH_MASK;
}

static void zgl_bitmap_hash_insert(uint64_t serial, int slot) {
    if (!serial) return;
    uint32_t h = zgl_bitmap_serial_hash(serial);
    while (g_bitmap_hash[h]) h = (h + 1) & ZGL_BITMAP_HASH_MASK;
    g_bitmap_hash[h] = (int16_t)(slot + 1);
}

static void zgl_bitmap_hash_remove(uint64_t serial, int slot) {
    if (!serial) return;
    uint32_t h = zgl_bitmap_serial_hash(serial);
    int16_t target = (int16_t)(slot + 1);
    while (g_bitmap_hash[h]) {
        if (g_bitmap_hash[h] == target) {
            uint32_t hole = h;
            for (;;) {
                h = (h + 1) & ZGL_BITMAP_HASH_MASK;
                int16_t next = g_bitmap_hash[h];
                if (!next) { g_bitmap_hash[hole] = 0; return; }
                uint32_t ideal = zgl_bitmap_serial_hash(g_bitmap_textures[next - 1].serial);
                if (((hole - ideal) & ZGL_BITMAP_HASH_MASK) < ((h - ideal) & ZGL_BITMAP_HASH_MASK)) {
                    g_bitmap_hash[hole] = next;
                    hole = h;
                }
            }
        }
        h = (h + 1) & ZGL_BITMAP_HASH_MASK;
    }
}

static void zgl_bitmap_drop(int slot) {
    zgl_bitmap_texture *t = &g_bitmap_textures[slot];
    if (t->serial) zgl_bitmap_hash_remove(t->serial, slot);
    if (t->tex) gl_drop_tex(t->tex);
    g_bitmap_bytes -= t->bytes;
    memset(t, 0, sizeof(*t));
}

static zgl_uint zgl_bitmap_tex(const zan_bitmap *img) {
    if (!zan_bitmap_valid(img) || g_gl_state <= 0) return 0;
    if (img->serial) {
        uint32_t h = zgl_bitmap_serial_hash(img->serial);
        for (;;) {
            int16_t entry = g_bitmap_hash[h];
            if (!entry) break;
            zgl_bitmap_texture *t = &g_bitmap_textures[entry - 1];
            if (t->tex && t->serial == img->serial) {
                t->last_use = ++g_bitmap_tick;
                return t->tex;
            }
            h = (h + 1) & ZGL_BITMAP_HASH_MASK;
        }
    }
    int slot = -1, oldest = 0;
    for (int i = 0; i < ZGL_BITMAP_CAP; i++) {
        zgl_bitmap_texture *t = &g_bitmap_textures[i];
        if (!t->tex) { slot = i; break; }
        if (!g_bitmap_textures[oldest].tex ||
            t->last_use < g_bitmap_textures[oldest].last_use) oldest = i;
    }
    if (slot < 0) { slot = oldest; zgl_bitmap_drop(slot); }
    size_t bytes = (size_t)img->width * (size_t)img->height * 4;
    while (g_bitmap_bytes && g_bitmap_bytes + bytes > zgl_bitmap_budget()) {
        int victim = -1;
        for (int i = 0; i < ZGL_BITMAP_CAP; i++)
            if (g_bitmap_textures[i].tex && (victim < 0 ||
                g_bitmap_textures[i].last_use < g_bitmap_textures[victim].last_use))
                victim = i;
        if (victim < 0) break;
        zgl_bitmap_drop(victim);
    }
    if (!zan_gl_ctx_make_current()) return 0;
    zgl_uint tex = 0;
    gl.ActiveTexture(ZGL_TEXTURE0);
    gl.GenTextures(1, &tex);
    gl.BindTexture(ZGL_TEXTURE_2D, tex);
    gl.TexParameteri(ZGL_TEXTURE_2D, ZGL_TEXTURE_MIN_FILTER, ZGL_LINEAR);
    gl.TexParameteri(ZGL_TEXTURE_2D, ZGL_TEXTURE_MAG_FILTER, ZGL_LINEAR);
    gl.TexParameteri(ZGL_TEXTURE_2D, ZGL_TEXTURE_WRAP_S, ZGL_CLAMP_TO_EDGE);
    gl.TexParameteri(ZGL_TEXTURE_2D, ZGL_TEXTURE_WRAP_T, ZGL_CLAMP_TO_EDGE);
    gl.PixelStorei(ZGL_UNPACK_ROW_LENGTH, img->stride);
    if (g_zgl.is_gles) {
        /* ES 核心没有 BGRA 上传格式：按 RGBA 读入（字节序 B,G,R,A 落成
         * R=B、B=R），再用纹理分量交换把红蓝换回。桌面 GL 直接 BGRA。 */
        gl.TexParameteri(ZGL_TEXTURE_2D, ZGL_TEXTURE_SWIZZLE_R, ZGL_BLUE);
        gl.TexParameteri(ZGL_TEXTURE_2D, ZGL_TEXTURE_SWIZZLE_G, ZGL_GREEN);
        gl.TexParameteri(ZGL_TEXTURE_2D, ZGL_TEXTURE_SWIZZLE_B, ZGL_RED);
        gl.TexImage2D(ZGL_TEXTURE_2D, 0, ZGL_RGBA8, img->width, img->height, 0,
                      ZGL_RGBA, ZGL_UNSIGNED_BYTE, img->pixels);
    } else {
        gl.TexImage2D(ZGL_TEXTURE_2D, 0, ZGL_RGBA8, img->width, img->height, 0,
                      ZGL_BGRA, ZGL_UNSIGNED_BYTE, img->pixels);
    }
    gl.PixelStorei(ZGL_UNPACK_ROW_LENGTH, 0);
    if (gl.GetError() != ZGL_NO_ERROR) { gl.DeleteTextures(1, &tex); return 0; }
    g_bitmap_textures[slot].serial = img->serial;
    g_bitmap_textures[slot].last_use = ++g_bitmap_tick;
    g_bitmap_textures[slot].tex = tex;
    g_bitmap_textures[slot].bytes = bytes;
    g_bitmap_bytes += bytes;
    zgl_bitmap_hash_insert(img->serial, slot);
    return tex;
}

static void zgl_blit_pixels_batch(zan_surface_t *s, const zan_bitmap *img,
                                  const float *quads, int count) {
    if (!zan_bitmap_valid(img) || count <= 0) return;
    int iw = img->width, ih = img->height, i;
    float fiw = (float)iw, fih = (float)ih;

    /* 桌面 GL 小图/SVG 图标 1:1 整数像素绘制直接合批进常驻 uAtlas4，
     * 省去按图标切换触发的 zgl_flush()、glGenTextures 与 O(N) 纹理表扫描。 */
    int use_atlas = (!g_zgl.is_gles && img->serial != 0 && iw <= 96 && ih <= 96);
    if (use_atlas) {
        for (i = 0; i < count; i++) {
            const float *q = quads + i * 10;
            float dx = q[0], dy = q[1], dw = q[2], dh = q[3];
            float sx = q[4], sy = q[5], sw = q[6], sh = q[7];
            if (dw <= 0.0f) dw = fiw;
            if (dh <= 0.0f) dh = fih;
            if (sw <= 0.0f) { sx = 0.0f; sw = fiw; }
            if (sh <= 0.0f) { sy = 0.0f; sh = fih; }
            if (dw != sw || dh != sh || dx != floorf(dx) || dy != floorf(dy)
                || sx < 0.0f || sy < 0.0f || sx + sw > fiw || sy + sh > fih) {
                use_atlas = 0;
                break;
            }
        }
    }

    if (use_atlas) {
        if (!zgl_begin(s, ZGL_MODE_BLEND)) {
            gl_sync_to_cpu(s);
            cpu_blit_pixels_batch(s, img, quads, count);
            return;
        }
        zgl_icon_slot *slot = zgl_icon_atlas_upload(img);
        if (slot) {
            const float inv_atlas = 1.0f / (float)ZGL_ATLAS_DIM;
            float clip_x0 = (float)s->clip_x0, clip_y0 = (float)s->clip_y0;
            float clip_x1 = (float)s->clip_x1, clip_y1 = (float)s->clip_y1;
            zgl_quad sq;
            memset(&sq, 0, sizeof(sq));
            sq.kind = ZGL_K_BITMAP;
            sq.p0 = 1.0f;
            for (i = 0; i < count; i++) {
                const float *q = quads + i * 10;
                float dx = q[0], dy = q[1], dw = q[2], dh = q[3];
                if (dw <= 0.0f) dw = fiw;
                if (dh <= 0.0f) dh = fih;
                float r_x1 = dx + dw, r_y1 = dy + dh;
                if (r_x1 <= clip_x0 || dx >= clip_x1 || r_y1 <= clip_y0 || dy >= clip_y1) {
                    continue;
                }
                float sx = q[4], sy = q[5], sw = q[6], sh = q[7];
                u32 tint_raw = *(const u32 *)(q + 8);
                if (sw <= 0.0f) { sx = 0.0f; sw = fiw; }
                if (sh <= 0.0f) { sy = 0.0f; sh = fih; }
                sq.cx = dx + dw * 0.5f;
                sq.cy = dy + dh * 0.5f;
                sq.hw = dw * 0.5f;
                sq.hh = dh * 0.5f;
                sq.u0 = ((float)slot->x + sx) * inv_atlas;
                sq.v0 = ((float)slot->y + sy) * inv_atlas;
                sq.u1 = ((float)slot->x + sx + sw) * inv_atlas;
                sq.v1 = ((float)slot->y + sy + sh) * inv_atlas;
                zgl_color(sq.col0, tint_raw, 0);
                zgl_push(s, &sq, dx, dy, r_x1, r_y1);
            }
            return;
        }
    }

    zgl_uint tex = zgl_bitmap_tex(img);
    if (!tex || !zgl_begin(s, ZGL_MODE_BLEND)) {
        gl_sync_to_cpu(s);
        cpu_blit_pixels_batch(s, img, quads, count);
        return;
    }
    if (g_zgl.bitmap_tex != tex) {
        zgl_flush();
        g_zgl.bitmap_tex = tex;
    }
    float inv_iw = (iw > 0) ? (1.0f / (float)iw) : 0.0f;
    float inv_ih = (ih > 0) ? (1.0f / (float)ih) : 0.0f;
    float clip_x0 = (float)s->clip_x0, clip_y0 = (float)s->clip_y0;
    float clip_x1 = (float)s->clip_x1, clip_y1 = (float)s->clip_y1;

    zgl_quad sq;
    memset(&sq, 0, sizeof(sq));
    sq.kind = ZGL_K_BITMAP;

    for (i = 0; i < count; i++) {
        const float *q = quads + i * 10;
        float dx = q[0], dy = q[1], dw = q[2], dh = q[3];
        if (dw <= 0.0f) dw = fiw;
        if (dh <= 0.0f) dh = fih;
        float r_x1 = dx + dw, r_y1 = dy + dh;
        if (r_x1 <= clip_x0 || dx >= clip_x1 || r_y1 <= clip_y0 || dy >= clip_y1) {
            continue;
        }

        float sx = q[4], sy = q[5], sw = q[6], sh = q[7];
        u32 tint_raw = *(const u32 *)(q + 8);
        if (sw <= 0.0f) { sx = 0.0f; sw = fiw; }
        if (sh <= 0.0f) { sy = 0.0f; sh = fih; }
        sq.cx = dx + dw * 0.5f;
        sq.cy = dy + dh * 0.5f;
        sq.hw = dw * 0.5f;
        sq.hh = dh * 0.5f;
        sq.u0 = sx * inv_iw;
        sq.v0 = sy * inv_ih;
        sq.u1 = (sx + sw) * inv_iw;
        sq.v1 = (sy + sh) * inv_ih;
        zgl_color(sq.col0, tint_raw, 0);
        zgl_push(s, &sq, dx, dy, r_x1, r_y1);
    }
}

static void zgl_blit_pixels(zan_surface_t *s, const zan_bitmap *img,
                            int dx, int dy, int dw, int dh,
                            int sx, int sy, int sw, int sh) {
    float quad[10] = { (float)dx, (float)dy, (float)dw, (float)dh,
                       (float)sx, (float)sy, (float)sw, (float)sh, 0, 0 };
    u32 tint = 0xFFFFFFFFu;
    memcpy(&quad[8], &tint, sizeof(tint));
    zgl_blit_pixels_batch(s, img, quad, 1);
}

static void gl_composite_surface(zan_surface_t *dst, zan_surface_t *src,
                                 int x, int y, int w, int h,
                                 int scale_pm, int deg_tenths,
                                 int opacity_pm) {
    if (!dst || !src || dst == src) return;
    if (w > src->width) w = src->width;
    if (h > src->height) h = src->height;
    if (opacity_pm > 1000) opacity_pm = 1000;
    if (w <= 0 || h <= 0 || scale_pm <= 0 || opacity_pm <= 0) return;
    if (g_gl_state <= 0 || !zan_gl_ctx_make_current()) {
        gl_sync_to_cpu(src);
        gl_sync_to_cpu(dst);
        cpu_composite_surface(dst, src, x, y, w, h, scale_pm, deg_tenths, opacity_pm);
        return;
    }
    /* Ensure pending draws on src are flushed and CPU edits uploaded to src->tex. */
    zgl_flush();
    zgl_target *src_t = zgl_target_of(src);
    if (!src_t) {
        gl_sync_to_cpu(src);
        gl_sync_to_cpu(dst);
        cpu_composite_surface(dst, src, x, y, w, h, scale_pm, deg_tenths, opacity_pm);
        return;
    }
    zgl_upload(src, src_t);
    if (!zgl_begin(dst, ZGL_MODE_BLEND)) {
        gl_sync_to_cpu(src);
        gl_sync_to_cpu(dst);
        cpu_composite_surface(dst, src, x, y, w, h, scale_pm, deg_tenths, opacity_pm);
        return;
    }

    int deg = deg_tenths % 3600;
    if (deg < 0) deg += 3600;
    int is_exact = (deg == 0 && scale_pm == 1000);

    float hw = (float)w * 0.5f;
    float hh = (float)h * 0.5f;
    float dst_cx = (float)x + hw;
    float dst_cy = (float)y + hh;
    float out_x0, out_y0, out_x1, out_y1;

    zgl_quad q;
    memset(&q, 0, sizeof(q));
    q.kind = ZGL_K_LAYER;
    q.cx = dst_cx;
    q.cy = dst_cy;
    q.hw = hw;
    q.hh = hh;
    q.radius = (float)w;
    q.stroke = (float)h;
    q.p0 = (float)src_t->h;
    q.p1 = (float)opacity_pm / 1000.0f;
    q.p2 = is_exact ? 1.0f : 0.0f;

    if (is_exact) {
        out_x0 = (float)x;
        out_y0 = (float)y;
        out_x1 = (float)(x + w);
        out_y1 = (float)(y + h);
    } else {
        float scale = (float)scale_pm / 1000.0f;
        float inv_scale = 1.0f / scale;
        float rad = ((float)deg * 0.1f) * (3.14159265358979323846f / 180.0f);
        float c = cosf(rad);
        float s = sinf(rad);
        q.seg[0] = c * inv_scale;
        q.seg[1] = s * inv_scale;
        q.seg[2] = -s * inv_scale;
        q.seg[3] = c * inv_scale;
        float half_bw = (fabsf(c) * (float)w + fabsf(s) * (float)h) * 0.5f * scale;
        float half_bh = (fabsf(s) * (float)w + fabsf(c) * (float)h) * 0.5f * scale;
        out_x0 = floorf(dst_cx - half_bw) - 1.0f;
        out_y0 = floorf(dst_cy - half_bh) - 1.0f;
        out_x1 = ceilf(dst_cx + half_bw) + 1.0f;
        out_y1 = ceilf(dst_cy + half_bh) + 1.0f;
    }

    zgl_flush();
    g_zgl.bitmap_tex = src_t->tex;
    zgl_push(dst, &q, out_x0, out_y0, out_x1, out_y1);
    zgl_flush();
    g_zgl.bitmap_tex = 0;
    dst->painted = 1;
}

static int zgl_ensure_blur_targets(int need_w, int need_h) {
    if (need_w <= 0 || need_h <= 0) return 0;
    if (g_zgl.blur_fbo[0] && g_zgl.blur_fbo[1]
        && g_zgl.blur_cap_w >= need_w && g_zgl.blur_cap_h >= need_h) {
        return 1;
    }
    int cw = ((need_w + 63) / 64) * 64;
    int ch = ((need_h + 63) / 64) * 64;
    if (cw < 64) cw = 64;
    if (ch < 64) ch = 64;
    for (int i = 0; i < 2; i++) {
        if (g_zgl.blur_fbo[i]) gl.DeleteFramebuffers(1, &g_zgl.blur_fbo[i]);
        if (g_zgl.blur_tex[i]) gl.DeleteTextures(1, &g_zgl.blur_tex[i]);
        g_zgl.blur_fbo[i] = 0;
        g_zgl.blur_tex[i] = 0;
    }
    zgl_enum color_fmt = g_zgl.is_gles ? ZGL_RGBA : ZGL_BGRA;
    for (int i = 0; i < 2; i++) {
        gl.GenTextures(1, &g_zgl.blur_tex[i]);
        gl.BindTexture(ZGL_TEXTURE_2D, g_zgl.blur_tex[i]);
        gl.TexParameteri(ZGL_TEXTURE_2D, ZGL_TEXTURE_MIN_FILTER, ZGL_LINEAR);
        gl.TexParameteri(ZGL_TEXTURE_2D, ZGL_TEXTURE_MAG_FILTER, ZGL_LINEAR);
        gl.TexParameteri(ZGL_TEXTURE_2D, ZGL_TEXTURE_WRAP_S, ZGL_CLAMP_TO_EDGE);
        gl.TexParameteri(ZGL_TEXTURE_2D, ZGL_TEXTURE_WRAP_T, ZGL_CLAMP_TO_EDGE);
        gl.TexImage2D(ZGL_TEXTURE_2D, 0, ZGL_RGBA8, cw, ch, 0,
                      color_fmt, ZGL_UNSIGNED_BYTE, NULL);
        gl.GenFramebuffers(1, &g_zgl.blur_fbo[i]);
        gl.BindFramebuffer(ZGL_FRAMEBUFFER, g_zgl.blur_fbo[i]);
        gl.FramebufferTexture2D(ZGL_FRAMEBUFFER, ZGL_COLOR_ATTACHMENT0,
                                ZGL_TEXTURE_2D, g_zgl.blur_tex[i], 0);
        if (gl.CheckFramebufferStatus(ZGL_FRAMEBUFFER) != ZGL_FRAMEBUFFER_COMPLETE) {
            for (int j = 0; j <= i; j++) {
                if (g_zgl.blur_fbo[j]) gl.DeleteFramebuffers(1, &g_zgl.blur_fbo[j]);
                if (g_zgl.blur_tex[j]) gl.DeleteTextures(1, &g_zgl.blur_tex[j]);
                g_zgl.blur_fbo[j] = 0;
                g_zgl.blur_tex[j] = 0;
            }
            g_zgl.blur_cap_w = 0;
            g_zgl.blur_cap_h = 0;
            return 0;
        }
    }
    g_zgl.blur_cap_w = cw;
    g_zgl.blur_cap_h = ch;
    g_zgl.st_fbo = 0;
    return 1;
}

static int zgl_ensure_blur_cache_slot(zgl_blur_cache_entry *c, int bw, int bh) {
    if (bw <= 0 || bh <= 0) return 0;
    int need_alloc = (!c->tex || c->cap_w < bw || c->cap_h < bh
                      || c->cap_w > bw * 2 + 128 || c->cap_h > bh * 2 + 128);
    if (need_alloc) {
        int nw = ((bw + 31) / 32) * 32;
        int nh = ((bh + 31) / 32) * 32;
        if (nw < 32) nw = 32;
        if (nh < 32) nh = 32;
        zgl_enum color_fmt = g_zgl.is_gles ? ZGL_RGBA : ZGL_BGRA;
        if (!c->tex) {
            gl.GenTextures(1, &c->tex);
            gl.BindTexture(ZGL_TEXTURE_2D, c->tex);
            gl.TexParameteri(ZGL_TEXTURE_2D, ZGL_TEXTURE_MIN_FILTER, ZGL_LINEAR);
            gl.TexParameteri(ZGL_TEXTURE_2D, ZGL_TEXTURE_MAG_FILTER, ZGL_LINEAR);
            gl.TexParameteri(ZGL_TEXTURE_2D, ZGL_TEXTURE_WRAP_S, ZGL_CLAMP_TO_EDGE);
            gl.TexParameteri(ZGL_TEXTURE_2D, ZGL_TEXTURE_WRAP_T, ZGL_CLAMP_TO_EDGE);
        } else {
            gl.BindTexture(ZGL_TEXTURE_2D, c->tex);
        }
        gl.TexImage2D(ZGL_TEXTURE_2D, 0, ZGL_RGBA8, nw, nh, 0,
                      color_fmt, ZGL_UNSIGNED_BYTE, NULL);
        c->cap_w = nw;
        c->cap_h = nh;
    }
    if (!g_zgl.blur_cache_fbo) {
        gl.GenFramebuffers(1, &g_zgl.blur_cache_fbo);
        g_zgl.blur_cache_fbo_checked = 0;
    }
    gl.BindFramebuffer(ZGL_FRAMEBUFFER, g_zgl.blur_cache_fbo);
    gl.FramebufferTexture2D(ZGL_FRAMEBUFFER, ZGL_COLOR_ATTACHMENT0,
                            ZGL_TEXTURE_2D, c->tex, 0);
    if (!g_zgl.blur_cache_fbo_checked) {
        if (gl.CheckFramebufferStatus(ZGL_FRAMEBUFFER) != ZGL_FRAMEBUFFER_COMPLETE) {
            gl.FramebufferTexture2D(ZGL_FRAMEBUFFER, ZGL_COLOR_ATTACHMENT0,
                                    ZGL_TEXTURE_2D, 0, 0);
            zgl_blur_cache_drop(c);
            g_zgl.st_fbo = 0;
            return 0;
        }
        g_zgl.blur_cache_fbo_checked = 1;
    }
    c->bw = bw;
    c->bh = bh;
    g_zgl.st_fbo = 0;
    return 1;
}

static void gl_blur(zan_surface_t *s, int x, int y, int w, int h,
                    int radius, int slot, int dirty,
                    int corner_radius, int corner_mask) {
    if (!s || w <= 0 || h <= 0 || radius <= 0) return;
    if (g_gl_state <= 0 || !g_zgl.prog_blur || !g_zgl.prog_blur_comp
        || !zan_gl_ctx_make_current()) {
        gl_sync_to_cpu(s);
        cpu_blur(s, x, y, w, h, radius, slot, dirty, corner_radius, corner_mask);
        return;
    }
    int x0 = clamp_i(x, 0, s->width);
    int y0 = clamp_i(y, 0, s->height);
    int x1 = zgl_snap_edge(x, w, s->width);
    int y1 = zgl_snap_edge(y, h, s->height);
    if (x1 <= x0 || y1 <= y0) return;

    zgl_flush();
    zgl_target *t = zgl_target_of(s);
    if (!t) return;
    zgl_upload(s, t);

    int pad = clamp_i(radius, 2, 32);
    int sx0 = clamp_i(x0 - pad, 0, s->width);
    int sy0 = clamp_i(y0 - pad, 0, s->height);
    int sx1 = clamp_i(x1 + pad, 0, s->width);
    int sy1 = clamp_i(y1 + pad, 0, s->height);
    int sw = sx1 - sx0;
    int sh = sy1 - sy0;

    int tiles_clean = (t->base_kind != 0 && zgl_target_tiles_clean(t, sx0, sy0, sx1, sy1));
    zgl_blur_cache_entry *ce =
        (slot >= 0 && slot < ZGL_BLUR_CACHE_SLOTS) ? &g_zgl_blurs[slot] : NULL;
    int cache_hit = 0;
    if (ce && ce->valid && ce->tex
        && ce->sid == s->id && ce->x == x && ce->y == y
        && ce->w == w && ce->h == h && ce->radius == radius) {
        if (!dirty) {
            cache_hit = 1;
        } else if (tiles_clean && ce->base_kind == t->base_kind
                   && ce->base_slot == t->base_slot
                   && ce->base_gen == t->base_gen
                   && ce->base_color == t->base_color) {
            cache_hit = 1;
        }
    }
    if (cache_hit) {
        /* 命中 GPU 模糊缓存：跳过降采样与 Dual-Kawase 多趟过滤，直接合成上屏。 */
        gl.Disable(ZGL_SCISSOR_TEST);
        gl.BindVertexArray(g_zgl.blur_vao);
        if (g_zgl.st_fbo != t->fbo) {
            gl.BindFramebuffer(ZGL_FRAMEBUFFER, t->fbo);
            g_zgl.st_fbo = t->fbo;
        }
        if (g_zgl.st_vp_w != t->w || g_zgl.st_vp_h != t->h) {
            gl.Viewport(0, 0, t->w, t->h);
            g_zgl.st_vp_w = t->w;
            g_zgl.st_vp_h = t->h;
        }
        gl.Enable(ZGL_BLEND);
        gl.BlendFunc(ZGL_SRC_ALPHA, ZGL_ONE_MINUS_SRC_ALPHA);
        gl.UseProgram(g_zgl.prog_blur_comp);
        gl.ActiveTexture(ZGL_TEXTURE0);
        gl.BindTexture(ZGL_TEXTURE_2D, ce->tex);
        gl.Uniform1i(g_zgl.u_bcomp_tex, 0);
        gl.Uniform2f(g_zgl.u_bcomp_vp, (float)t->w, (float)t->h);
        gl.Uniform4f(g_zgl.u_bcomp_rect, (float)x, (float)y, (float)w, (float)h);
        gl.Uniform4f(g_zgl.u_bcomp_uvrect, ce->cu0, ce->cv0, ce->cu1, ce->cv1);
        gl.Uniform4f(g_zgl.u_bcomp_shape, (float)corner_radius, (float)corner_mask, 0.0f, 0.0f);
        gl.Uniform4f(g_zgl.u_bcomp_clip, (float)s->clip_x0, (float)s->clip_y0,
                     (float)s->clip_x1, (float)s->clip_y1);
        gl.DrawArrays(ZGL_TRIANGLES, 0, 6);
        g_zgl.st_vao = 0;
        g_zgl.st_prog = 0;
        g_zgl.st_blend = 0;
        g_zgl.mode = ZGL_MODE_NONE;
        zgl_target_mark_dirty(t, x0, y0, x1, y1);
        t->gpu_ahead = 1;
        s->painted = 1;
        return;
    }

    int hw = (sw + 1) / 2;
    int hh = (sh + 1) / 2;
    if (hw < 1) hw = 1;
    if (hh < 1) hh = 1;
    int use_quarter = (radius >= 16 && sw >= 32 && sh >= 32);
    int bw = use_quarter ? (hw + 1) / 2 : hw;
    int bh = use_quarter ? (hh + 1) / 2 : hh;
    if (bw < 1) bw = 1;
    if (bh < 1) bh = 1;
    if (!zgl_ensure_blur_targets(hw, hh)) {
        gl_sync_to_cpu(s);
        cpu_blur(s, x, y, w, h, radius, slot, dirty, corner_radius, corner_mask);
        return;
    }

    float inv_tw = 1.0f / (float)t->w;
    float inv_th = 1.0f / (float)t->h;
    float inv_cw = 1.0f / (float)g_zgl.blur_cap_w;
    float inv_ch = 1.0f / (float)g_zgl.blur_cap_h;

    /* Pass 0: Downsample t->tex sub-rect into blur_fbo[0] at half-res (hw x hh) */
    gl.Disable(ZGL_BLEND);
    gl.Disable(ZGL_SCISSOR_TEST);
    gl.BindVertexArray(g_zgl.blur_vao);
    gl.UseProgram(g_zgl.prog_blur);
    gl.ActiveTexture(ZGL_TEXTURE0);
    gl.BindTexture(ZGL_TEXTURE_2D, t->tex);
    gl.TexParameteri(ZGL_TEXTURE_2D, ZGL_TEXTURE_MIN_FILTER, ZGL_LINEAR);
    gl.TexParameteri(ZGL_TEXTURE_2D, ZGL_TEXTURE_MAG_FILTER, ZGL_LINEAR);

    float src_u0 = (float)sx0 * inv_tw;
    float src_u1 = (float)sx1 * inv_tw;
    float src_v0 = (float)(s->height - sy1) * inv_th;
    float src_v1 = (float)(s->height - sy0) * inv_th;
    gl.BindFramebuffer(ZGL_FRAMEBUFFER, g_zgl.blur_fbo[0]);
    gl.Viewport(0, 0, hw, hh);
    gl.Uniform1i(g_zgl.u_blur_tex, 0);
    gl.Uniform4f(g_zgl.u_blur_uvrect, src_u0, src_v0, src_u1, src_v1);
    gl.Uniform2f(g_zgl.u_blur_step, inv_tw, inv_th);
    gl.Uniform4f(g_zgl.u_blur_clamp, src_u0 + 0.5f * inv_tw, src_v0 + 0.5f * inv_th,
                 src_u1 - 0.5f * inv_tw, src_v1 - 0.5f * inv_th);
    gl.Uniform1i(g_zgl.u_blur_mode, 0);
    gl.DrawArrays(ZGL_TRIANGLES, 0, 6);

    gl.TexParameteri(ZGL_TEXTURE_2D, ZGL_TEXTURE_MIN_FILTER, ZGL_NEAREST);
    gl.TexParameteri(ZGL_TEXTURE_2D, ZGL_TEXTURE_MAG_FILTER, ZGL_NEAREST);

    int cur = 0;
    if (use_quarter) {
        /* Pass 0b: Downsample 1/2-res -> 1/4-res into blur_fbo[1] for heavy glass blurs */
        float h_max_u = (float)hw * inv_cw;
        float h_max_v = (float)hh * inv_ch;
        gl.BindFramebuffer(ZGL_FRAMEBUFFER, g_zgl.blur_fbo[1]);
        gl.Viewport(0, 0, bw, bh);
        gl.BindTexture(ZGL_TEXTURE_2D, g_zgl.blur_tex[0]);
        gl.Uniform4f(g_zgl.u_blur_uvrect, 0.0f, 0.0f, h_max_u, h_max_v);
        gl.Uniform2f(g_zgl.u_blur_step, inv_cw, inv_ch);
        gl.Uniform4f(g_zgl.u_blur_clamp, 0.5f * inv_cw, 0.5f * inv_ch,
                     h_max_u - 0.5f * inv_cw, h_max_v - 0.5f * inv_ch);
        gl.Uniform1i(g_zgl.u_blur_mode, 0);
        gl.DrawArrays(ZGL_TRIANGLES, 0, 6);
        cur = 1;
    }

    /* Passes 1..K: Dual-Kawase ping-pong tent filter */
    int passes = use_quarter ? 2 : ((radius <= 5) ? 1 : (radius <= 14) ? 2 : 3);
    float max_u = (float)bw * inv_cw;
    float max_v = (float)bh * inv_ch;
    float base_off = use_quarter
        ? ((float)radius * 0.08f + 0.5f)
        : ((float)radius * 0.16f + 0.5f);
    int cached_out = (ce != NULL && zgl_ensure_blur_cache_slot(ce, bw, bh));
    for (int i = 0; i < passes; i++) {
        int nxt = 1 - cur;
        float off = base_off * (1.0f + (float)i * 0.6f);
        int is_last = (i == passes - 1);
        gl.BindFramebuffer(ZGL_FRAMEBUFFER,
                           (is_last && cached_out) ? g_zgl.blur_cache_fbo : g_zgl.blur_fbo[nxt]);
        gl.Viewport(0, 0, bw, bh);
        gl.BindTexture(ZGL_TEXTURE_2D, g_zgl.blur_tex[cur]);
        gl.Uniform4f(g_zgl.u_blur_uvrect, 0.0f, 0.0f, max_u, max_v);
        gl.Uniform2f(g_zgl.u_blur_step, off * inv_cw, off * inv_ch);
        gl.Uniform4f(g_zgl.u_blur_clamp, 0.5f * inv_cw, 0.5f * inv_ch,
                     max_u - 0.5f * inv_cw, max_v - 0.5f * inv_ch);
        gl.Uniform1i(g_zgl.u_blur_mode, 1);
        gl.DrawArrays(ZGL_TRIANGLES, 0, 6);
        cur = nxt;
    }

    zgl_uint comp_tex = g_zgl.blur_tex[cur];
    float cu0, cu1, cv0, cv1;
    if (cached_out) {
        float c_inv_w = 1.0f / (float)ce->cap_w;
        float c_inv_h = 1.0f / (float)ce->cap_h;
        float c_max_u = (float)bw * c_inv_w;
        float c_max_v = (float)bh * c_inv_h;
        float c_lo_u = 0.5f * c_inv_w;
        float c_hi_u = c_max_u - 0.5f * c_inv_w;
        float c_lo_v = 0.5f * c_inv_h;
        float c_hi_v = c_max_v - 0.5f * c_inv_h;
        if (c_hi_u < c_lo_u) { c_lo_u = 0.5f * c_max_u; c_hi_u = c_lo_u; }
        if (c_hi_v < c_lo_v) { c_lo_v = 0.5f * c_max_v; c_hi_v = c_lo_v; }
        comp_tex = ce->tex;
        cu0 = ((float)(x - sx0) / (float)sw) * c_max_u;
        cu1 = ((float)(x + w - sx0) / (float)sw) * c_max_u;
        cv0 = ((float)(sy1 - (y + h)) / (float)sh) * c_max_v;
        cv1 = ((float)(sy1 - y) / (float)sh) * c_max_v;
        if (cu0 < c_lo_u) cu0 = c_lo_u;
        if (cu1 > c_hi_u) cu1 = c_hi_u;
        if (cv0 < c_lo_v) cv0 = c_lo_v;
        if (cv1 > c_hi_v) cv1 = c_hi_v;
        ce->valid = 1;
        ce->sid = s->id;
        ce->x = x; ce->y = y; ce->w = w; ce->h = h;
        ce->radius = radius;
        ce->cu0 = cu0; ce->cv0 = cv0; ce->cu1 = cu1; ce->cv1 = cv1;
        if (tiles_clean) {
            ce->base_kind = t->base_kind;
            ce->base_slot = t->base_slot;
            ce->base_gen = t->base_gen;
            ce->base_color = t->base_color;
        } else {
            ce->base_kind = 0;
            ce->base_slot = -1;
            ce->base_gen = 0;
            ce->base_color = 0;
        }
    } else {
        cu0 = ((float)(x - sx0) / (float)sw) * max_u;
        cu1 = ((float)(x + w - sx0) / (float)sw) * max_u;
        cv0 = ((float)(sy1 - (y + h)) / (float)sh) * max_v;
        cv1 = ((float)(sy1 - y) / (float)sh) * max_v;
    }

    /* Final composite back onto t->fbo with rounded-corner SDF mask & clip */
    gl.BindFramebuffer(ZGL_FRAMEBUFFER, t->fbo);
    gl.Viewport(0, 0, t->w, t->h);
    gl.Enable(ZGL_BLEND);
    gl.BlendFunc(ZGL_SRC_ALPHA, ZGL_ONE_MINUS_SRC_ALPHA);
    gl.UseProgram(g_zgl.prog_blur_comp);
    gl.BindTexture(ZGL_TEXTURE_2D, comp_tex);
    gl.Uniform1i(g_zgl.u_bcomp_tex, 0);
    gl.Uniform2f(g_zgl.u_bcomp_vp, (float)t->w, (float)t->h);
    gl.Uniform4f(g_zgl.u_bcomp_rect, (float)x, (float)y, (float)w, (float)h);
    gl.Uniform4f(g_zgl.u_bcomp_uvrect, cu0, cv0, cu1, cv1);
    gl.Uniform4f(g_zgl.u_bcomp_shape, (float)corner_radius, (float)corner_mask, 0.0f, 0.0f);
    gl.Uniform4f(g_zgl.u_bcomp_clip, (float)s->clip_x0, (float)s->clip_y0,
                 (float)s->clip_x1, (float)s->clip_y1);
    gl.DrawArrays(ZGL_TRIANGLES, 0, 6);

    g_zgl.st_fbo = t->fbo;
    g_zgl.st_vao = 0;
    g_zgl.st_prog = 0;
    g_zgl.st_vp_w = t->w;
    g_zgl.st_vp_h = t->h;
    g_zgl.st_blend = 0;
    g_zgl.mode = ZGL_MODE_NONE;
    zgl_target_mark_dirty(t, x0, y0, x1, y1);
    t->gpu_ahead = 1;
    s->painted = 1;
}

static const zan_gui_backend zan_gl_backend = {
    .name         = "gl",
    .clear_rect   = gl_clear_rect,
    .fill_rect    = gl_fill_rect,
    .fill_round   = gl_fill_round,
    .draw_round   = gl_draw_round,
    .surface_round = gl_surface_round,
    .fill_vgrad   = gl_fill_vgrad,
    .fill_grad    = gl_fill_grad,
    .shadow_round = gl_shadow_round,
    .fill_circle  = gl_fill_circle,
    .draw_circle  = gl_draw_circle,
    .fill_radial  = gl_fill_radial,
    .fill_sector  = gl_fill_sector,
    .draw_line    = gl_draw_line,
    .polyline     = gl_polyline,
    .polybatch    = gl_polybatch,
    .blur         = gl_blur,
    .snapshot     = gl_snapshot,
    .snapshot_patch = gl_snapshot_patch,
    .restore      = gl_restore,
    .draw_text    = NULL,
    .glyph_run    = gl_glyph_run,
    .blit_pixels  = zgl_blit_pixels,
    .blit_pixels_batch = zgl_blit_pixels_batch,
    .composite_surface = gl_composite_surface,
    .set_clip     = gl_set_clip,
    .flush        = gl_flush,
    .read_pixels  = gl_read_pixels,
    .present      = gl_present,
    .drop_window  = gl_drop_window,
    .drop_surface = gl_drop_surface,
    .sync_to_cpu  = gl_sync_to_cpu,
    .sync_from_cpu = gl_sync_from_cpu,
};

int zan_gui_internal_gl_install(void) {
    if (!zgl_init()) return 0;
    zan_gui_internal_set_backend(&zan_gl_backend);
    return 1;
}

static void zcad_drop_all(void);

void zan_gui_internal_gl_drop_present(void) {
    if (g_gl_state <= 0) return;
    if (!zan_gl_ctx_make_current()) return;
    zgl_flush();
    zcad_drop_all();
    zgl_cleanup_extensions(-1);
    ++g_gpu_epoch;
    for (int i = 0; i < ZGL_BITMAP_CAP; i++) zgl_bitmap_drop(i);
    for (int i = 0; i < 2; i++) {
        if (g_zgl.blur_fbo[i]) gl.DeleteFramebuffers(1, &g_zgl.blur_fbo[i]);
        if (g_zgl.blur_tex[i]) gl.DeleteTextures(1, &g_zgl.blur_tex[i]);
        g_zgl.blur_fbo[i] = 0;
        g_zgl.blur_tex[i] = 0;
    }
    if (g_zgl.blur_cache_fbo) {
        gl.DeleteFramebuffers(1, &g_zgl.blur_cache_fbo);
        g_zgl.blur_cache_fbo = 0;
    }
    g_zgl.blur_cache_fbo_checked = 0;
    zgl_blurs_drop_all();
    g_zgl.blur_cap_w = 0;
    g_zgl.blur_cap_h = 0;
    for (int i = 0; i < g_surface_count; i++)
        if (g_surfaces[i]) gl_drop_surface(g_surfaces[i]);
    zgl_invalidate_state();
    zan_gl_ctx_present_drop_all();
}

EXPORT i32 zan_gui_gpu_begin(i32 surface_id, zan_gpu_frame *frame) {
    if (!frame || surface_id < 0 || surface_id >= g_surface_count) return 0;
    zan_surface_t *s = g_surfaces[surface_id];
    if (!s || s->be != &zan_gl_backend || g_gl_state <= 0
        || !zan_gl_ctx_make_current()) return 0;
    zgl_flush();
    zgl_target *t = zgl_target_of(s);
    if (!t) return 0;
    zgl_upload(s, t);
    gl.BindFramebuffer(ZGL_FRAMEBUFFER, t->fbo);
    gl.Viewport(0, 0, s->width, s->height);
    frame->api = &gl;
    frame->framebuffer = t->fbo;
    frame->width = s->width;
    frame->height = s->height;
    frame->clip_x = s->clip_x0;
    frame->clip_y = s->clip_y0;
    frame->clip_w = s->clip_x1 - s->clip_x0;
    frame->clip_h = s->clip_y1 - s->clip_y0;
    frame->epoch = g_gpu_epoch;
    return 1;
}

/* After external GL drawing the driver cannot know what the pixels hold, so it
 * marks the target non-opaque. Every translucent 2D draw onto a non-opaque
 * target then takes the shader-over path with a flush per quad (~70 us each), which made
 * a 3D game's HUD cost 30+ ms per frame. A caller that knows it left the
 * whole surface opaque (a 3D frame with a sky or full clear) ends with
 * zan_gui_gpu_end_opaque so 2D drawing on top batches normally. */
static void zgl_gpu_end_impl(i32 surface_id, int opaque);
EXPORT void zan_gui_gpu_end(i32 surface_id) { zgl_gpu_end_impl(surface_id, 0); }
EXPORT void zan_gui_gpu_end_opaque(i32 surface_id) { zgl_gpu_end_impl(surface_id, 1); }
static void zgl_gpu_end_impl(i32 surface_id, int opaque) {
    if (surface_id < 0 || surface_id >= g_surface_count) return;
    zan_surface_t *s = g_surfaces[surface_id];
    if (!s || s->be != &zan_gl_backend || g_gl_state <= 0) return;
    zgl_target *t = zgl_target_of(s);
    if (!t) return;
    gl.Disable(ZGL_DEPTH_TEST);
    gl.Disable(ZGL_SCISSOR_TEST);
    gl.Enable(ZGL_BLEND);
    gl.BlendFuncSeparate(ZGL_SRC_ALPHA, ZGL_ONE_MINUS_SRC_ALPHA,
                          ZGL_ONE, ZGL_ONE_MINUS_SRC_ALPHA);
    gl.BindVertexArray(0);
    gl.BindFramebuffer(ZGL_FRAMEBUFFER, t->fbo);
    zgl_invalidate_state();
    t->opaque_dst = opaque ? 1 : 0;
    t->gpu_ahead = 1;
    s->painted = 1;
}

EXPORT u32 zan_gui_gpu_program(const char *vertex, const char *fragment) {
    if (!vertex || !fragment || g_gl_state <= 0
        || !zan_gl_ctx_make_current()) return 0;
    return zgl_link(vertex, fragment);
}

EXPORT u32 zan_gui_gpu_texture(const zan_bitmap *bitmap) {
    return zgl_bitmap_tex(bitmap);
}

#include "gui_gl_cad_shaders.c"
#include "gui_gl_cad.c"
