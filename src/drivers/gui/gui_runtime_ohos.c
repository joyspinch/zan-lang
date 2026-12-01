/* gui_runtime_ohos */

#ifdef ZAN_GUI_OHOS

#include <dlfcn.h>
#include <errno.h>
#include <math.h>
#include <pthread.h>
#include <time.h>
#include <EGL/egl.h>
#include <GLES3/gl3.h>
#include <native_window/external_window.h>

typedef int (*FnNWRequestBuffer)(OHNativeWindow *, OHNativeWindowBuffer **, int *);
typedef int (*FnNWFlushBuffer)(OHNativeWindow *, OHNativeWindowBuffer *, int, Region *);
typedef BufferHandle *(*FnNWGetBufferHandle)(OHNativeWindowBuffer *);
typedef int (*FnNWHandleOpt)(OHNativeWindow *, int, ...);
static FnNWRequestBuffer   g_nw_request;
static FnNWFlushBuffer     g_nw_flush;
static FnNWGetBufferHandle g_nw_getbh;
static FnNWHandleOpt       g_nw_handleopt;

typedef struct {
    void *nw;
    int w, h;
    int attached;
    int closed;

    /* OpenHarmony EGL 呈现状态：在 surface 附着或首次 present 时创建 */
    EGLDisplay egl_dpy;
    EGLSurface egl_surf;
    void      *surf_nw;
    int        surf_w, surf_h;
    EGLContext egl_ctx;
    GLuint     gl_prog;
    GLuint     gl_tex;
    GLuint     gl_vbo;
    int        tex_w, tex_h;
} zan_ohos_win_t;
static zan_ohos_win_t g_owin;
#define ZAN_OHOS_HWND ((iptr)&g_owin)

static int  g_window_width  = 0;
static int  g_window_height = 0;
static int  g_dpi           = 96;

static int  g_safe_area_top    = 0;
static int  g_safe_area_bottom = 0;
static int  g_safe_area_left   = 0;
static int  g_safe_area_right  = 0;

EXPORT void zan_gui_ohos_set_safe_area(i32 top, i32 bottom, i32 left, i32 right) {
    if (top >= 0) g_safe_area_top = (int)top;
    if (bottom >= 0) g_safe_area_bottom = (int)bottom;
    if (left >= 0) g_safe_area_left = (int)left;
    if (right >= 0) g_safe_area_right = (int)right;
}

static int  g_keyboard_height  = 0;

EXPORT void zan_gui_ohos_set_keyboard_height(i32 height) {
    if (height >= 0) g_keyboard_height = (int)height;
}

#include "gui_runtime_ohos_events.c"

/* XComponent 回调桥接（接收 ArkTS 宿主分发的生命周期与触控事件） */

EXPORT void zan_gui_ohos_attach(void *nw, int w, int h) {
    if (!nw || w <= 0 || h <= 0) return;
    /* The host must report the new absolute surface geometry after attaching. */
    ohos_window_attach(nw, w, h);

    /* 特性探测：真机优先使用 BufferQueue 直写，模拟器回退 EGL 呈现 */
    if (!g_nw_request) {
        g_nw_request = (FnNWRequestBuffer)dlsym(
            RTLD_DEFAULT, "OH_NativeWindow_NativeWindowRequestBuffer");
        g_nw_flush = (FnNWFlushBuffer)dlsym(
            RTLD_DEFAULT, "OH_NativeWindow_NativeWindowFlushBuffer");
        g_nw_getbh = (FnNWGetBufferHandle)dlsym(
            RTLD_DEFAULT, "OH_NativeWindow_GetBufferHandleFromNative");
        g_nw_handleopt = (FnNWHandleOpt)dlsym(
            RTLD_DEFAULT, "OH_NativeWindow_NativeWindowHandleOpt");
    }
    if (g_nw_request && g_nw_handleopt) {
        /* 窗口重附着或旋转：重新配置窗口像素格式 (WINDOW_FORMAT_RGBA_8888) */
        int32_t fmt = 2; /* NATIVEBUFFER_PIXEL_FMT_BGRA_8888 */
        g_nw_handleopt((OHNativeWindow *)nw, SET_FORMAT, fmt);
    }
}

static i64 ohs_tick_ms(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return (i64)ts.tv_sec * 1000 + ts.tv_nsec / 1000000;
}

#define OH_TOUCH_SLOP2   64.0f
#define OH_TOUCH_HIST    8
#define OH_FLING_START_PX_S 250.0f
#define OH_FLING_STOP_PX_S  120.0f
#define OH_FLING_TAU_MS     400.0f

static int   g_tg_down, g_tg_drag;
static float g_tg_ax, g_tg_ay;
static float g_tg_x, g_tg_y;
static float g_tg_acc;
static long long g_tg_ht[OH_TOUCH_HIST];
static float g_tg_hy[OH_TOUCH_HIST];
static int   g_tg_hn, g_tg_hi;

static int g_fling_active;
static float g_fling_v;
static float g_fling_acc;
static int   g_fling_x, g_fling_y;
static long long g_fling_last;
static pthread_t g_fling_thr;
static int g_fling_thr_up;

static void *fling_thread(void *arg) {
    (void)arg;
    for (;;) {
        int live;
        pthread_mutex_lock(&g_oq_lock);
        live = g_fling_active;
        if (live) {
            long long now = ohs_tick_ms();
            float dt = (float)(now - g_fling_last) / 1000.0f;
            g_fling_last = now;
            if (dt > 0) {
                g_fling_v *= expf(-dt * 1000.0f / OH_FLING_TAU_MS);
                g_fling_acc += g_fling_v * dt * 288.0f / (float)g_dpi;
                int delta = (int)g_fling_acc;
                if (delta != 0) {
                    g_fling_acc -= (float)delta;
                    oq_push_locked(13, g_fling_x, g_fling_y, 0, delta, 0);
                }
            }
            if (fabsf(g_fling_v) < OH_FLING_STOP_PX_S) g_fling_active = 0;
        }
        pthread_mutex_unlock(&g_oq_lock);
        if (!live) break;
        struct timespec ts = { 0, 16 * 1000 * 1000 };
        nanosleep(&ts, NULL);
    }
    g_fling_thr_up = 0;
    return NULL;
}

static void fling_cancel_locked(void) { g_fling_active = 0; }

static void fling_start(float v, int x, int y) {
    if (fabsf(v) < OH_FLING_START_PX_S) return;
    pthread_mutex_lock(&g_oq_lock);
    g_fling_v = v;
    g_fling_acc = 0;
    g_fling_x = x; g_fling_y = y;
    g_fling_last = ohs_tick_ms();
    g_fling_active = 1;
    int need = !g_fling_thr_up;
    g_fling_thr_up = 1;
    pthread_mutex_unlock(&g_oq_lock);
    if (need && pthread_create(&g_fling_thr, NULL, fling_thread, NULL) != 0)
        g_fling_thr_up = 0;
}

static int g_ohos_touch_mode = -1;

static int ohos_touch_mode_get(void) {
    if (g_ohos_touch_mode < 0) {
        const char *raw = getenv("ZAN_GUI_RAW_TOUCH");
        if (raw && strcmp(raw, "1") == 0) {
            g_ohos_touch_mode = 2;
        } else {
            const char *tg = getenv("ZAN_GUI_TOUCH_GAME");
            g_ohos_touch_mode = (tg && strcmp(tg, "1") == 0) ? 1 : 0;
        }
    }
    return g_ohos_touch_mode;
}

EXPORT void zan_gui_set_touch_mode(i32 mode) {
    int next = mode < 0 ? 0 : (mode > 2 ? 2 : (int)mode);
    pthread_mutex_lock(&g_oq_lock);
    int cur = ohos_touch_mode_get();
    if (cur != next) {
        fling_cancel_locked();
        g_tg_down = 0;
        if (cur == 2) oq_push_locked(18, 0, 0, -1, 0, 0);
        g_ohos_touch_mode = next;
    }
    pthread_mutex_unlock(&g_oq_lock);
}

EXPORT void zan_gui_ohos_touch(int action, int x, int y);

EXPORT void zan_gui_ohos_touch_pointer(int action, int pointer_id, int x, int y) {
    /* action: 0 = down, 1 = move, 2 = up, 3 = cancel. */
    if (ohos_touch_mode_get() == 2) {
        int kind = 16;
        if (action == 0) kind = 15;
        else if (action == 1) kind = 16;
        else if (action == 2) kind = 17;
        else if (action == 3) kind = 18;
        else return;
        pthread_mutex_lock(&g_oq_lock);
        fling_cancel_locked();
        oq_push_locked(kind, x, y, pointer_id, 0, 0);
        pthread_mutex_unlock(&g_oq_lock);
        return;
    }
    if (pointer_id == 0) {
        zan_gui_ohos_touch(action == 3 ? 2 : action, x, y);
    }
}

EXPORT void zan_gui_ohos_touch(int action, int x, int y) {
    /* action: 0 = down, 1 = move, 2 = up, 3 = cancel. */
    static int px = 0, py = 0;
    if (x < 0 && y < 0) { x = px; y = py; }
    px = x; py = y;
    if (ohos_touch_mode_get() == 2) {
        zan_gui_ohos_touch_pointer(action, 0, x, y);
        return;
    }

    if (action == 0) {
        pthread_mutex_lock(&g_oq_lock);
        fling_cancel_locked();
        g_tg_down = 1; g_tg_drag = 0; g_tg_acc = 0;
        g_tg_x = g_tg_ax = (float)x;
        g_tg_y = g_tg_ay = (float)y;
        g_tg_hn = 1; g_tg_hi = 1 % OH_TOUCH_HIST;
        g_tg_ht[0] = ohs_tick_ms(); g_tg_hy[0] = g_tg_y;
        oq_push_locked(1, (int)g_tg_ax, (int)g_tg_ay, 0, 0, 0);
        oq_push_locked(2, (int)g_tg_ax, (int)g_tg_ay, 0, 0, 0);
        pthread_mutex_unlock(&g_oq_lock);
        return;
    }
    if (action == 1 && g_tg_down) {
        pthread_mutex_lock(&g_oq_lock);
        float fx = (float)x, fy = (float)y;
        if (!g_tg_drag) {
            float dx = fx - g_tg_ax, dy = fy - g_tg_ay;
            if (dx * dx + dy * dy < OH_TOUCH_SLOP2) {
                pthread_mutex_unlock(&g_oq_lock);
                return; /* slop: still a tap */
            }
            g_tg_drag = 1;
        }
        g_tg_acc += (fy - g_tg_y) * 288.0f / (float)g_dpi;
        int delta = (int)g_tg_acc;
        if (delta != 0) {
            g_tg_acc -= (float)delta;
            oq_push_locked(13, x, y, 0, delta, 0);
        }
        g_tg_ht[g_tg_hi] = ohs_tick_ms(); g_tg_hy[g_tg_hi] = fy;
        g_tg_hi = (g_tg_hi + 1) % OH_TOUCH_HIST;
        if (g_tg_hn < OH_TOUCH_HIST) g_tg_hn++;
        g_tg_x = fx; g_tg_y = fy;
        /* 触控滚轮事件转换与光标坐标同步更新 */
        if (delta == 0) oq_push_flag_locked(1, x, y, 0, 0, 0);
        pthread_mutex_unlock(&g_oq_lock);
        return;
    }
    if (action == 2 && g_tg_down) {
        g_tg_down = 0;
        pthread_mutex_lock(&g_oq_lock);
        if (g_tg_drag) {
            oq_push_flag_locked(3, (int)g_tg_x, (int)g_tg_y, 0, 0, 0);
            pthread_mutex_unlock(&g_oq_lock);
            /* 计算滑动释放速度 (~120ms 时间窗口滑动惯性) */
            int last = (g_tg_hi + OH_TOUCH_HIST - 1) % OH_TOUCH_HIST;
            int old = last;
            for (int k = 0; k < g_tg_hn; k++) {
                int idx = (last - k + OH_TOUCH_HIST) % OH_TOUCH_HIST;
                if (g_tg_ht[idx] + 120 < g_tg_ht[last]) break;
                old = idx;
            }
            long long span = g_tg_ht[last] - g_tg_ht[old];
            if (span > 0 && g_tg_hn >= 2) {
                float v = (g_tg_hy[last] - g_tg_hy[old]) * 1000.0f
                          / (float)span;
                fling_start(v, (int)g_tg_x, (int)g_tg_y);
            }
        } else {
            /* 单击事件完成：手指按下时已发送位置与按下事件，此处仅发送抬起 */
            int ax = (int)g_tg_ax, ay = (int)g_tg_ay;
            oq_push_locked(3, ax, ay, 0, 0, 0);
            pthread_mutex_unlock(&g_oq_lock);
        }
        return;
    }
}


#include "gui_runtime_ohos_input.c"
#include "gui_runtime_ohos_clipboard.c"


static const char *k_ohos_vs =
    "attribute vec2 a_pos;\n"
    "varying vec2 v_uv;\n"
    "void main() {\n"
    "    gl_Position = vec4(a_pos, 0.0, 1.0);\n"
    "    v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);\n"
    "}\n";
static const char *k_ohos_fs =
    "precision mediump float;\n"
    "uniform sampler2D u_tex;\n"
    "varying vec2 v_uv;\n"
    "void main() {\n"
    "    vec4 c = texture2D(u_tex, v_uv);\n"
    "    gl_FragColor = vec4(c.b, c.g, c.r, c.a);\n"
    "}\n";

static GLuint ohos_compile(GLenum type, const char *src) {
    GLuint sh = glCreateShader(type);
    glShaderSource(sh, 1, &src, NULL);
    glCompileShader(sh);
    GLint ok = 0;
    glGetShaderiv(sh, GL_COMPILE_STATUS, &ok);
    if (!ok) { glDeleteShader(sh); return 0; }
    return sh;
}

/* EGL 呈现环境初始化（支持窗口旋转与重连） */
static int ohos_gl_surface(zan_ohos_win_t *w) {
    if (!w->egl_dpy) {
        w->egl_dpy = eglGetDisplay(EGL_DEFAULT_DISPLAY);
        if (w->egl_dpy == EGL_NO_DISPLAY || !eglInitialize(w->egl_dpy, NULL, NULL))
            return 1;
    }
    const EGLint cfg_attrs[] = {
        EGL_SURFACE_TYPE, EGL_WINDOW_BIT,
        EGL_RENDERABLE_TYPE, EGL_OPENGL_ES2_BIT,
        EGL_RED_SIZE, 8, EGL_GREEN_SIZE, 8, EGL_BLUE_SIZE, 8, EGL_ALPHA_SIZE, 8,
        EGL_NONE
    };
    EGLConfig cfg = NULL;
    EGLint n = 0;
    if (!eglChooseConfig(w->egl_dpy, cfg_attrs, &cfg, 1, &n) || n < 1)
        return 1;
    if (!w->egl_surf) {
        w->egl_surf = eglCreateWindowSurface(w->egl_dpy, cfg,
                                             (EGLNativeWindowType)w->nw, NULL);
        if (w->egl_surf == EGL_NO_SURFACE) return 1;
        w->surf_nw = w->nw;
        EGLint qw = 0, qh = 0;
        if (eglQuerySurface(w->egl_dpy, w->egl_surf, EGL_WIDTH, &qw)
            && eglQuerySurface(w->egl_dpy, w->egl_surf, EGL_HEIGHT, &qh)
            && qw > 0 && qh > 0) {
            w->surf_w = qw;
            w->surf_h = qh;
        } else {
            w->surf_w = w->w;
            w->surf_h = w->h;
        }
    }
    if (!w->egl_ctx) {
        const EGLint ctx_attrs[] = { EGL_CONTEXT_CLIENT_VERSION, 2, EGL_NONE };
        w->egl_ctx = eglCreateContext(w->egl_dpy, cfg, EGL_NO_CONTEXT, ctx_attrs);
        if (w->egl_ctx == EGL_NO_CONTEXT) return 1;
    }
    if (!eglMakeCurrent(w->egl_dpy, w->egl_surf, w->egl_surf, w->egl_ctx))
        return 1;
    return 0;
}

/* EGL 纹理全屏四边形着色器程序单例初始化 */
static int ohos_gl_program(zan_ohos_win_t *w) {
    if (w->gl_prog) { return 0; }

    GLuint vs = ohos_compile(GL_VERTEX_SHADER, k_ohos_vs);
    GLuint fs = ohos_compile(GL_FRAGMENT_SHADER, k_ohos_fs);
    if (!vs || !fs) return 1;
    w->gl_prog = glCreateProgram();
    glAttachShader(w->gl_prog, vs);
    glAttachShader(w->gl_prog, fs);
    glLinkProgram(w->gl_prog);
    glDeleteShader(vs); glDeleteShader(fs);
    GLint linked = 0;
    glGetProgramiv(w->gl_prog, GL_LINK_STATUS, &linked);
    if (!linked) return 1;

    static const GLfloat quad[] = { -1,-1, 1,-1, -1,1, 1,1 };
    glGenBuffers(1, &w->gl_vbo);
    glBindBuffer(GL_ARRAY_BUFFER, w->gl_vbo);
    glBufferData(GL_ARRAY_BUFFER, sizeof(quad), quad, GL_STATIC_DRAW);
    GLint loc = glGetAttribLocation(w->gl_prog, "a_pos");
    glEnableVertexAttribArray((GLuint)loc);
    glVertexAttribPointer((GLuint)loc, 2, GL_FLOAT, GL_FALSE, 0, NULL);
    glGenTextures(1, &w->gl_tex);
    glUseProgram(w->gl_prog);
    glUniform1i(glGetUniformLocation(w->gl_prog, "u_tex"), 0);
    return 0;
}

static int ohos_gl_init(zan_ohos_win_t *w) {
    if (ohos_gl_surface(w) != 0) { return 1; }
    return ohos_gl_program(w);
}

#define ZAN_OHOS_DIRTY_MAX 512
static i32 g_dirty[ZAN_OHOS_DIRTY_MAX * 4];
static int g_dirty_count;
static int g_dirty_overflow;

EXPORT i32 zan_gui_present_dirty_add(i32 x, i32 y, i32 w, i32 h) {
    if (w <= 0 || h <= 0) return 0;
    if (g_dirty_count >= ZAN_OHOS_DIRTY_MAX) { g_dirty_overflow = 1; return 0; }
    g_dirty[g_dirty_count * 4 + 0] = x;
    g_dirty[g_dirty_count * 4 + 1] = y;
    g_dirty[g_dirty_count * 4 + 2] = w;
    g_dirty[g_dirty_count * 4 + 3] = h;
    g_dirty_count++;
    return 0;
}

static int g_dirty_full;

static void ohos_dirty_reset(void) {
    g_dirty_count = 0;
    g_dirty_overflow = 0;
    g_dirty_full = 0;
}

EXPORT void zan_gui_present_full(void) {
    g_dirty_full = 1;
}

static void ohos_texture(zan_ohos_win_t *w, const zan_surface_t *s) {
    glActiveTexture(GL_TEXTURE0);
    glBindTexture(GL_TEXTURE_2D, w->gl_tex);
    if (w->tex_w != s->width || w->tex_h != s->height) {
        /* 窗口创建与尺寸调整：全屏刷新并包含当前帧脏矩形 */
        glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA, s->width, s->height, 0,
                     GL_RGBA, GL_UNSIGNED_BYTE, NULL);
        w->tex_w = s->width;
        w->tex_h = s->height;
        glPixelStorei(GL_UNPACK_ROW_LENGTH, s->stride);
        glTexSubImage2D(GL_TEXTURE_2D, 0, 0, 0, s->width, s->height,
                        GL_RGBA, GL_UNSIGNED_BYTE, s->pixels);
        glPixelStorei(GL_UNPACK_ROW_LENGTH, 0);
    } else if (g_dirty_count > 0 && !g_dirty_overflow && !g_dirty_full) {
        glPixelStorei(GL_UNPACK_ROW_LENGTH, s->stride);
        for (int i = 0; i < g_dirty_count; i++) {
            i32 x = g_dirty[i * 4 + 0], y = g_dirty[i * 4 + 1];
            i32 cw = g_dirty[i * 4 + 2], ch = g_dirty[i * 4 + 3];
            if (x < 0) { cw += x; x = 0; }
            if (y < 0) { ch += y; y = 0; }
            if (x + cw > s->width) { cw = s->width - x; }
            if (y + ch > s->height) { ch = s->height - y; }
            if (cw <= 0 || ch <= 0) continue;
            glTexSubImage2D(GL_TEXTURE_2D, 0, x, y, cw, ch,
                            GL_RGBA, GL_UNSIGNED_BYTE,
                            (const uint8_t *)s->pixels
                                + ((size_t)y * (size_t)s->stride + (size_t)x) * 4);
        }
        glPixelStorei(GL_UNPACK_ROW_LENGTH, 0);
    } else {
        glPixelStorei(GL_UNPACK_ROW_LENGTH, s->stride);
        glTexSubImage2D(GL_TEXTURE_2D, 0, 0, 0, s->width, s->height,
                        GL_RGBA, GL_UNSIGNED_BYTE, s->pixels);
        glPixelStorei(GL_UNPACK_ROW_LENGTH, 0);
    }
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
}

EXPORT i32 zan_gui_present(iptr hwnd_val, i32 surface_id) {
    (void)hwnd_val;
    if (surface_id < 0 || surface_id >= g_surface_count ||
        !g_surfaces[surface_id]) return 1;
    if (!g_owin.attached || !g_owin.nw) return 1;
    zan_surface_t *s = g_surfaces[surface_id];
    g_last_surface = surface_id;

    if (zan_gui_present_window(surface_id, (void *)g_owin.nw)) {
        ohos_dirty_reset();
        return 0;
    }
    if (s->be) {
        if (s->be->flush) s->be->flush(s);
        if (s->be->read_pixels) s->be->read_pixels(s);
    }

    /* 真机加速路径：通过 NDK 直接写入 BufferQueue 像素缓冲区 */
    if (g_nw_request && g_nw_flush && g_nw_getbh) {
        OHNativeWindowBuffer *buf = NULL;
        int fence = -1;
        if (g_nw_request((OHNativeWindow *)g_owin.nw, &buf, &fence) != 0)
            goto egl_path;
        BufferHandle *bh = g_nw_getbh(buf);
        if (bh && bh->virAddr) {
            int bw = (int)bh->width;
            int bstride = (int)bh->stride;
            int copy_w = s->width < bw ? s->width : bw;
            int copy_h = s->height < (int)bh->height ? s->height : (int)bh->height;
            uint8_t *dst = (uint8_t *)bh->virAddr;
            const uint8_t *src = (const uint8_t *)s->pixels;
            size_t row = (size_t)copy_w * 4;
            for (int y = 0; y < copy_h; y++)
                memcpy(dst + (size_t)y * (size_t)bstride * 4,
                       src + (size_t)y * (size_t)s->stride * 4, row);
            Region region;
            region.rects = NULL;
            region.rectNumber = 0;
            g_nw_flush((OHNativeWindow *)g_owin.nw, buf, -1, &region);
            ohos_dirty_reset();
            return 0;
        }
    }
egl_path:
    if (g_owin.egl_surf && (g_owin.surf_nw != g_owin.nw
                            || g_owin.surf_w != g_owin.w
                            || g_owin.surf_h != g_owin.h)) {
        eglMakeCurrent(g_owin.egl_dpy, EGL_NO_SURFACE, EGL_NO_SURFACE,
                       EGL_NO_CONTEXT);
        eglDestroySurface(g_owin.egl_dpy, g_owin.egl_surf);
        g_owin.egl_surf = EGL_NO_SURFACE;
        g_owin.surf_nw = NULL;
        g_owin.surf_w = g_owin.surf_h = 0;
    }
    if ((!g_owin.gl_prog || !g_owin.egl_surf) && ohos_gl_init(&g_owin) != 0) {
        ohos_dirty_reset();
        return 1;
    }
    ohos_texture(&g_owin, s);
    ohos_dirty_reset();
    glDrawArrays(GL_TRIANGLE_STRIP, 0, 4);
    eglSwapBuffers(g_owin.egl_dpy, g_owin.egl_surf);
    return 0;
}

EXPORT void zan_gui_ohos_shutdown(void) {
    zan_gui_ohos_ime_shutdown();
    zan_ohos_win_t *w = &g_owin;
    if (w->egl_dpy != EGL_NO_DISPLAY && w->egl_dpy) {
        eglMakeCurrent(w->egl_dpy, EGL_NO_SURFACE, EGL_NO_SURFACE,
                       EGL_NO_CONTEXT);
        if (w->egl_surf != EGL_NO_SURFACE)
            eglDestroySurface(w->egl_dpy, w->egl_surf);
        if (w->egl_ctx != EGL_NO_CONTEXT)
            eglDestroyContext(w->egl_dpy, w->egl_ctx);
        eglTerminate(w->egl_dpy);
    }
    w->egl_surf = EGL_NO_SURFACE;
    w->egl_ctx = EGL_NO_CONTEXT;
    w->egl_dpy = EGL_NO_DISPLAY;
    w->surf_nw = NULL;
    w->surf_w = w->surf_h = 0;
    w->gl_prog = 0;
    w->tex_w = w->tex_h = 0;
}


EXPORT i32 zan_gui_show_window(iptr hwnd_val)            { (void)hwnd_val; return 1; }
EXPORT i32 zan_gui_minimize(iptr hwnd_val)               { (void)hwnd_val; return 1; }
EXPORT i32 zan_gui_toggle_maximize(iptr hwnd_val)        { (void)hwnd_val; return 1; }
EXPORT i32 zan_gui_close_window(iptr hwnd_val) {
    (void)hwnd_val;
    pthread_mutex_lock(&g_oq_lock);
    g_owin.closed = 1;
    oq_push_locked(8, 0, 0, 0, 0, 0);
    pthread_mutex_unlock(&g_oq_lock);
    return 0;
}
EXPORT i32 zan_gui_is_maximized(iptr hwnd_val)     { (void)hwnd_val; return 0; }
EXPORT i32 zan_gui_window_visible(iptr hwnd_val)   { (void)hwnd_val; return g_owin.attached; }
EXPORT i32 zan_gui_window_focused(iptr hwnd_val)   { (void)hwnd_val; return 1; }
EXPORT i32 zan_gui_titlebar_height(void)           { return 0; }
EXPORT i32 zan_gui_caption_button_width(void)      { return 0; }
EXPORT i32 zan_gui_set_caption_buttons(iptr h, i32 n) { (void)h; (void)n; return 0; }
EXPORT i32 zan_gui_safe_area_top(void)             { return g_safe_area_top; }
EXPORT i32 zan_gui_safe_area_bottom(void)          { return g_safe_area_bottom; }
EXPORT i32 zan_gui_safe_area_left(void)            { return g_safe_area_left; }
EXPORT i32 zan_gui_safe_area_right(void)           { return g_safe_area_right; }
EXPORT i32 zan_gui_keyboard_height(void)           { return g_keyboard_height; }
EXPORT i32 zan_gui_haptic_feedback(i32 type) {
    (void)type;
    return 0;
}

static float g_sensor_accel[3] = { 0.0f, 9.8f, 0.0f }; // 默认静止重力向下
static float g_sensor_gyro[3]  = { 0.0f, 0.0f, 0.0f };
static float g_sensor_compass  = 0.0f; // 0~360 deg

EXPORT i32 zan_gui_sensor_get(i32 sensor_type, float *out_x, float *out_y, float *out_z) {
    if (!out_x || !out_y || !out_z) return -1;
    if (sensor_type == 1) { // 1: Accelerometer (三轴加速度，含重力，m/s^2)
        *out_x = g_sensor_accel[0];
        *out_y = g_sensor_accel[1];
        *out_z = g_sensor_accel[2];
        return 0;
    } else if (sensor_type == 2) { // 2: Gyroscope (三轴角速度，rad/s)
        *out_x = g_sensor_gyro[0];
        *out_y = g_sensor_gyro[1];
        *out_z = g_sensor_gyro[2];
        return 0;
    } else if (sensor_type == 3) { // 3: Compass (地磁偏角，deg)
        *out_x = g_sensor_compass;
        *out_y = 0.0f;
        *out_z = 0.0f;
        return 0;
    }
    return -1;
}

EXPORT i32 zan_gui_sensor_set(i32 sensor_type, float x, float y, float z) {
    if (sensor_type == 1) {
        g_sensor_accel[0] = x; g_sensor_accel[1] = y; g_sensor_accel[2] = z;
        return 0;
    } else if (sensor_type == 2) {
        g_sensor_gyro[0] = x; g_sensor_gyro[1] = y; g_sensor_gyro[2] = z;
        return 0;
    } else if (sensor_type == 3) {
        g_sensor_compass = x;
        return 0;
    }
    return -1;
}

EXPORT i32 zan_gui_notification_send(const char *title, const char *body, const char *action, i32 badge, const char *sound) {
    (void)title; (void)body; (void)action; (void)badge; (void)sound;
    // 鸿蒙 NDK OH_Notification_PublishNotification 调度出口
    return 0;
}

static int g_network_type = 1; // 默认 1: Wifi
static int g_dark_mode = 0;    // 默认 0: 浅色模式
static int g_permissions[8] = { 0, 0, 0, 0, 0, 0, 0, 0 }; // 默认 0: Granted

EXPORT i32 zan_gui_network_type(void) { return g_network_type; }
EXPORT void zan_gui_set_network_type(i32 type) { if (type >= 0 && type <= 3) g_network_type = (int)type; }

EXPORT i32 zan_gui_is_dark_mode(void) { return g_dark_mode; }
EXPORT void zan_gui_set_dark_mode(i32 dark) { g_dark_mode = dark ? 1 : 0; }

EXPORT i32 zan_gui_share_text(const char *text, const char *title) {
    (void)text; (void)title;
    return 0;
}

EXPORT i32 zan_gui_pick_file(const char *filter, char *out_path, i32 max_len) {
    (void)filter;
    if (!out_path || max_len <= 0) return -1;
    out_path[0] = '\0';
    return 0;
}

EXPORT i32 zan_gui_permission_check(i32 perm_type) {
    if (perm_type >= 0 && perm_type < 8) return g_permissions[perm_type];
    return 1; // Denied
}

EXPORT i32 zan_gui_permission_request(i32 perm_type) {
    if (perm_type >= 0 && perm_type < 8) return g_permissions[perm_type];
    return 1; // Denied
}

EXPORT void zan_gui_set_permission(i32 perm_type, i32 status) {
    if (perm_type >= 0 && perm_type < 8) g_permissions[perm_type] = status;
}

/* --- 屏幕防休眠与亮度控制 --- */
static int g_screen_keep_awake = 0;
static float g_screen_brightness = -1.0f;

EXPORT void zan_gui_screen_keep_awake(i32 enable) {
    g_screen_keep_awake = enable ? 1 : 0;
}

EXPORT i32 zan_gui_screen_is_keep_awake(void) {
    return g_screen_keep_awake;
}

EXPORT void zan_gui_screen_set_brightness(float brightness) {
    g_screen_brightness = brightness;
}

EXPORT float zan_gui_screen_get_brightness(void) {
    return g_screen_brightness;
}

/* --- GPS 地理定位 --- */
static double g_location_lat = 0.0;
static double g_location_lon = 0.0;
static double g_location_alt = 0.0;
static float  g_location_acc = 0.0f;
static float  g_location_speed = 0.0f;

EXPORT i32 zan_gui_location_get(double *out_coords, float *out_metrics) {
    if (out_coords) {
        out_coords[0] = g_location_lat;
        out_coords[1] = g_location_lon;
        out_coords[2] = g_location_alt;
    }
    if (out_metrics) {
        out_metrics[0] = g_location_acc;
        out_metrics[1] = g_location_speed;
    }
    return 0;
}

EXPORT void zan_gui_location_set(double lat, double lon, double alt, float acc, float speed) {
    g_location_lat = lat;
    g_location_lon = lon;
    g_location_alt = alt;
    g_location_acc = acc;
    g_location_speed = speed;
}

/* --- 设备与平台信息 --- */
static char g_dev_model[64] = "HUAWEI Mate XT";
static char g_dev_manufacturer[64] = "HUAWEI";
static char g_dev_platform[32] = "HarmonyOS";
static char g_dev_os_version[32] = "Next.0.0.36";
static int  g_dev_is_foldable = 1;

EXPORT const char *zan_gui_device_info_get(i32 info_key) {
    if (info_key == 1) return g_dev_model;
    if (info_key == 2) return g_dev_manufacturer;
    if (info_key == 3) return g_dev_platform;
    if (info_key == 4) return g_dev_os_version;
    return "";
}

EXPORT i32 zan_gui_device_is_foldable(void) {
    return g_dev_is_foldable;
}

EXPORT void zan_gui_device_info_set(i32 info_key, const char *val) {
    if (!val) return;
    if (info_key == 1) { strncpy(g_dev_model, val, sizeof(g_dev_model)-1); g_dev_model[sizeof(g_dev_model)-1] = '\0'; }
    else if (info_key == 2) { strncpy(g_dev_manufacturer, val, sizeof(g_dev_manufacturer)-1); g_dev_manufacturer[sizeof(g_dev_manufacturer)-1] = '\0'; }
    else if (info_key == 3) { strncpy(g_dev_platform, val, sizeof(g_dev_platform)-1); g_dev_platform[sizeof(g_dev_platform)-1] = '\0'; }
    else if (info_key == 4) { strncpy(g_dev_os_version, val, sizeof(g_dev_os_version)-1); g_dev_os_version[sizeof(g_dev_os_version)-1] = '\0'; }
    else if (info_key == 5) { g_dev_is_foldable = (atoi(val) != 0) ? 1 : 0; }
}

/* --- 生物识别与安全认证 --- */
static int g_bio_can_auth = 1;
static int g_bio_type = 2; /* 2: Face (鸿蒙 3D 人脸) */
static int g_bio_auth_result = 1; /* 1: Success */

EXPORT i32 zan_gui_biometrics_can_authenticate(void) {
    return g_bio_can_auth;
}

EXPORT i32 zan_gui_biometrics_type(void) {
    return g_bio_type;
}

EXPORT i32 zan_gui_biometrics_authenticate(const char *title, const char *subtitle) {
    (void)title; (void)subtitle;
    return g_bio_auth_result;
}

EXPORT void zan_gui_biometrics_set_mock(i32 can_auth, i32 bio_type, i32 auth_result) {
    g_bio_can_auth = can_auth ? 1 : 0;
    g_bio_type = bio_type;
    g_bio_auth_result = auth_result ? 1 : 0;
}

/* --- 系统状态栏与导航栏控制 --- */
static int g_status_bar_visible = 1;
static int g_status_bar_style = 0; /* 0: Default, 1: LightIcons (白字深底), 2: DarkIcons (黑字浅底) */
static uint32_t g_status_bar_color = 0x00000000;
static int g_nav_bar_visible = 1;

EXPORT void zan_gui_system_bar_set_status(i32 visible, i32 style, u32 color) {
    g_status_bar_visible = visible ? 1 : 0;
    if (style >= 0 && style <= 2) g_status_bar_style = style;
    g_status_bar_color = color;
}

EXPORT i32 zan_gui_system_bar_get_status_visible(void) {
    return g_status_bar_visible;
}

EXPORT i32 zan_gui_system_bar_get_status_style(void) {
    return g_status_bar_style;
}

EXPORT i32 zan_gui_system_bar_get_status_color(void) {
    return (i32)g_status_bar_color;
}

EXPORT void zan_gui_system_bar_set_nav_visible(i32 visible) {
    g_nav_bar_visible = visible ? 1 : 0;
}

EXPORT i32 zan_gui_system_bar_get_nav_visible(void) {
    return g_nav_bar_visible;
}

/* --- 深度链接与外部唤醒 --- */
static char g_pending_open_url[512] = "";

EXPORT const char *zan_gui_take_open_url(void) {
    static char s_take_buf[512];
    if (g_pending_open_url[0] == '\0') return "";
    strncpy(s_take_buf, g_pending_open_url, sizeof(s_take_buf)-1);
    s_take_buf[sizeof(s_take_buf)-1] = '\0';
    g_pending_open_url[0] = '\0';
    return s_take_buf;
}

EXPORT void zan_gui_inject_open_url(const char *url) {
    if (!url) {
        g_pending_open_url[0] = '\0';
        return;
    }
    strncpy(g_pending_open_url, url, sizeof(g_pending_open_url)-1);
    g_pending_open_url[sizeof(g_pending_open_url)-1] = '\0';
}
EXPORT i32 zan_gui_set_window_pos(iptr h, i32 x, i32 y) { (void)h; (void)x; (void)y; return 0; }
EXPORT i32 zan_gui_center_window(iptr hwnd_val)    { (void)hwnd_val; return 1; }
EXPORT i32 zan_gui_set_topmost(iptr h, i32 on)     { (void)h; (void)on; return 0; }
EXPORT i32 zan_gui_set_title(iptr h, const char *t) { (void)h; (void)t; return 0; }
EXPORT i32 zan_gui_set_cursor(i32 cursor_type)     { (void)cursor_type; return 0; }
EXPORT void zan_gui_set_cursor_visible(i32 visible) { (void)visible; }
EXPORT i32 zan_gui_is_cursor_visible(void)         { return 1; }
EXPORT void zan_gui_set_pointer_lock(iptr h, i32 locked) { (void)h; (void)locked; }
EXPORT i32 zan_gui_is_pointer_lock(iptr h)         { (void)h; return 0; }
EXPORT void zan_gui_consume_mouse_delta(iptr h)    { (void)h; }
EXPORT double zan_gui_mouse_delta_x(void)          { return 0.0; }
EXPORT double zan_gui_mouse_delta_y(void)          { return 0.0; }


static uint64_t g_oq_wake_seq = 0;
static uint64_t g_oq_seen_wake_seq = 0;
static int g_ohos_vsync_resolved = 0;
static int g_ohos_vsync_failed = 0;
static void *g_ohos_vsync_handle = NULL;
static int g_ohos_vsync_pending = 0;
static int g_ohos_vsync_ready = 0;

typedef void *(*FnOHNativeVSyncCreate)(const char *, unsigned int);
typedef void (*FnOHNativeVSyncFrameCb)(long long, void *);
typedef int (*FnOHNativeVSyncRequestFrame)(void *, FnOHNativeVSyncFrameCb, void *);
static FnOHNativeVSyncRequestFrame g_ohos_vsync_request = NULL;

static void zan_ohos_vsync_cb(long long timestamp, void *data) {
    (void)timestamp;
    (void)data;
    pthread_mutex_lock(&g_oq_lock);
    g_ohos_vsync_pending = 0;
    if (g_owin.attached && !g_owin.closed) {
        g_ohos_vsync_ready = 1;
        g_oq_wake_seq++;
        pthread_cond_broadcast(&g_oq_cond);
    }
    pthread_mutex_unlock(&g_oq_lock);
}

static int zan_ohos_vsync_ensure_locked(void) {
    if (g_ohos_vsync_failed) return 0;
    if (!g_ohos_vsync_resolved) {
        g_ohos_vsync_resolved = 1;
        void *lib = dlopen("libnative_vsync.so", RTLD_NOW | RTLD_LOCAL);
        FnOHNativeVSyncCreate fn_create = lib
            ? (FnOHNativeVSyncCreate)dlsym(lib, "OH_NativeVSync_Create") : NULL;
        g_ohos_vsync_request = lib
            ? (FnOHNativeVSyncRequestFrame)dlsym(lib, "OH_NativeVSync_RequestFrame") : NULL;
        if (!fn_create || !g_ohos_vsync_request) {
            g_ohos_vsync_failed = 1;
            return 0;
        }
        g_ohos_vsync_handle = fn_create("zan_gui", 7);
        if (!g_ohos_vsync_handle) {
            g_ohos_vsync_failed = 1;
            return 0;
        }
    }
    return g_ohos_vsync_handle != NULL && g_ohos_vsync_request != NULL;
}

EXPORT i32 zan_gui_request_display_frame(iptr hwnd_val) {
    (void)hwnd_val;
    pthread_mutex_lock(&g_oq_lock);
    if (!g_owin.attached || g_owin.closed || !zan_ohos_vsync_ensure_locked()) {
        pthread_mutex_unlock(&g_oq_lock);
        return 0;
    }
    if (g_ohos_vsync_pending || g_ohos_vsync_ready) {
        pthread_mutex_unlock(&g_oq_lock);
        return 1;
    }
    void *handle = g_ohos_vsync_handle;
    FnOHNativeVSyncRequestFrame req = g_ohos_vsync_request;
    g_ohos_vsync_pending = 1;
    pthread_mutex_unlock(&g_oq_lock);
    if (req(handle, zan_ohos_vsync_cb, NULL) != 0) {
        pthread_mutex_lock(&g_oq_lock);
        g_ohos_vsync_pending = 0;
        pthread_mutex_unlock(&g_oq_lock);
        return 0;
    }
    return 1;
}

EXPORT i32 zan_gui_take_display_frame(iptr hwnd_val) {
    (void)hwnd_val;
    pthread_mutex_lock(&g_oq_lock);
    int ready = g_ohos_vsync_ready;
    if (ready) g_ohos_vsync_ready = 0;
    pthread_mutex_unlock(&g_oq_lock);
    return ready ? 1 : 0;
}

EXPORT i32 zan_gui_wait_event(void) {
    memset(g_pending_event, 0, sizeof(g_pending_event));
    for (;;) {
        if (oq_pop()) return 0;
        pthread_mutex_lock(&g_oq_lock);
        if (g_owin.closed && g_oq_head == g_oq_tail) {
            pthread_mutex_unlock(&g_oq_lock);
            return -1;
        }
        if (g_oq_wake_seq != g_oq_seen_wake_seq || g_ohos_vsync_ready) {
            g_oq_seen_wake_seq = g_oq_wake_seq;
            pthread_mutex_unlock(&g_oq_lock);
            return 0;
        }
        if (g_oq_head == g_oq_tail && !ohos_ime_pending_locked()) {
            pthread_cond_wait(&g_oq_cond, &g_oq_lock);
        }
        pthread_mutex_unlock(&g_oq_lock);
    }
}

EXPORT i32 zan_gui_wait_event_timeout(i32 ms) {
    memset(g_pending_event, 0, sizeof(g_pending_event));
    if (oq_pop()) return 0;
    if (ms <= 0) {
        pthread_mutex_lock(&g_oq_lock);
        int woke = (g_oq_wake_seq != g_oq_seen_wake_seq) || g_ohos_vsync_ready;
        if (woke) g_oq_seen_wake_seq = g_oq_wake_seq;
        pthread_mutex_unlock(&g_oq_lock);
        return woke ? 0 : 1;
    }
    struct timespec until;
    clock_gettime(CLOCK_REALTIME, &until);
    until.tv_sec += ms / 1000;
    until.tv_nsec += (long)(ms % 1000) * 1000000L;
    if (until.tv_nsec >= 1000000000L) {
        until.tv_sec += 1;
        until.tv_nsec -= 1000000000L;
    }
    for (;;) {
        if (oq_pop()) return 0;
        pthread_mutex_lock(&g_oq_lock);
        if (g_owin.closed && g_oq_head == g_oq_tail) {
            pthread_mutex_unlock(&g_oq_lock);
            return -1;
        }
        if (g_oq_wake_seq != g_oq_seen_wake_seq || g_ohos_vsync_ready) {
            g_oq_seen_wake_seq = g_oq_wake_seq;
            pthread_mutex_unlock(&g_oq_lock);
            return 0;
        }
        if (g_oq_head == g_oq_tail && !ohos_ime_pending_locked()) {
            int rc = pthread_cond_timedwait(&g_oq_cond, &g_oq_lock, &until);
            if (rc == ETIMEDOUT) {
                pthread_mutex_unlock(&g_oq_lock);
                return oq_pop() ? 0 : 1;
            }
        }
        pthread_mutex_unlock(&g_oq_lock);
    }
}

EXPORT i32 zan_gui_wake(void) {
    pthread_mutex_lock(&g_oq_lock);
    g_oq_wake_seq++;
    pthread_cond_broadcast(&g_oq_cond);
    pthread_mutex_unlock(&g_oq_lock);
    return 0;
}

EXPORT i32 zan_gui_window_width(void)  { return g_window_width; }
EXPORT i32 zan_gui_window_height(void) { return g_window_height; }
EXPORT i32 zan_gui_client_width(iptr hwnd_val)  { (void)hwnd_val; return g_window_width; }
EXPORT i32 zan_gui_client_height(iptr hwnd_val) { (void)hwnd_val; return g_window_height; }


EXPORT i32 zan_gui_get_dpi_scale(void) { return (i32)(g_dpi * 100 / 96); }

EXPORT void zan_gui_ohos_set_dpi(i32 dpi) {
    if (dpi >= 48 && dpi <= 960) g_dpi = (int)((long)dpi * 96 / 160);
}

EXPORT i64 zan_gui_get_tick_ms(void) { return ohs_tick_ms(); }
EXPORT void zan_gui_sleep_ms(i32 ms) {
    if (ms > 0) {
        struct timespec ts = { ms / 1000, (long)(ms % 1000) * 1000 * 1000 };
        nanosleep(&ts, NULL);
    }
}

static char g_files_dir[256] = "/data/local/tmp";
EXPORT const char *zan_gui_android_files_dir(void) { return g_files_dir; }
EXPORT void zan_gui_ohos_set_files_dir(const char *path) {
    if (!path) return;
    snprintf(g_files_dir, sizeof(g_files_dir), "%s", path);
}

typedef int (*FnHiLogPrint)(int type, int level, unsigned int domain, const char *tag, const char *fmt, ...);
static FnHiLogPrint g_hilog_print = NULL;
static int g_hilog_inited = 0;

static void ohos_log_init(void) {
    if (g_hilog_inited) return;
    g_hilog_inited = 1;
    g_hilog_print = (FnHiLogPrint)dlsym(RTLD_DEFAULT, "OH_LOG_Print");
}

EXPORT void zan_gui_ohos_log(i32 level, const char *tag, const char *fmt, ...) {
    ohos_log_init();
    va_list ap;
    va_start(ap, fmt);
    if (g_hilog_print) {
        char buf[1024];
        vsnprintf(buf, sizeof(buf), fmt, ap);
        g_hilog_print(3 /* LOG_APP */, (int)level, 0xD002500, tag ? tag : "ZanApp", "%{public}s", buf);
    } else {
        vfprintf(stderr, fmt, ap);
        fputc('\n', stderr);
    }
    va_end(ap);
}
EXPORT int  zan_gui_drop_pending(void)             { return 0; }
EXPORT const char *zan_gui_drop_take(void)         { return ""; }
EXPORT i32 zan_gui_enable_glass(iptr hwnd_val, i32 tint_argb) {
    (void)hwnd_val; (void)tint_argb; return 1;
}
EXPORT i32 zan_gui_disable_glass(iptr hwnd_val)    { (void)hwnd_val; return 0; }
EXPORT i32 zan_gui_set_opacity(iptr h, i32 percent) { (void)h; (void)percent; return 0; }

EXPORT i32 zan_gui_write_file(const char *path, const char *utf8) {
    if (!path || !utf8) return 1;
    FILE *f = fopen(path, "wb");
    if (!f) return 1;
    size_t n = strlen(utf8);
    size_t w = fwrite(utf8, 1, n, f);
    fclose(f);
    return w == n ? 0 : 1;
}

#endif /* ZAN_GUI_OHOS */
