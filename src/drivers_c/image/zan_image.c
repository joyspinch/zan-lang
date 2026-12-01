/* 独立图像解码与 ARGB32 内存缓存（无窗口/渲染器状态依赖） */

#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <stdio.h>
#include <math.h>

#ifdef _WIN32
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#endif

#include "../../common_c/host_oom.h"

#if defined(ZAN_IMAGE_STATIC)
#define ZAN_IMAGE_EXPORT
#elif defined(_WIN32)
#define ZAN_IMAGE_EXPORT __declspec(dllexport)
#else
#define ZAN_IMAGE_EXPORT __attribute__((visibility("default")))
#endif
#include "zan_image.h"

/* 避免 MinGW 静态链接 TLS 故障，使用标准内存布局 */
#define STBI_NO_THREAD_LOCALS
/* 统一解码为 RGBA8/ARGB32 格式，剥离 HDR/浮点路径以降低体积 */
#define STBI_NO_LINEAR
#define STBI_NO_HDR
#define STB_IMAGE_IMPLEMENTATION
#include "../../third_party_c/stb_image.h"

/* 集成内嵌 libwebp 解码子集与 NanoSVG 栅格化器 */
#define HAVE_CONFIG_H
#include "../../third_party_c/libwebp/src/dec/alpha_dec.c"
#include "../../third_party_c/libwebp/src/dec/buffer_dec.c"
#include "../../third_party_c/libwebp/src/dec/frame_dec.c"
#include "../../third_party_c/libwebp/src/dec/idec_dec.c"
#include "../../third_party_c/libwebp/src/dec/io_dec.c"
#include "../../third_party_c/libwebp/src/dec/quant_dec.c"
#include "../../third_party_c/libwebp/src/dec/tree_dec.c"
#include "../../third_party_c/libwebp/src/dec/vp8_dec.c"
#include "../../third_party_c/libwebp/src/dec/vp8l_dec.c"
#include "../../third_party_c/libwebp/src/dec/webp_dec.c"
#include "../../third_party_c/libwebp/src/dsp/alpha_processing.c"
#include "../../third_party_c/libwebp/src/dsp/alpha_processing_sse2.c"
#include "../../third_party_c/libwebp/src/dsp/cpu.c"
#include "../../third_party_c/libwebp/src/dsp/dec.c"
#include "../../third_party_c/libwebp/src/dsp/dec_sse2.c"
#include "../../third_party_c/libwebp/src/dsp/dec_clip_tables.c"
#include "../../third_party_c/libwebp/src/dsp/filters.c"
#include "../../third_party_c/libwebp/src/dsp/filters_sse2.c"
#include "../../third_party_c/libwebp/src/dsp/lossless.c"
#include "../../third_party_c/libwebp/src/dsp/lossless_sse2.c"
#include "../../third_party_c/libwebp/src/dsp/rescaler.c"
#include "../../third_party_c/libwebp/src/dsp/rescaler_sse2.c"
#include "../../third_party_c/libwebp/src/dsp/upsampling.c"
#include "../../third_party_c/libwebp/src/dsp/upsampling_sse2.c"
#include "../../third_party_c/libwebp/src/dsp/yuv.c"
#include "../../third_party_c/libwebp/src/dsp/yuv_sse2.c"
#include "../../third_party_c/libwebp/src/utils/bit_reader_utils.c"
#include "../../third_party_c/libwebp/src/utils/color_cache_utils.c"
#include "../../third_party_c/libwebp/src/utils/filters_utils.c"
#include "../../third_party_c/libwebp/src/utils/huffman_utils.c"
#include "../../third_party_c/libwebp/src/utils/palette.c"
#include "../../third_party_c/libwebp/src/utils/quant_levels_dec_utils.c"
#include "../../third_party_c/libwebp/src/utils/random_utils.c"
#include "../../third_party_c/libwebp/src/utils/rescaler_utils.c"
#include "../../third_party_c/libwebp/src/utils/thread_utils.c"
#include "../../third_party_c/libwebp/src/utils/utils.c"
#include "../gui/gui_image_svg.c"

#define ZAN_IMG_CACHE_CAP 1024
/* 移动平台内存预算控制：按需缓存与淘汰 */
#if defined(__ANDROID__)
#define ZAN_IMG_CACHE_BYTES (12u * 1024u * 1024u)
#else
#define ZAN_IMG_CACHE_BYTES 0
#endif

#ifdef _WIN32
static CRITICAL_SECTION g_img_cs;
static INIT_ONCE g_img_once = INIT_ONCE_STATIC_INIT;
static BOOL CALLBACK zan_img_cs_init(PINIT_ONCE once, PVOID param, PVOID *ctx) {
    (void)once; (void)param; (void)ctx;
    InitializeCriticalSection(&g_img_cs);
    return TRUE;
}
static void img_lock(void) {
    InitOnceExecuteOnce(&g_img_once, zan_img_cs_init, NULL, NULL);
    EnterCriticalSection(&g_img_cs);
}
static void img_unlock(void) { LeaveCriticalSection(&g_img_cs); }
#else
#include <pthread.h>
static pthread_mutex_t g_img_mx = PTHREAD_MUTEX_INITIALIZER;
static void img_lock(void) { pthread_mutex_lock(&g_img_mx); }
static void img_unlock(void) { pthread_mutex_unlock(&g_img_mx); }
#endif

static size_t g_img_bytes = 0;
typedef struct {
    char path[512];
    zan_bitmap bitmap;
    uint64_t hash;
    uint64_t tick;
    int in_use;
} zan_img_t;

#define ZAN_IMG_HASH_CAP  2048u
#define ZAN_IMG_HASH_MASK (ZAN_IMG_HASH_CAP - 1u)
static zan_img_t g_imgs[ZAN_IMG_CACHE_CAP];
static int16_t g_img_hash[ZAN_IMG_HASH_CAP]; /* 0 = empty, slot + 1 */
static int g_img_n = 0;
static uint64_t g_img_tick = 0;
static uint64_t g_img_serial = 0;

static uint64_t zan_img_hash_key(const char *s) {
    uint64_t h = UINT64_C(14695981039346656037);
    size_t n = 0;
    while (*s && n < 511) {
        h ^= (uint8_t)(*s++);
        h *= UINT64_C(1099511628211);
        n++;
    }
    return h ? h : 1;
}

static uint64_t zan_img_next_serial(void) {
    /* 单调递增的序列号生成：防止 GPU 缓存复用已淘汰的旧句柄 */
    if (g_img_serial == (UINT64_MAX >> 1)) abort();
    return (UINT64_C(1) << 63) | ++g_img_serial;
}

static void zan_img_set_pixels(zan_img_t *e, uint32_t *pix, int w, int h) {
    e->bitmap.pixels = pix;
    e->bitmap.width = w;
    e->bitmap.height = h;
    e->bitmap.stride = w;
    e->bitmap.serial = zan_img_next_serial();
    e->tick = ++g_img_tick;
}

static zan_img_t *zan_img_tbl_find(zan_img_t *pool, const int16_t *ht,
                                   uint32_t mask, const char *key,
                                   uint64_t hash) {
    uint32_t h = (uint32_t)hash & mask;
    for (;;) {
        int16_t entry = ht[h];
        if (!entry) return NULL;
        zan_img_t *e = &pool[entry - 1];
        if (e->in_use && e->hash == hash && strncmp(e->path, key, 511) == 0) {
            e->tick = ++g_img_tick;
            return e;
        }
        h = (h + 1u) & mask;
    }
}

static void zan_img_tbl_insert(int16_t *ht, uint32_t mask, uint64_t hash,
                               int slot) {
    uint32_t h = (uint32_t)hash & mask;
    while (ht[h]) h = (h + 1u) & mask;
    ht[h] = (int16_t)(slot + 1);
}

static void zan_img_tbl_remove(const zan_img_t *pool, int16_t *ht,
                               uint32_t mask, uint64_t hash, int slot) {
    uint32_t h = (uint32_t)hash & mask;
    int16_t target = (int16_t)(slot + 1);
    while (ht[h]) {
        if (ht[h] == target) {
            uint32_t hole = h;
            for (;;) {
                h = (h + 1u) & mask;
                int16_t next = ht[h];
                if (!next) { ht[hole] = 0; return; }
                uint32_t ideal = (uint32_t)pool[next - 1].hash & mask;
                if (((hole - ideal) & mask) < ((h - ideal) & mask)) {
                    ht[hole] = next;
                    hole = h;
                }
            }
        }
        h = (h + 1u) & mask;
    }
}

static int zan_img_find_free(const zan_img_t *pool, int cap) {
    for (int i = 0; i < cap; i++)
        if (!pool[i].in_use) return i;
    return -1;
}

static int zan_img_find_oldest(const zan_img_t *pool, int cap) {
    int victim = -1;
    for (int i = 0; i < cap; i++) {
        if (!pool[i].in_use) continue;
        if (victim < 0 || pool[i].tick < pool[victim].tick) victim = i;
    }
    return victim;
}

static void zan_img_drop_slot(zan_img_t *pool, int16_t *ht, uint32_t mask,
                              int slot, int *count, int track_bytes) {
    zan_img_t *e = &pool[slot];
    if (!e->in_use) return;
    zan_img_tbl_remove(pool, ht, mask, e->hash, slot);
    if (track_bytes) {
        g_img_bytes -= (size_t)e->bitmap.width
                     * (size_t)e->bitmap.height * sizeof(uint32_t);
    }
    free((void *)e->bitmap.pixels);
    e->bitmap.pixels = NULL;
    e->bitmap.width = 0;
    e->bitmap.height = 0;
    e->bitmap.stride = 0;
    e->bitmap.serial = 0;
    e->hash = 0;
    e->tick = 0;
    e->in_use = 0;
    e->path[0] = '\0';
    (*count)--;
}

static zan_img_t *zan_img_find(const char *path) {
    return zan_img_tbl_find(g_imgs, g_img_hash, ZAN_IMG_HASH_MASK,
                            path, zan_img_hash_key(path));
}

/* 缓存加载失败路径，避免重复发生磁盘 IO 与解码开销 */
#define ZAN_IMG_BAD_CAP 256
static char g_img_bad[ZAN_IMG_BAD_CAP][512];
static uint64_t g_img_bad_hash[ZAN_IMG_BAD_CAP];
static int g_img_bad_n = 0;
static int g_img_bad_next = 0;

static int zan_img_is_bad(const char *path) {
    uint64_t hash = zan_img_hash_key(path);
    for (int i = 0; i < g_img_bad_n; i++)
        if (g_img_bad_hash[i] == hash && strncmp(g_img_bad[i], path, 511) == 0)
            return 1;
    return 0;
}

static void zan_img_mark_bad(const char *path) {
    uint64_t hash = zan_img_hash_key(path);
    for (int i = 0; i < g_img_bad_n; i++)
        if (g_img_bad_hash[i] == hash && strncmp(g_img_bad[i], path, 511) == 0)
            return;
    int slot = (g_img_bad_n < ZAN_IMG_BAD_CAP) ? g_img_bad_n++ : g_img_bad_next;
    g_img_bad_next = (slot + 1) % ZAN_IMG_BAD_CAP;
    strncpy(g_img_bad[slot], path, 511);
    g_img_bad[slot][511] = '\0';
    g_img_bad_hash[slot] = hash;
}

/* 内存二进制图像缓存键管理：固定槽池避免淘汰时地址漂移 */
#define ZAN_IMG_MEM_CAP       2048
#define ZAN_IMG_MEM_HASH_CAP  4096u
#define ZAN_IMG_MEM_HASH_MASK (ZAN_IMG_MEM_HASH_CAP - 1u)
static zan_img_t g_mem_imgs[ZAN_IMG_MEM_CAP];
static int16_t g_mem_img_hash[ZAN_IMG_MEM_HASH_CAP];
static int g_mem_img_n = 0;

static int zan_img_is_mem_key(const char *key) {
    return key && strncmp(key, "mem:", 4) == 0;
}

static zan_img_t *zan_img_mem_find(const char *key) {
    return zan_img_tbl_find(g_mem_imgs, g_mem_img_hash, ZAN_IMG_MEM_HASH_MASK,
                            key, zan_img_hash_key(key));
}

/* 仅管理本模块内分配的内存缓存生命周期 */
static zan_img_t *zan_img_mem_put(const char *key, uint32_t *pix, int w, int h) {
    uint64_t hash = zan_img_hash_key(key);
    zan_img_t *e = zan_img_tbl_find(g_mem_imgs, g_mem_img_hash,
                                    ZAN_IMG_MEM_HASH_MASK, key, hash);
    if (e) { free(pix); return e; }
    int slot = zan_img_find_free(g_mem_imgs, ZAN_IMG_MEM_CAP);
    if (slot < 0) {
        slot = zan_img_find_oldest(g_mem_imgs, ZAN_IMG_MEM_CAP);
        zan_img_drop_slot(g_mem_imgs, g_mem_img_hash, ZAN_IMG_MEM_HASH_MASK,
                          slot, &g_mem_img_n, 0);
    }
    e = &g_mem_imgs[slot];
    strncpy(e->path, key, 511); e->path[511] = '\0';
    e->hash = hash;
    e->in_use = 1;
    zan_img_set_pixels(e, pix, w, h);
    zan_img_tbl_insert(g_mem_img_hash, ZAN_IMG_MEM_HASH_MASK, hash, slot);
    g_mem_img_n++;
    return e;
}

static int zan_img_dimensions_ok(int w, int h) {
    return w > 0 && h > 0 && w <= 32768 && h <= 32768
        && (size_t)w <= SIZE_MAX / sizeof(uint32_t) / (size_t)h;
}

static int zan_img_env_dim(const char *name) {
    long v = 0;
#ifdef _WIN32
    char buf[32];
    DWORD r = GetEnvironmentVariableA(name, buf, (DWORD)sizeof(buf));
    if (r > 0 && r < sizeof(buf)) v = strtol(buf, NULL, 10);
#endif
    if (v <= 0) {
        const char *env = getenv(name);
        if (env && *env) v = strtol(env, NULL, 10);
    }
    return (v >= 64 && v <= 16384) ? (int)v : 0;
}

static int zan_img_max_dim(void) {
    return zan_img_env_dim("ZAN_IMG_MAX_DIM");
}

static int zan_img_mem_max_dim(void) {
    int v = zan_img_env_dim("ZAN_IMG_MEM_MAX_DIM");
    return v > 0 ? v : zan_img_max_dim();
}

static uint32_t *zan_img_clamp_dim(uint32_t *pix, int *w, int *h, int maxd) {
    if (!pix || maxd <= 0) return pix;
    while (*w > maxd || *h > maxd) {
        int nw = (*w > 1) ? (*w / 2) : 1;
        int nh = (*h > 1) ? (*h / 2) : 1;
        uint32_t *dst = (uint32_t *)malloc((size_t)nw * (size_t)nh * sizeof(uint32_t));
        if (!dst) break;
        int sw = *w, sh = *h;
        for (int y = 0; y < nh; y++) {
            int sy0 = y * 2;
            int sy1 = (sy0 + 1 < sh) ? sy0 + 1 : sy0;
            const uint32_t *r0 = pix + (size_t)sy0 * (size_t)sw;
            const uint32_t *r1 = pix + (size_t)sy1 * (size_t)sw;
            uint32_t *out = dst + (size_t)y * (size_t)nw;
            for (int x = 0; x < nw; x++) {
                int sx0 = x * 2;
                int sx1 = (sx0 + 1 < sw) ? sx0 + 1 : sx0;
                uint32_t p0 = r0[sx0], p1 = r0[sx1], p2 = r1[sx0], p3 = r1[sx1];
                uint32_t ag = (((p0 >> 8) & 0x00FF00FFu) + ((p1 >> 8) & 0x00FF00FFu)
                             + ((p2 >> 8) & 0x00FF00FFu) + ((p3 >> 8) & 0x00FF00FFu)
                             + 0x00020002u) >> 2;
                uint32_t rb = ((p0 & 0x00FF00FFu) + (p1 & 0x00FF00FFu)
                             + (p2 & 0x00FF00FFu) + (p3 & 0x00FF00FFu)
                             + 0x00020002u) >> 2;
                out[x] = ((ag & 0x00FF00FFu) << 8) | (rb & 0x00FF00FFu);
            }
        }
        free(pix);
        pix = dst;
        *w = nw;
        *h = nh;
    }
    return pix;
}

static uint32_t *zan_rgba_to_argb(const unsigned char *data, int w, int h) {
    uint32_t *pix;
    size_t i, n;
    if (!zan_img_dimensions_ok(w, h)) return NULL;
    n = (size_t)w * (size_t)h;
    pix = (uint32_t *)malloc(n * sizeof(uint32_t));
    if (!pix) return NULL;
    for (i = 0; i < n; i++) {
        unsigned char r = data[i*4], g = data[i*4+1],
                      b = data[i*4+2], a = data[i*4+3];
        pix[i] = ((uint32_t)a << 24) | ((uint32_t)r << 16)
               | ((uint32_t)g << 8) | b;
    }
    return pix;
}

static uint32_t zan_img_le32(const unsigned char *p) {
    return (uint32_t)p[0] | ((uint32_t)p[1] << 8)
         | ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24);
}

/* ICO 格式解码：选取最大尺寸条目 */
static const unsigned char *zan_img_ico_png(const unsigned char *data, int len,
                                          int *png_len) {
    int count, i, best_area = 0;
    uint32_t best_off = 0, best_len = 0;
    if (len < 6 || zan_img_le32(data) != UINT32_C(0x00010000)) return NULL;
    count = data[4] | (data[5] << 8);
    if (count <= 0 || count > (len - 6) / 16) return NULL;
    for (i = 0; i < count; i++) {
        const unsigned char *entry = data + 6 + i * 16;
        int ew = entry[0] ? entry[0] : 256;
        int eh = entry[1] ? entry[1] : 256;
        uint32_t size = zan_img_le32(entry + 8);
        uint32_t off = zan_img_le32(entry + 12);
        if (!off || !size || off > (uint32_t)len
            || size > (uint32_t)len - off)
            continue;
        if (ew * eh > best_area) {
            best_area = ew * eh;
            best_off = off;
            best_len = size;
        }
    }
    if (!best_area || best_len < 8
        || memcmp(data + best_off, "\x89PNG\r\n\x1a\n", 8) != 0)
        return NULL;
    *png_len = (int)best_len;
    return data + best_off;
}

static uint32_t *zan_img_decode(const unsigned char *data, int len,
                               int *out_w, int *out_h) {
    uint32_t *pix = NULL;
    int w = 0, h = 0, n;
    *out_w = *out_h = 0;
    if (!data || len <= 0) return NULL;
    if (len >= 6 && zan_img_le32(data) == UINT32_C(0x00010000)) {
        data = zan_img_ico_png(data, len, &len);
        if (!data) return NULL;
    }
    if (len >= 12 && memcmp(data, "RIFF", 4) == 0
        && memcmp(data + 8, "WEBP", 4) == 0) {
        if (WebPGetInfo(data, (size_t)len, &w, &h)
            && zan_img_dimensions_ok(w, h)) {
            uint8_t *rgba = WebPDecodeRGBA(data, (size_t)len, &w, &h);
            if (rgba) {
                pix = zan_rgba_to_argb(rgba, w, h);
                WebPFree(rgba);
            }
        }
    } else {
        unsigned char *rgba = stbi_load_from_memory(data, len, &w, &h, &n, 4);
        if (rgba) {
            pix = zan_rgba_to_argb(rgba, w, h);
            stbi_image_free(rgba);
        }
    }
    if (pix) { *out_w = w; *out_h = h; }
    return pix;
}

static zan_img_t *zan_img_load_capped(const char *path, int32_t max_dim) {
    zan_img_t *e;
    int w = 0, h = 0;
    uint32_t *pix = NULL;
    if (!path || !path[0]) return NULL;
    if (zan_img_is_mem_key(path)) return zan_img_mem_find(path);
    e = zan_img_find(path);
    if (e) return e;
    if (zan_img_is_bad(path)) return NULL;
#ifdef _WIN32
    /* Win32 宽字符 UTF-8 路径读取 */
    {
        int wn = MultiByteToWideChar(CP_UTF8, 0, path, -1, NULL, 0);
        wchar_t *wp = wn > 0 ? (wchar_t *)malloc((size_t)wn * sizeof(wchar_t)) : NULL;
        HANDLE fh = INVALID_HANDLE_VALUE;
        LARGE_INTEGER fsz;
        unsigned char *bytes = NULL;
        DWORD got = 0;
        if (!wp) return NULL;
        MultiByteToWideChar(CP_UTF8, 0, path, -1, wp, wn);
        fh = CreateFileW(wp, GENERIC_READ, FILE_SHARE_READ, NULL, OPEN_EXISTING,
                         FILE_ATTRIBUTE_NORMAL, NULL);
        free(wp);
        if (fh == INVALID_HANDLE_VALUE) { zan_img_mark_bad(path); return NULL; }
        if (!GetFileSizeEx(fh, &fsz) || fsz.QuadPart <= 0
            || fsz.QuadPart > 268435456) {
            CloseHandle(fh); zan_img_mark_bad(path); return NULL;
        }
        bytes = (unsigned char *)malloc((size_t)fsz.QuadPart);
        if (!bytes) { CloseHandle(fh); return NULL; }
        if (!ReadFile(fh, bytes, (DWORD)fsz.QuadPart, &got, NULL)
            || got != (DWORD)fsz.QuadPart) {
            free(bytes); CloseHandle(fh); return NULL;
        }
        CloseHandle(fh);
        pix = zan_img_decode(bytes, (int)got, &w, &h);
        free(bytes);
    }
#else
    /* 跨平台统一图像解码（含 ICO 内嵌 PNG 负载） */
    {
        FILE *f = fopen(path, "rb");
        long len;
        unsigned char *bytes;
        if (!f) { zan_img_mark_bad(path); return NULL; }
        if (fseek(f, 0, SEEK_END) != 0 || (len = ftell(f)) <= 0
            || len > INT32_MAX || fseek(f, 0, SEEK_SET) != 0) {
            fclose(f); zan_img_mark_bad(path); return NULL;
        }
        bytes = (unsigned char *)malloc((size_t)len);
        if (!bytes) { fclose(f); return NULL; }
        if (fread(bytes, 1, (size_t)len, f) != (size_t)len) {
            free(bytes); fclose(f); return NULL;
        }
        fclose(f);
        pix = zan_img_decode(bytes, (int)len, &w, &h);
        free(bytes);
    }
#endif
    if (!pix) { zan_img_mark_bad(path); return NULL; }
    {
        int env_max = zan_img_max_dim();
        int cap = (max_dim > 0) ? ((env_max > 0 && env_max < max_dim) ? env_max : max_dim) : env_max;
        pix = zan_img_clamp_dim(pix, &w, &h, cap);
    }
    size_t new_bytes = (size_t)w * (size_t)h * sizeof(uint32_t);
    while (g_img_n >= ZAN_IMG_CACHE_CAP
           || (ZAN_IMG_CACHE_BYTES && g_img_bytes + new_bytes > ZAN_IMG_CACHE_BYTES
               && g_img_n > 0)) {
        int victim = zan_img_find_oldest(g_imgs, ZAN_IMG_CACHE_CAP);
        if (victim < 0) break;
        zan_img_drop_slot(g_imgs, g_img_hash, ZAN_IMG_HASH_MASK, victim, &g_img_n, 1);
    }
    int slot = zan_img_find_free(g_imgs, ZAN_IMG_CACHE_CAP);
    if (slot < 0) { free(pix); return NULL; }
    uint64_t hash = zan_img_hash_key(path);
    e = &g_imgs[slot];
    strncpy(e->path, path, 511); e->path[511] = '\0';
    e->hash = hash;
    e->in_use = 1;
    zan_img_set_pixels(e, pix, w, h);
    zan_img_tbl_insert(g_img_hash, ZAN_IMG_HASH_MASK, hash, slot);
    g_img_n++;
    g_img_bytes += new_bytes;
    return e;
}

static zan_img_t *zan_img_load(const char *path) {
    return zan_img_load_capped(path, 0);
}

ZAN_IMAGE_EXPORT const zan_bitmap *zan_image_get(const char *key) {
    img_lock();
    zan_img_t *e = zan_img_load(key);
    const zan_bitmap *res = e ? &e->bitmap : NULL;
    img_unlock();
    return res;
}

ZAN_IMAGE_EXPORT const zan_bitmap *zan_image_get_max(const char *key, int32_t max_dim) {
    img_lock();
    zan_img_t *e = zan_img_load_capped(key, max_dim);
    const zan_bitmap *res = e ? &e->bitmap : NULL;
    img_unlock();
    return res;
}

ZAN_IMAGE_EXPORT int32_t zan_image_width(const char *key) {
    const zan_bitmap *bitmap = zan_image_get(key);
    return bitmap ? bitmap->width : 0;
}

ZAN_IMAGE_EXPORT int32_t zan_image_height(const char *key) {
    const zan_bitmap *bitmap = zan_image_get(key);
    return bitmap ? bitmap->height : 0;
}

ZAN_IMAGE_EXPORT const char *zan_image_mem_report(void) {
    static char report[96];
    size_t mem_bytes = 0;
    int i;
    img_lock();
    for (i = 0; i < ZAN_IMG_MEM_CAP; i++) {
        if (!g_mem_imgs[i].in_use) continue;
        mem_bytes += (size_t)g_mem_imgs[i].bitmap.stride
                   * (size_t)g_mem_imgs[i].bitmap.height * sizeof(uint32_t);
    }
    snprintf(report, sizeof(report), "img %d/%.1fM mimg %d/%.1fM",
             g_img_n, (double)g_img_bytes / 1048576.0,
             g_mem_img_n, (double)mem_bytes / 1048576.0);
    img_unlock();
    return report;
}

ZAN_IMAGE_EXPORT void zan_image_evict(const char *path) {
    int i;
    if (!path) return;
    uint64_t hash = zan_img_hash_key(path);
    img_lock();
    for (i = 0; i < g_img_bad_n; i++) {
        if (g_img_bad_hash[i] == hash && strncmp(g_img_bad[i], path, 511) == 0) {
            if (i < g_img_bad_n - 1) {
                memcpy(g_img_bad[i], g_img_bad[g_img_bad_n - 1], sizeof(g_img_bad[0]));
                g_img_bad_hash[i] = g_img_bad_hash[g_img_bad_n - 1];
            }
            g_img_bad_n--;
            if (g_img_bad_next >= g_img_bad_n && g_img_bad_n > 0) g_img_bad_next = 0;
            break;
        }
    }
    zan_img_t *me = zan_img_tbl_find(g_mem_imgs, g_mem_img_hash,
                                     ZAN_IMG_MEM_HASH_MASK, path, hash);
    if (me) {
        zan_img_drop_slot(g_mem_imgs, g_mem_img_hash, ZAN_IMG_MEM_HASH_MASK,
                          (int)(me - g_mem_imgs), &g_mem_img_n, 0);
        img_unlock();
        return;
    }
    zan_img_t *fe = zan_img_tbl_find(g_imgs, g_img_hash, ZAN_IMG_HASH_MASK,
                                     path, hash);
    if (fe) {
        zan_img_drop_slot(g_imgs, g_img_hash, ZAN_IMG_HASH_MASK,
                          (int)(fe - g_imgs), &g_img_n, 1);
        img_unlock();
        return;
    }
    img_unlock();
}

ZAN_IMAGE_EXPORT int32_t zan_image_load_mem_max(const char *key, const char *data,
                                               int32_t len, int32_t max_dim) {
    int w = 0, h = 0;
    uint32_t *pix = NULL;
    zan_img_t *e;
    if (!key || !key[0] || !data || len <= 0) return 0;
    img_lock();
    e = zan_img_mem_find(key);
    if (e) {
        int32_t ew = e->bitmap.width;
        img_unlock();
        return ew;
    }
    img_unlock();

    pix = zan_img_decode((const unsigned char *)data, (int)len, &w, &h);
    if (!pix) return 0;
    {
        int env_max = zan_img_mem_max_dim();
        int cap = (max_dim > 0) ? ((env_max > 0 && env_max < max_dim) ? env_max : max_dim) : env_max;
        pix = zan_img_clamp_dim(pix, &w, &h, cap);
    }

    img_lock();
    zan_img_mem_put(key, pix, w, h);
    img_unlock();
    return w;
}

ZAN_IMAGE_EXPORT int32_t zan_image_load_mem(const char *key, const char *data,
                                           int32_t len) {
    return zan_image_load_mem_max(key, data, len, 0);
}

ZAN_IMAGE_EXPORT int32_t zan_image_load_mem_bytes(const char *key,
                                                 const char *data, int32_t len) {
    return zan_image_load_mem(key, data, len);
}

/* SVG 解析：len < 0 支持 \0 结尾文本 */
ZAN_IMAGE_EXPORT int32_t zan_image_load_svg(const char *key, const char *text,
                                           int32_t len, int32_t rasterW,
                                           int32_t rasterH) {
    uint32_t *pix = NULL;
    int w = 0, h = 0;
    zan_img_t *e;
    if (!key || !key[0] || !text) return 0;
    img_lock();
    e = zan_img_mem_find(key);
    if (e) {
        int32_t ew = e->bitmap.width;
        img_unlock();
        return ew;
    }
    img_unlock();

    if (len < 0) len = (int32_t)strlen(text);
    if (len <= 0) return 0;
    if (!zan_svg_raster(text, (int)len, &pix, &w, &h, (int)rasterW,
                        (int)rasterH))
        return 0;

    img_lock();
    zan_img_mem_put(key, pix, w, h);
    img_unlock();
    return w;
}

ZAN_IMAGE_EXPORT int32_t zan_image_register_argb(const char *key,
                                                const uint32_t *pixels,
                                                int w, int h, int stride) {    uint32_t *copy;
    zan_img_t *e;
    int row;
    if (!zan_img_is_mem_key(key) || !pixels || !zan_img_dimensions_ok(w, h)
        || stride < w)
        return 0;
    /* 源跨度与紧凑目标像素缓冲区边界校验 */
    if ((size_t)(h - 1) > (SIZE_MAX / sizeof(uint32_t) - (size_t)w)
                          / (size_t)stride)
        return 0;
    copy = (uint32_t *)malloc((size_t)w * (size_t)h * sizeof(uint32_t));
    if (!copy) return 0;
    for (row = 0; row < h; row++) {
        memcpy(copy + (size_t)row * (size_t)w,
               pixels + (size_t)row * (size_t)stride,
               (size_t)w * sizeof(uint32_t));
    }
    /* 先拷贝后替换：防止借用的源图像在替换写入时发生并发破坏 */
    img_lock();
    e = zan_img_mem_find(key);
    if (e) {
        free((void *)e->bitmap.pixels);
        zan_img_set_pixels(e, copy, w, h);
    } else {
        zan_img_mem_put(key, copy, w, h);
    }
    img_unlock();
    return w;
}

/* 把已解码图像的像素复制到调用方的缓冲区。
 *
 * 像素是 0xAARRGGBB，一行一行地复制，行跨度按位图的跨度算。返回复制的
 * 像素数，图像不存在或缓冲区不够时返回 0。
 *
 * 这个接口给那些要把图片的像素拿回自己程序里的场合：把一张贴图放大成
 * 更大的贴图，或者把它的像素改一改再注册回去。 */
ZAN_IMAGE_EXPORT int32_t zan_image_copy_argb(const char *key, uint32_t *dst,
                                             int32_t max) {
    const zan_bitmap *bitmap;
    int64_t total, i;
    int row, col;
    if (!dst || max <= 0) return 0;
    bitmap = zan_image_get(key);
    if (!bitmap || !bitmap->pixels || bitmap->width <= 0 || bitmap->height <= 0)
        return 0;
    total = (int64_t)bitmap->width * (int64_t)bitmap->height;
    if (total > (int64_t)max) total = max;
    for (row = 0; row < bitmap->height; ++row) {
        const uint32_t *src = bitmap->pixels + (size_t)row * (size_t)bitmap->stride;
        for (col = 0; col < bitmap->width; ++col) {
            int64_t at = (int64_t)row * bitmap->width + col;
            if (at >= total) break;
            dst[at] = src[col];
        }
        if ((int64_t)(row + 1) * bitmap->width >= total) break;
    }
    return (int32_t)total;
}

#include "zan_image_encode.c"
#include "zan_image_anim.c"
#include "zan_image_ops.c"
