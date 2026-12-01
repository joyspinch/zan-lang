/*
 * gui_runtime_ios.c — Zan GUI native runtime & shell for iOS (UIKit / Darwin ARM64).
 *
 * Implements the native windowing, UIKit shell initialization, touch events,
 * and present dispatch for iOS. Communicates with UIKit and CoreGraphics dynamically
 * via the Objective-C runtime (libobjc/libdyld in libSystem) to allow 100% self-contained
 * cross-compilation from Windows/Linux without requiring the proprietary Apple SDK.
 */

#include <stdint.h>
#include <stddef.h>
#include <stdbool.h>
#include <stdatomic.h>
#include <string.h>
#include <stdio.h>
#include <stdlib.h>
#include <time.h>
#include <pthread.h>
#include <unistd.h>
#include <math.h>
#include <dlfcn.h>

typedef int32_t i32;
typedef int64_t i64;
typedef intptr_t iptr;

#ifndef EXPORT
#define EXPORT __attribute__((visibility("default")))
#endif

#ifndef RTLD_DEFAULT
#define RTLD_DEFAULT ((void *)(intptr_t)-2)
#endif

typedef void *zan_id_t;
typedef void *zan_sel_t;
typedef void *zan_class_t;
typedef void *zan_method_t;
typedef zan_id_t (*zan_imp_t)(zan_id_t, zan_sel_t, ...);

/*
 * Objective-C message dispatch signatures for Apple ARM64 ABI.
 * On ARM64, variadic functions pass extra arguments on the stack, while
 * methods receive them in registers (x2..x7, d0..d7). We must use exact
 * non-variadic function pointers for objc_msgSend to avoid uninitialized
 * register state and immediate launch crashes.
 */
typedef zan_id_t (*zan_msg0_fn)(zan_id_t, zan_sel_t);
typedef zan_id_t (*zan_msg1_fn)(zan_id_t, zan_sel_t, zan_id_t);
typedef void (*zan_msg1_bool_fn)(zan_id_t, zan_sel_t, bool);
typedef void (*zan_msg1_dbl_fn)(zan_id_t, zan_sel_t, double);
typedef zan_id_t (*zan_msg1_str_fn)(zan_id_t, zan_sel_t, const char *);
typedef zan_id_t (*zan_msg2_fn)(zan_id_t, zan_sel_t, zan_id_t, zan_id_t);
typedef bool (*zan_msg_bool1_fn)(zan_id_t, zan_sel_t, zan_id_t);

typedef struct {
    double x, y;
} zan_cg_point_t;

typedef struct {
    double width, height;
} zan_cg_size_t;

typedef struct {
    zan_cg_point_t origin;
    zan_cg_size_t size;
} zan_cg_rect_t;

typedef zan_cg_rect_t (*zan_msg_rect0_fn)(zan_id_t, zan_sel_t);
typedef double (*zan_msg_dbl0_fn)(zan_id_t, zan_sel_t);
typedef zan_id_t (*zan_msg_init_rect_fn)(zan_id_t, zan_sel_t, zan_cg_rect_t);
typedef zan_cg_point_t (*zan_msg_loc_fn)(zan_id_t, zan_sel_t, zan_id_t);

typedef void *CGColorSpaceRef;
typedef void *CGDataProviderRef;
typedef void *CGImageRef;
typedef void (*CGDataProviderReleaseDataCallback)(void *info, const void *data, size_t size);

static CGColorSpaceRef (*p_CGColorSpaceCreateDeviceRGB)(void) = NULL;
static void (*p_CGColorSpaceRelease)(CGColorSpaceRef space) = NULL;
static CGDataProviderRef (*p_CGDataProviderCreateWithData)(void *info, const void *data, size_t size, CGDataProviderReleaseDataCallback releaseData) = NULL;
static void (*p_CGDataProviderRelease)(CGDataProviderRef provider) = NULL;
static CGImageRef (*p_CGImageCreate)(size_t width, size_t height, size_t bitsPerComponent, size_t bitsPerPixel, size_t bytesPerRow,
                                     CGColorSpaceRef space, uint32_t bitmapInfo, CGDataProviderRef provider,
                                     const double *decode, bool shouldInterpolate, int intent) = NULL;
static void (*p_CGImageRelease)(CGImageRef image) = NULL;
static int (*p_UIApplicationMain)(int argc, char **argv, zan_id_t principalClassName, zan_id_t delegateClassName) = NULL;

/* CoreText & CoreGraphics native font rasterization types */
typedef void *zan_cf_str_t;
typedef void *zan_cf_attr_str_t;
typedef void *zan_cf_dict_t;
typedef void *zan_ct_font_t;
typedef void *zan_ct_line_t;
typedef void *zan_cg_context_t;
typedef void *zan_cg_color_t;

static zan_ct_font_t (*p_CTFontCreateWithName)(zan_cf_str_t name, double size, const void *matrix) = NULL;
static zan_ct_font_t (*p_CTFontCreateUIFontForLanguage)(uint32_t uiType, double size, zan_cf_str_t language) = NULL;
static zan_ct_line_t (*p_CTLineCreateWithAttributedString)(zan_cf_attr_str_t attrString) = NULL;
static double (*p_CTLineGetTypographicBounds)(zan_ct_line_t line, double *ascent, double *descent, double *leading) = NULL;
static void (*p_CTLineDraw)(zan_ct_line_t line, zan_cg_context_t context) = NULL;
static double (*p_CTFontGetAscent)(zan_ct_font_t font) = NULL;
static double (*p_CTFontGetDescent)(zan_ct_font_t font) = NULL;
static double (*p_CTFontGetLeading)(zan_ct_font_t font) = NULL;

static zan_cg_context_t (*p_CGBitmapContextCreate)(void *data, size_t width, size_t height, size_t bitsPerComponent, size_t bytesPerRow, CGColorSpaceRef space, uint32_t bitmapInfo) = NULL;
static CGColorSpaceRef (*p_CGColorSpaceCreateDeviceGray)(void) = NULL;
static void (*p_CGContextSetGrayFillColor)(zan_cg_context_t c, double gray, double alpha) = NULL;
static void (*p_CGContextSetTextPosition)(zan_cg_context_t c, double x, double y) = NULL;
static void (*p_CGContextTranslateCTM)(zan_cg_context_t c, double tx, double ty) = NULL;
static void (*p_CGContextScaleCTM)(zan_cg_context_t c, double sx, double sy) = NULL;
static void (*p_CGContextFlush)(zan_cg_context_t c) = NULL;
static void (*p_CGContextRelease)(zan_cg_context_t c) = NULL;
static zan_cg_color_t (*p_CGColorCreate)(CGColorSpaceRef space, const double *components) = NULL;
static void (*p_CGColorRelease)(zan_cg_color_t color) = NULL;

static zan_cf_str_t (*p_CFStringCreateWithCString)(void *alloc, const char *cStr, uint32_t encoding) = NULL;
static void (*p_CFRelease)(void *cf) = NULL;
static void *(*p_CFRetain)(void *cf) = NULL;
static zan_cf_dict_t (*p_CFDictionaryCreate)(void *alloc, const void **keys, const void **values, long numValues, const void *keyCallBacks, const void *valueCallBacks) = NULL;
static zan_cf_attr_str_t (*p_CFAttributedStringCreate)(void *alloc, zan_cf_str_t str, zan_cf_dict_t attributes) = NULL;

static void **p_kCTFontAttributeName = NULL;
static void **p_kCTForegroundColorAttributeName = NULL;
static void **p_NSFontAttributeName = NULL;
static const void *p_kCFTypeDictionaryKeyCallBacks = NULL;
static const void *p_kCFTypeDictionaryValueCallBacks = NULL;

typedef struct {
    int initialized;
    zan_class_t (*objc_getClass)(const char *name);
    zan_sel_t   (*sel_registerName)(const char *str);
    zan_imp_t   objc_msgSend;
    zan_class_t (*objc_allocateClassPair)(zan_class_t superclass, const char *name, size_t extraBytes);
    void        (*objc_registerClassPair)(zan_class_t cls);
    bool        (*class_addMethod)(zan_class_t cls, zan_sel_t name, zan_imp_t imp, const char *types);
    zan_method_t (*class_getInstanceMethod)(zan_class_t cls, zan_sel_t name);
    zan_imp_t   (*method_getImplementation)(zan_method_t m);
    zan_imp_t   (*method_setImplementation)(zan_method_t m, zan_imp_t imp);
    int32_t     (*zan_gui_wake)(void);
} zan_ios_objc_bridge_t;

static zan_ios_objc_bridge_t g_bridge;

static void (*p_dispatch_sync_f)(void *queue, void *context, void (*work)(void *)) = NULL;
static void *p_dispatch_main_q = NULL;
static int (*p_pthread_main_np)(void) = NULL;

static inline zan_id_t zan_send0(zan_id_t receiver, zan_sel_t sel) {
    if (!receiver || !sel || !g_bridge.objc_msgSend) return NULL;
    return ((zan_msg0_fn)g_bridge.objc_msgSend)(receiver, sel);
}

static inline zan_id_t zan_send1(zan_id_t receiver, zan_sel_t sel, zan_id_t arg1) {
    if (!receiver || !sel || !g_bridge.objc_msgSend) return NULL;
    return ((zan_msg1_fn)g_bridge.objc_msgSend)(receiver, sel, arg1);
}

static inline void zan_send1_bool(zan_id_t receiver, zan_sel_t sel, bool arg1) {
    if (!receiver || !sel || !g_bridge.objc_msgSend) return;
    ((zan_msg1_bool_fn)g_bridge.objc_msgSend)(receiver, sel, arg1);
}

static inline void zan_send1_dbl(zan_id_t receiver, zan_sel_t sel, double arg1) {
    if (!receiver || !sel || !g_bridge.objc_msgSend) return;
    ((zan_msg1_dbl_fn)g_bridge.objc_msgSend)(receiver, sel, arg1);
}

static inline zan_id_t zan_send1_str(zan_id_t receiver, zan_sel_t sel, const char *arg1) {
    if (!receiver || !sel || !g_bridge.objc_msgSend) return NULL;
    return ((zan_msg1_str_fn)g_bridge.objc_msgSend)(receiver, sel, arg1);
}

static inline zan_id_t zan_send2(zan_id_t receiver, zan_sel_t sel, zan_id_t arg1, zan_id_t arg2) {
    if (!receiver || !sel || !g_bridge.objc_msgSend) return NULL;
    return ((zan_msg2_fn)g_bridge.objc_msgSend)(receiver, sel, arg1, arg2);
}

static inline zan_id_t zan_send_init_rect(zan_id_t receiver, zan_sel_t sel, zan_cg_rect_t rect) {
    if (!receiver || !sel || !g_bridge.objc_msgSend) return NULL;
    return ((zan_msg_init_rect_fn)g_bridge.objc_msgSend)(receiver, sel, rect);
}

typedef struct {
    int attached;
    int closed;
    int width;
    int height;
    int dpi;
    zan_id_t ui_window;
    zan_id_t ui_view;
    zan_id_t ui_controller;
} zan_ios_win_t;

static zan_ios_win_t g_iwin;
#define ZAN_IOS_HWND ((iptr)&g_iwin)

typedef struct { int e[8]; iptr win; } zan_iev_t;
#define ZAN_IQ_CAP 512
static zan_iev_t g_iq_initial[ZAN_IQ_CAP];
static zan_iev_t *g_iq = g_iq_initial;
static int g_iq_capacity = ZAN_IQ_CAP;
static int g_iq_head = 0, g_iq_tail = 0;
static pthread_mutex_t g_iq_lock = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t  g_iq_cond = PTHREAD_COND_INITIALIZER;

static int g_pending_event[8];
static iptr g_event_win = 0;
static int64_t g_ev_seq = 0;
static _Atomic int g_ios_keyboard_height = 0;

/* Reserve a complete text commit before enqueueing any scalar. A fixed-size
 * queue otherwise silently truncates long paste/dictation results. */
static int iq_reserve_locked(size_t count) {
    int used = (g_iq_tail - g_iq_head + g_iq_capacity) % g_iq_capacity;
    if (count <= (size_t)(g_iq_capacity - used - 1)) return 1;
    if (count > (size_t)(INT32_MAX / 2) - (size_t)used - 1) return 0;
    size_t needed = (size_t)used + count + 1;
    size_t capacity = (size_t)g_iq_capacity;
    while (capacity < needed) {
        if (capacity > (size_t)INT32_MAX / 4) {
            capacity = needed;
            break;
        }
        capacity *= 2;
    }
    if (capacity > SIZE_MAX / sizeof(zan_iev_t)) return 0;
    zan_iev_t *queue = (zan_iev_t *)malloc(capacity * sizeof(zan_iev_t));
    if (!queue) return 0;
    for (int i = 0; i < used; ++i) queue[i] = g_iq[(g_iq_head + i) % g_iq_capacity];
    if (g_iq != g_iq_initial) free(g_iq);
    g_iq = queue;
    g_iq_capacity = (int)capacity;
    g_iq_head = 0;
    g_iq_tail = used;
    return 1;
}

static void iq_push_locked(int kind, int x, int y, int button, int code, int mods, int flag) {
    int last = (g_iq_tail + g_iq_capacity - 1) % g_iq_capacity;
    int has_last = (g_iq_head != g_iq_tail);
    if (kind == 1 && has_last && g_iq[last].e[0] == 1) {
        g_iq[last].e[1] = x; g_iq[last].e[2] = y;
        pthread_cond_signal(&g_iq_cond);
        return;
    }
    if (kind == 16 && has_last && g_iq[last].e[0] == 16 && g_iq[last].e[3] == button) {
        g_iq[last].e[1] = x; g_iq[last].e[2] = y;
        pthread_cond_signal(&g_iq_cond);
        return;
    }
    if (kind == 13 && has_last && g_iq[last].e[0] == 13) {
        g_iq[last].e[1] = x; g_iq[last].e[2] = y;
        g_iq[last].e[4] += code;
        pthread_cond_signal(&g_iq_cond);
        return;
    }
    int next = (g_iq_tail + 1) % g_iq_capacity;
    if (next == g_iq_head) return;
    zan_iev_t *z = &g_iq[g_iq_tail];
    z->e[0] = kind; z->e[1] = x; z->e[2] = y; z->e[3] = button;
    z->e[4] = code; z->e[5] = mods; z->e[6] = flag; z->e[7] = 0;
    z->win = ZAN_IOS_HWND;
    g_iq_tail = next;
    pthread_cond_signal(&g_iq_cond);
}

static int iq_pop(void) {
    pthread_mutex_lock(&g_iq_lock);
    if (g_iq_head == g_iq_tail) {
        pthread_mutex_unlock(&g_iq_lock);
        return 0;
    }
    zan_iev_t *z = &g_iq[g_iq_head];
    for (int i = 0; i < 8; i++) g_pending_event[i] = z->e[i];
    g_event_win = z->win;
    g_iq_head = (g_iq_head + 1) % g_iq_capacity;
    g_ev_seq++;
    pthread_mutex_unlock(&g_iq_lock);
    return 1;
}

static void zan_ios_load_frameworks(void) {
    dlopen("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation", RTLD_GLOBAL | RTLD_NOW);
    dlopen("/System/Library/Frameworks/Foundation.framework/Foundation", RTLD_GLOBAL | RTLD_NOW);
    dlopen("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics", RTLD_GLOBAL | RTLD_NOW);
    dlopen("/System/Library/Frameworks/QuartzCore.framework/QuartzCore", RTLD_GLOBAL | RTLD_NOW);
    dlopen("/System/Library/Frameworks/CoreText.framework/CoreText", RTLD_GLOBAL | RTLD_NOW);
    dlopen("/System/Library/Frameworks/UIKit.framework/UIKit", RTLD_GLOBAL | RTLD_NOW);
}

static void zan_ios_init_bridge(void) {
    if (g_bridge.initialized) return;

    zan_ios_load_frameworks();

    g_bridge.objc_getClass = (zan_class_t (*)(const char *))dlsym(RTLD_DEFAULT, "objc_getClass");
    g_bridge.sel_registerName = (zan_sel_t (*)(const char *))dlsym(RTLD_DEFAULT, "sel_registerName");
    g_bridge.objc_msgSend = (zan_imp_t)dlsym(RTLD_DEFAULT, "objc_msgSend");
    g_bridge.objc_allocateClassPair = (zan_class_t (*)(zan_class_t, const char *, size_t))dlsym(RTLD_DEFAULT, "objc_allocateClassPair");
    g_bridge.objc_registerClassPair = (void (*)(zan_class_t))dlsym(RTLD_DEFAULT, "objc_registerClassPair");
    g_bridge.class_addMethod = (bool (*)(zan_class_t, zan_sel_t, zan_imp_t, const char *))dlsym(RTLD_DEFAULT, "class_addMethod");
    g_bridge.class_getInstanceMethod = (zan_method_t (*)(zan_class_t, zan_sel_t))dlsym(RTLD_DEFAULT, "class_getInstanceMethod");
    g_bridge.method_getImplementation = (zan_imp_t (*)(zan_method_t))dlsym(RTLD_DEFAULT, "method_getImplementation");
    g_bridge.method_setImplementation = (zan_imp_t (*)(zan_method_t, zan_imp_t))dlsym(RTLD_DEFAULT, "method_setImplementation");
    g_bridge.zan_gui_wake = (int32_t (*)(void))dlsym(RTLD_DEFAULT, "zan_gui_wake");

    p_dispatch_sync_f = (void (*)(void *, void *, void (*)(void *)))dlsym(RTLD_DEFAULT, "dispatch_sync_f");
    p_dispatch_main_q = dlsym(RTLD_DEFAULT, "_dispatch_main_q");
    p_pthread_main_np = (int (*)(void))dlsym(RTLD_DEFAULT, "pthread_main_np");

    p_CGColorSpaceCreateDeviceRGB = (CGColorSpaceRef (*)(void))dlsym(RTLD_DEFAULT, "CGColorSpaceCreateDeviceRGB");
    p_CGColorSpaceRelease = (void (*)(CGColorSpaceRef))dlsym(RTLD_DEFAULT, "CGColorSpaceRelease");
    p_CGDataProviderCreateWithData = (CGDataProviderRef (*)(void *, const void *, size_t, CGDataProviderReleaseDataCallback))dlsym(RTLD_DEFAULT, "CGDataProviderCreateWithData");
    p_CGDataProviderRelease = (void (*)(CGDataProviderRef))dlsym(RTLD_DEFAULT, "CGDataProviderRelease");
    p_CGImageCreate = (CGImageRef (*)(size_t, size_t, size_t, size_t, size_t, CGColorSpaceRef, uint32_t, CGDataProviderRef, const double *, bool, int))dlsym(RTLD_DEFAULT, "CGImageCreate");
    p_CGImageRelease = (void (*)(CGImageRef))dlsym(RTLD_DEFAULT, "CGImageRelease");
    p_UIApplicationMain = (int (*)(int, char **, zan_id_t, zan_id_t))dlsym(RTLD_DEFAULT, "UIApplicationMain");

    /* CoreText font & glyph rasterization symbols */
    p_CTFontCreateWithName = (zan_ct_font_t (*)(zan_cf_str_t, double, const void *))dlsym(RTLD_DEFAULT, "CTFontCreateWithName");
    p_CTFontCreateUIFontForLanguage = (zan_ct_font_t (*)(uint32_t, double, zan_cf_str_t))dlsym(RTLD_DEFAULT, "CTFontCreateUIFontForLanguage");
    p_CTLineCreateWithAttributedString = (zan_ct_line_t (*)(zan_cf_attr_str_t))dlsym(RTLD_DEFAULT, "CTLineCreateWithAttributedString");
    p_CTLineGetTypographicBounds = (double (*)(zan_ct_line_t, double *, double *, double *))dlsym(RTLD_DEFAULT, "CTLineGetTypographicBounds");
    p_CTLineDraw = (void (*)(zan_ct_line_t, zan_cg_context_t))dlsym(RTLD_DEFAULT, "CTLineDraw");
    p_CTFontGetAscent = (double (*)(zan_ct_font_t))dlsym(RTLD_DEFAULT, "CTFontGetAscent");
    p_CTFontGetDescent = (double (*)(zan_ct_font_t))dlsym(RTLD_DEFAULT, "CTFontGetDescent");
    p_CTFontGetLeading = (double (*)(zan_ct_font_t))dlsym(RTLD_DEFAULT, "CTFontGetLeading");

    p_CGBitmapContextCreate = (zan_cg_context_t (*)(void *, size_t, size_t, size_t, size_t, CGColorSpaceRef, uint32_t))dlsym(RTLD_DEFAULT, "CGBitmapContextCreate");
    p_CGColorSpaceCreateDeviceGray = (CGColorSpaceRef (*)(void))dlsym(RTLD_DEFAULT, "CGColorSpaceCreateDeviceGray");
    p_CGContextSetGrayFillColor = (void (*)(zan_cg_context_t, double, double))dlsym(RTLD_DEFAULT, "CGContextSetGrayFillColor");
    p_CGContextSetTextPosition = (void (*)(zan_cg_context_t, double, double))dlsym(RTLD_DEFAULT, "CGContextSetTextPosition");
    p_CGContextTranslateCTM = (void (*)(zan_cg_context_t, double, double))dlsym(RTLD_DEFAULT, "CGContextTranslateCTM");
    p_CGContextScaleCTM = (void (*)(zan_cg_context_t, double, double))dlsym(RTLD_DEFAULT, "CGContextScaleCTM");
    p_CGContextFlush = (void (*)(zan_cg_context_t))dlsym(RTLD_DEFAULT, "CGContextFlush");
    p_CGContextRelease = (void (*)(zan_cg_context_t))dlsym(RTLD_DEFAULT, "CGContextRelease");
    p_CGColorCreate = (zan_cg_color_t (*)(CGColorSpaceRef, const double *))dlsym(RTLD_DEFAULT, "CGColorCreate");
    p_CGColorRelease = (void (*)(zan_cg_color_t))dlsym(RTLD_DEFAULT, "CGColorRelease");

    p_CFStringCreateWithCString = (zan_cf_str_t (*)(void *, const char *, uint32_t))dlsym(RTLD_DEFAULT, "CFStringCreateWithCString");
    p_CFRelease = (void (*)(void *))dlsym(RTLD_DEFAULT, "CFRelease");
    p_CFRetain = (void *(*)(void *))dlsym(RTLD_DEFAULT, "CFRetain");
    p_CFDictionaryCreate = (zan_cf_dict_t (*)(void *, const void **, const void **, long, const void *, const void *))dlsym(RTLD_DEFAULT, "CFDictionaryCreate");
    p_CFAttributedStringCreate = (zan_cf_attr_str_t (*)(void *, zan_cf_str_t, zan_cf_dict_t))dlsym(RTLD_DEFAULT, "CFAttributedStringCreate");

    p_kCTFontAttributeName = (void **)dlsym(RTLD_DEFAULT, "kCTFontAttributeName");
    p_kCTForegroundColorAttributeName = (void **)dlsym(RTLD_DEFAULT, "kCTForegroundColorAttributeName");
    p_NSFontAttributeName = (void **)dlsym(RTLD_DEFAULT, "NSFontAttributeName");
    p_kCFTypeDictionaryKeyCallBacks = dlsym(RTLD_DEFAULT, "kCFTypeDictionaryKeyCallBacks");
    p_kCFTypeDictionaryValueCallBacks = dlsym(RTLD_DEFAULT, "kCFTypeDictionaryValueCallBacks");

    if (g_bridge.objc_getClass && g_bridge.sel_registerName && g_bridge.objc_msgSend) {
        g_bridge.initialized = 1;
    }
}

/* ========================================================================= */
/* iOS Mobile Touch Gestures: Tap, Drag, Wheel-Scroll & Inertia Fling        */
/* ========================================================================= */

static int g_ios_touch_down = 0;
static int g_ios_touch_drag = 0;
static float g_ios_touch_ax = 0.0f;
static float g_ios_touch_ay = 0.0f;
static float g_ios_touch_x = 0.0f;
static float g_ios_touch_y = 0.0f;
static float g_ios_touch_acc = 0.0f;
#define IOS_TOUCH_HIST 8
static long long g_ios_touch_ht[IOS_TOUCH_HIST];
static float g_ios_touch_hy[IOS_TOUCH_HIST];
static int g_ios_touch_hi = 0;
static int g_ios_touch_hn = 0;

#define IOS_TOUCH_SLOP2 (8.0f * 8.0f)
#define IOS_FLING_TAU_MS 280.0f
#define IOS_FLING_START_PX_S 120.0f
#define IOS_FLING_STOP_PX_S 40.0f

static volatile int g_ios_fling_active = 0;
static float g_ios_fling_v = 0.0f;
static float g_ios_fling_acc = 0.0f;
static int g_ios_fling_x = 0;
static int g_ios_fling_y = 0;
static long long g_ios_fling_last = 0;
static pthread_t g_ios_fling_thr;
static int g_ios_fling_thr_up = 0;

static long long ios_tick_ms(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return (long long)ts.tv_sec * 1000LL + ts.tv_nsec / 1000000LL;
}

static void *ios_fling_thread(void *arg) {
    (void)arg;
    for (;;) {
        pthread_mutex_lock(&g_iq_lock);
        int live = g_ios_fling_active;
        if (live) {
            long long now = ios_tick_ms();
            float dt = (float)(now - g_ios_fling_last) / 1000.0f;
            g_ios_fling_last = now;
            if (dt > 0.0f) {
                g_ios_fling_v *= expf(-dt * 1000.0f / IOS_FLING_TAU_MS);
                float dpi = (float)(g_iwin.dpi > 0 ? g_iwin.dpi : 192);
                g_ios_fling_acc += g_ios_fling_v * dt * 288.0f / dpi;
                int delta = (int)g_ios_fling_acc;
                if (delta != 0) {
                    g_ios_fling_acc -= (float)delta;
                    iq_push_locked(13, g_ios_fling_x, g_ios_fling_y, 0, delta, 0, 0);
                }
            }
            if (fabsf(g_ios_fling_v) < IOS_FLING_STOP_PX_S) g_ios_fling_active = 0;
        }
        pthread_mutex_unlock(&g_iq_lock);
        if (!live) break;
        struct timespec ts = { 0, 16 * 1000 * 1000 };
        nanosleep(&ts, NULL);
    }
    g_ios_fling_thr_up = 0;
    return NULL;
}

static void ios_fling_cancel_locked(void) { g_ios_fling_active = 0; }

static void ios_fling_start(float v, int x, int y) {
    if (fabsf(v) < IOS_FLING_START_PX_S) return;
    pthread_mutex_lock(&g_iq_lock);
    g_ios_fling_v = v;
    g_ios_fling_acc = 0.0f;
    g_ios_fling_x = x; g_ios_fling_y = y;
    g_ios_fling_last = ios_tick_ms();
    g_ios_fling_active = 1;
    int need = !g_ios_fling_thr_up;
    g_ios_fling_thr_up = 1;
    pthread_mutex_unlock(&g_iq_lock);
    if (need && pthread_create(&g_ios_fling_thr, NULL, ios_fling_thread, NULL) != 0) {
        g_ios_fling_thr_up = 0;
    }
}

static void zan_ios_touch_action(int action, int x, int y) {
    if (action == 0) { /* touch began */
        pthread_mutex_lock(&g_iq_lock);
        ios_fling_cancel_locked();
        g_ios_touch_down = 1;
        g_ios_touch_drag = 0;
        g_ios_touch_acc = 0.0f;
        g_ios_touch_x = g_ios_touch_ax = (float)x;
        g_ios_touch_y = g_ios_touch_ay = (float)y;
        g_ios_touch_hn = 1;
        g_ios_touch_hi = 1 % IOS_TOUCH_HIST;
        g_ios_touch_ht[0] = ios_tick_ms();
        g_ios_touch_hy[0] = g_ios_touch_y;
        /* Primary button = 0 (Left click) for all UI button click triggers */
        iq_push_locked(2, (int)g_ios_touch_ax, (int)g_ios_touch_ay, 0, 0, 0, 0);
        pthread_mutex_unlock(&g_iq_lock);
        return;
    }
    if (action == 1 && g_ios_touch_down) { /* touch moved */
        pthread_mutex_lock(&g_iq_lock);
        float fx = (float)x, fy = (float)y;
        float dpi = (float)(g_iwin.dpi > 0 ? g_iwin.dpi : 192);
        float scale = dpi / 96.0f;
        if (scale < 1.0f) scale = 2.0f;
        float slop_px = 6.0f * scale;
        float slop2 = slop_px * slop_px;
        if (!g_ios_touch_drag) {
            float dx = fx - g_ios_touch_ax, dy = fy - g_ios_touch_ay;
            if (dx * dx + dy * dy < slop2) {
                pthread_mutex_unlock(&g_iq_lock);
                return;
            }
            g_ios_touch_drag = 1;
        }
        g_ios_touch_acc += (fy - g_ios_touch_y) * 288.0f / dpi;
        int delta = (int)g_ios_touch_acc;
        if (delta != 0) {
            g_ios_touch_acc -= (float)delta;
            iq_push_locked(13, x, y, 0, delta, 0, 0);
        } else {
            iq_push_locked(1, x, y, 0, 0, 0, 0);
        }
        g_ios_touch_ht[g_ios_touch_hi] = ios_tick_ms();
        g_ios_touch_hy[g_ios_touch_hi] = fy;
        g_ios_touch_hi = (g_ios_touch_hi + 1) % IOS_TOUCH_HIST;
        if (g_ios_touch_hn < IOS_TOUCH_HIST) g_ios_touch_hn++;
        g_ios_touch_x = fx; g_ios_touch_y = fy;
        pthread_mutex_unlock(&g_iq_lock);
        return;
    }
    if (action == 2 && g_ios_touch_down) { /* touch ended / cancelled */
        g_ios_touch_down = 0;
        pthread_mutex_lock(&g_iq_lock);
        if (g_ios_touch_drag) {
            iq_push_locked(3, (int)g_ios_touch_x, (int)g_ios_touch_y, 0, 0, 0, 1);
            pthread_mutex_unlock(&g_iq_lock);
            int last = (g_ios_touch_hi + IOS_TOUCH_HIST - 1) % IOS_TOUCH_HIST;
            int old = last;
            for (int k = 0; k < g_ios_touch_hn; k++) {
                int idx = (last - k + IOS_TOUCH_HIST) % IOS_TOUCH_HIST;
                if (g_ios_touch_ht[idx] + 120 < g_ios_touch_ht[last]) break;
                old = idx;
            }
            long long span = g_ios_touch_ht[last] - g_ios_touch_ht[old];
            if (span > 0 && g_ios_touch_hn >= 2) {
                float v = (g_ios_touch_hy[last] - g_ios_touch_hy[old]) * 1000.0f / (float)span;
                ios_fling_start(v, (int)g_ios_touch_x, (int)g_ios_touch_y);
            }
        } else {
            int ax = (int)g_ios_touch_ax, ay = (int)g_ios_touch_ay;
            iq_push_locked(3, ax, ay, 0, 0, 0, 0);
            pthread_mutex_unlock(&g_iq_lock);
        }
        return;
    }
}

static int g_ios_touch_mode = -1;
#define ZAN_IOS_MAX_TOUCHES 16
static zan_id_t g_ios_touch_slots[ZAN_IOS_MAX_TOUCHES];

static int ios_touch_mode_get(void) {
    if (g_ios_touch_mode < 0) {
        const char *raw = getenv("ZAN_GUI_RAW_TOUCH");
        if (raw && strcmp(raw, "1") == 0) {
            g_ios_touch_mode = 2;
        } else {
            const char *tg = getenv("ZAN_GUI_TOUCH_GAME");
            g_ios_touch_mode = (tg && strcmp(tg, "1") == 0) ? 1 : 0;
        }
    }
    return g_ios_touch_mode;
}

static int ios_touch_slot_find_or_alloc_locked(zan_id_t touch, int alloc_if_missing) {
    int free_idx = -1;
    for (int i = 0; i < ZAN_IOS_MAX_TOUCHES; ++i) {
        if (g_ios_touch_slots[i] == touch) return i;
        if (free_idx < 0 && g_ios_touch_slots[i] == NULL) free_idx = i;
    }
    if (alloc_if_missing && free_idx >= 0) {
        g_ios_touch_slots[free_idx] = touch;
        return free_idx;
    }
    return -1;
}

static void zan_ios_touch_cancel_all(void) {
    pthread_mutex_lock(&g_iq_lock);
    ios_fling_cancel_locked();
    g_ios_touch_down = 0;
    for (int i = 0; i < ZAN_IOS_MAX_TOUCHES; ++i) g_ios_touch_slots[i] = NULL;
    if (ios_touch_mode_get() == 2) {
        iq_push_locked(18, 0, 0, -1, 0, 0, 0);
    }
    pthread_mutex_unlock(&g_iq_lock);
}

EXPORT void zan_gui_set_touch_mode(i32 mode) {
    int next = mode < 0 ? 0 : (mode > 2 ? 2 : (int)mode);
    pthread_mutex_lock(&g_iq_lock);
    int cur = ios_touch_mode_get();
    if (cur != next) {
        ios_fling_cancel_locked();
        g_ios_touch_down = 0;
        for (int i = 0; i < ZAN_IOS_MAX_TOUCHES; ++i) g_ios_touch_slots[i] = NULL;
        if (cur == 2) iq_push_locked(18, 0, 0, -1, 0, 0, 0);
        g_ios_touch_mode = next;
    }
    pthread_mutex_unlock(&g_iq_lock);
}

static void zan_ios_handle_touch(zan_id_t view, zan_id_t touches, int action) {
    if (!touches) return;
    zan_sel_t sel_scale = g_bridge.sel_registerName("contentScaleFactor");
    zan_msg_dbl0_fn fn_scale = (zan_msg_dbl0_fn)g_bridge.objc_msgSend;
    double scale = fn_scale(view, sel_scale);
    if (scale < 1.0) scale = 1.0;

    zan_sel_t sel_loc = g_bridge.sel_registerName("locationInView:");
    zan_msg_loc_fn fn_loc = (zan_msg_loc_fn)g_bridge.objc_msgSend;

    if (ios_touch_mode_get() == 2) {
        zan_sel_t sel_all = g_bridge.sel_registerName("allObjects");
        zan_sel_t sel_count = g_bridge.sel_registerName("count");
        zan_sel_t sel_obj_at = g_bridge.sel_registerName("objectAtIndex:");
        typedef uintptr_t (*zan_msg_uint0_fn)(zan_id_t, zan_sel_t);
        typedef zan_id_t (*zan_msg_obj_at_fn)(zan_id_t, zan_sel_t, uintptr_t);

        zan_id_t arr = zan_send0(touches, sel_all);
        if (!arr) return;
        uintptr_t n = ((zan_msg_uint0_fn)g_bridge.objc_msgSend)(arr, sel_count);
        int kind = 16;
        if (action == 0) kind = 15;
        else if (action == 1) kind = 16;
        else if (action == 2) kind = 17;
        else if (action == 3) kind = 18;
        else return;

        pthread_mutex_lock(&g_iq_lock);
        ios_fling_cancel_locked();
        for (uintptr_t i = 0; i < n; ++i) {
            zan_id_t touch = ((zan_msg_obj_at_fn)g_bridge.objc_msgSend)(arr, sel_obj_at, i);
            if (!touch) continue;
            int pid = ios_touch_slot_find_or_alloc_locked(touch, action == 0 || action == 1);
            if (pid < 0) continue;
            zan_cg_point_t pt = fn_loc(touch, sel_loc, view);
            int x = (int)(pt.x * scale);
            int y = (int)(pt.y * scale);
            iq_push_locked(kind, x, y, pid, 0, 0, 0);
            if (action == 2 || action == 3) {
                g_ios_touch_slots[pid] = NULL;
            }
        }
        pthread_mutex_unlock(&g_iq_lock);
        return;
    }

    zan_sel_t sel_any = g_bridge.sel_registerName("anyObject");
    zan_id_t touch = zan_send0(touches, sel_any);
    if (!touch) return;
    zan_cg_point_t pt = fn_loc(touch, sel_loc, view);
    int x = (int)(pt.x * scale);
    int y = (int)(pt.y * scale);
    zan_ios_touch_action(action == 3 ? 2 : action, x, y);
}

static void zan_ios_touches_began(zan_id_t self, zan_sel_t _cmd, zan_id_t touches, zan_id_t event) {
    (void)_cmd; (void)event;
    zan_ios_handle_touch(self, touches, 0);
}

static void zan_ios_touches_moved(zan_id_t self, zan_sel_t _cmd, zan_id_t touches, zan_id_t event) {
    (void)_cmd; (void)event;
    zan_ios_handle_touch(self, touches, 1);
}

static void zan_ios_touches_ended(zan_id_t self, zan_sel_t _cmd, zan_id_t touches, zan_id_t event) {
    (void)_cmd; (void)event;
    zan_ios_handle_touch(self, touches, 2);
}

static void zan_ios_touches_cancelled(zan_id_t self, zan_sel_t _cmd, zan_id_t touches, zan_id_t event) {
    (void)_cmd; (void)event;
    zan_ios_handle_touch(self, touches, 3);
}

#include "gui_runtime_ios_input.c"

static bool zan_ios_did_finish_launching(zan_id_t self, zan_sel_t _cmd, zan_id_t app, zan_id_t opts) {
    (void)self; (void)_cmd; (void)app; (void)opts;

    zan_class_t cls_screen = g_bridge.objc_getClass("UIScreen");
    zan_id_t screen = NULL;
    if (cls_screen) {
        zan_sel_t sel_main = g_bridge.sel_registerName("mainScreen");
        screen = zan_send0((zan_id_t)cls_screen, sel_main);
    }

    zan_cg_rect_t bounds = { {0.0, 0.0}, {390.0, 844.0} };
    double scale = 2.0;

    if (screen) {
        zan_sel_t sel_bounds = g_bridge.sel_registerName("bounds");
        zan_msg_rect0_fn fn_bounds = (zan_msg_rect0_fn)g_bridge.objc_msgSend;
        bounds = fn_bounds(screen, sel_bounds);

        zan_sel_t sel_scale = g_bridge.sel_registerName("scale");
        zan_msg_dbl0_fn fn_scale = (zan_msg_dbl0_fn)g_bridge.objc_msgSend;
        scale = fn_scale(screen, sel_scale);
    }

    if (scale < 1.0) scale = 2.0;
    if (!(bounds.size.width >= 100.0 && bounds.size.height >= 100.0)) {
        bounds.origin.x = 0;
        bounds.origin.y = 0;
        bounds.size.width = 390.0;
        bounds.size.height = 844.0;
    }

    g_iwin.dpi = (int)(96.0 * scale);
    g_iwin.width = (int)(bounds.size.width * scale);
    g_iwin.height = (int)(bounds.size.height * scale);

    zan_class_t cls_win = g_bridge.objc_getClass("UIWindow");
    zan_sel_t sel_alloc = g_bridge.sel_registerName("alloc");
    zan_sel_t sel_init_frame = g_bridge.sel_registerName("initWithFrame:");

    zan_id_t win_alloc = zan_send0((zan_id_t)cls_win, sel_alloc);
    zan_id_t win = zan_send_init_rect(win_alloc, sel_init_frame, bounds);

    zan_class_t cls_vc = g_bridge.objc_getClass("UIViewController");
    zan_sel_t sel_init = g_bridge.sel_registerName("init");
    zan_id_t vc_alloc = zan_send0((zan_id_t)cls_vc, sel_alloc);
    zan_id_t vc = zan_send0(vc_alloc, sel_init);

    zan_class_t cls_zanview = g_bridge.objc_getClass("ZanView");
    if (!cls_zanview) cls_zanview = g_bridge.objc_getClass("UIView");
    zan_id_t view_alloc = zan_send0((zan_id_t)cls_zanview, sel_alloc);
    zan_id_t view = zan_send_init_rect(view_alloc, sel_init_frame, bounds);

    zan_sel_t sel_set_scale = g_bridge.sel_registerName("setContentScaleFactor:");
    zan_send1_dbl(view, sel_set_scale, scale);

    zan_sel_t sel_layer = g_bridge.sel_registerName("layer");
    zan_id_t layer = zan_send0(view, sel_layer);
    if (layer) {
        zan_sel_t sel_set_contents_scale = g_bridge.sel_registerName("setContentsScale:");
        zan_send1_dbl(layer, sel_set_contents_scale, scale);
        zan_sel_t sel_set_opaque = g_bridge.sel_registerName("setOpaque:");
        zan_send1_bool(layer, sel_set_opaque, true);
        zan_sel_t sel_set_gravity = g_bridge.sel_registerName("setContentsGravity:");
        zan_class_t cls_str = g_bridge.objc_getClass("NSString");
        zan_sel_t sel_utf8 = g_bridge.sel_registerName("stringWithUTF8String:");
        zan_id_t grav = zan_send1_str((zan_id_t)cls_str, sel_utf8, "kCAGravityResize");
        zan_send1(layer, sel_set_gravity, grav);
    }

    zan_sel_t sel_set_multi = g_bridge.sel_registerName("setMultipleTouchEnabled:");
    zan_send1_bool(view, sel_set_multi, true);

    zan_sel_t sel_set_view = g_bridge.sel_registerName("setView:");
    zan_send1(vc, sel_set_view, view);

    zan_sel_t sel_set_root = g_bridge.sel_registerName("setRootViewController:");
    zan_send1(win, sel_set_root, vc);

    zan_sel_t sel_set_win = g_bridge.sel_registerName("setWindow:");
    zan_send1(self, sel_set_win, win);

    zan_sel_t sel_make_key = g_bridge.sel_registerName("makeKeyAndVisible");
    zan_send0(win, sel_make_key);

    g_iwin.ui_window = win;
    g_iwin.ui_controller = vc;
    g_iwin.ui_view = view;
    g_iwin.attached = 1;
    g_iwin.closed = 0;

    pthread_mutex_lock(&g_iq_lock);
    iq_push_locked(0, 0, 0, 0, 0, 0, 0);
    pthread_mutex_unlock(&g_iq_lock);

    return true;
}

static zan_id_t zan_ios_get_window(zan_id_t self, zan_sel_t _cmd) {
    (void)self; (void)_cmd;
    return g_iwin.ui_window;
}

static void zan_ios_set_window(zan_id_t self, zan_sel_t _cmd, zan_id_t win) {
    (void)self; (void)_cmd;
    g_iwin.ui_window = win;
}

static bool zan_ios_open_url(zan_id_t self, zan_sel_t _cmd, zan_id_t app, zan_id_t url, zan_id_t opts) {
    (void)self; (void)_cmd; (void)app; (void)url; (void)opts;
    return true;
}

static void zan_ios_register_classes(void) {
    zan_class_t cls_uiview = g_bridge.objc_getClass("UIView");
    if (cls_uiview && !g_bridge.objc_getClass("ZanView")) {
        zan_class_t cls_zanview = g_bridge.objc_allocateClassPair(cls_uiview, "ZanView", 0);
        if (cls_zanview) {
            g_bridge.class_addMethod(cls_zanview, g_bridge.sel_registerName("touchesBegan:withEvent:"), (zan_imp_t)zan_ios_touches_began, "v@:@@");
            g_bridge.class_addMethod(cls_zanview, g_bridge.sel_registerName("touchesMoved:withEvent:"), (zan_imp_t)zan_ios_touches_moved, "v@:@@");
            g_bridge.class_addMethod(cls_zanview, g_bridge.sel_registerName("touchesEnded:withEvent:"), (zan_imp_t)zan_ios_touches_ended, "v@:@@");
            g_bridge.class_addMethod(cls_zanview, g_bridge.sel_registerName("touchesCancelled:withEvent:"), (zan_imp_t)zan_ios_touches_cancelled, "v@:@@");
            g_bridge.objc_registerClassPair(cls_zanview);
        }
    }

    zan_class_t cls_uiresponder = g_bridge.objc_getClass("UIResponder");
    if (cls_uiresponder && !g_bridge.objc_getClass("ZanAppDelegate")) {
        zan_class_t cls_appdel = g_bridge.objc_allocateClassPair(cls_uiresponder, "ZanAppDelegate", 0);
        if (cls_appdel) {
            g_bridge.class_addMethod(cls_appdel, g_bridge.sel_registerName("application:didFinishLaunchingWithOptions:"), (zan_imp_t)zan_ios_did_finish_launching, "B@:@@");
            g_bridge.class_addMethod(cls_appdel, g_bridge.sel_registerName("window"), (zan_imp_t)zan_ios_get_window, "@@:");
            g_bridge.class_addMethod(cls_appdel, g_bridge.sel_registerName("setWindow:"), (zan_imp_t)zan_ios_set_window, "v@:@");
            g_bridge.class_addMethod(cls_appdel, g_bridge.sel_registerName("application:openURL:options:"), (zan_imp_t)zan_ios_open_url, "B@:@@@");
            g_bridge.class_addMethod(cls_appdel, g_bridge.sel_registerName("applicationWillResignActive:"), (zan_imp_t)zan_ios_input_resign, "v@:@");
            g_bridge.class_addMethod(cls_appdel, g_bridge.sel_registerName("applicationDidBecomeActive:"), (zan_imp_t)zan_ios_input_resume, "v@:@");
            g_bridge.class_addMethod(cls_appdel, g_bridge.sel_registerName("applicationWillTerminate:"), (zan_imp_t)zan_ios_input_terminate, "v@:@");
            g_bridge.objc_registerClassPair(cls_appdel);
        }
    }
}

extern int zan_user_main(int argc, char **argv) __attribute__((weak));

static int g_zan_argc = 0;
static char **g_zan_argv = NULL;

static void *zan_ios_worker_entry(void *arg) {
    (void)arg;
    while (!g_iwin.attached) {
        struct timespec ts = {0, 5 * 1000 * 1000};
        nanosleep(&ts, NULL);
    }
    struct timespec ts_wait = {0, 30 * 1000 * 1000};
    nanosleep(&ts_wait, NULL);
    if (zan_user_main) {
        zan_user_main(g_zan_argc, g_zan_argv);
    }
    return NULL;
}

int main(int argc, char **argv) {
    g_zan_argc = argc;
    g_zan_argv = argv;

    if (argv && argv[0]) {
        char exe_dir[1024];
        snprintf(exe_dir, sizeof(exe_dir), "%s", argv[0]);
        char *slash = strrchr(exe_dir, '/');
        if (slash) {
            *slash = '\0';
            chdir(exe_dir);
        }
    }

    zan_ios_init_bridge();
    zan_ios_register_classes();

    pthread_t tid;
    pthread_create(&tid, NULL, zan_ios_worker_entry, NULL);

    void *(*p_objc_autoreleasePoolPush)(void) = (void *(*)(void))dlsym(RTLD_DEFAULT, "objc_autoreleasePoolPush");
    void (*p_objc_autoreleasePoolPop)(void *) = (void (*)(void *))dlsym(RTLD_DEFAULT, "objc_autoreleasePoolPop");
    void *pool = p_objc_autoreleasePoolPush ? p_objc_autoreleasePoolPush() : NULL;

    zan_class_t cls_str = g_bridge.objc_getClass("NSString");
    zan_sel_t sel_utf8 = g_bridge.sel_registerName("stringWithUTF8String:");
    zan_id_t del_name = zan_send1_str((zan_id_t)cls_str, sel_utf8, "ZanAppDelegate");

    int ret = 0;
    if (p_UIApplicationMain) {
        ret = p_UIApplicationMain(argc, argv, NULL, del_name);
    }

    if (pool && p_objc_autoreleasePoolPop) {
        p_objc_autoreleasePoolPop(pool);
    }
    return ret;
}

EXPORT iptr zan_gui_create_window(const char *title, i32 width, i32 height) {
    (void)title; (void)width; (void)height;
    while (!g_iwin.attached) {
        struct timespec ts = {0, 5 * 1000 * 1000};
        nanosleep(&ts, NULL);
    }
    return ZAN_IOS_HWND;
}

EXPORT i32 zan_gui_show_window(iptr hwnd_val) { (void)hwnd_val; return 1; }
EXPORT i32 zan_gui_minimize(iptr hwnd_val) { (void)hwnd_val; return 1; }
EXPORT i32 zan_gui_toggle_maximize(iptr hwnd_val) { (void)hwnd_val; return 1; }

EXPORT i32 zan_gui_close_window(iptr hwnd_val) {
    (void)hwnd_val;
    zan_ios_input_shutdown();
    pthread_mutex_lock(&g_iq_lock);
    g_iwin.closed = 1;
    iq_push_locked(8, 0, 0, 0, 0, 0, 0);
    pthread_mutex_unlock(&g_iq_lock);
    return 0;
}

EXPORT i32 zan_gui_destroy_window(iptr hwnd_val) {
    (void)hwnd_val;
    zan_ios_input_shutdown();
    g_iwin.attached = 0;
    return 0;
}

EXPORT i32 zan_gui_is_maximized(iptr hwnd_val) { (void)hwnd_val; return 1; }
EXPORT i32 zan_gui_window_visible(iptr hwnd_val) { (void)hwnd_val; return g_iwin.attached; }
EXPORT i32 zan_gui_window_focused(iptr hwnd_val) { (void)hwnd_val; return 1; }

EXPORT double zan_gui_refresh_rate(iptr hwnd_val) {
    (void)hwnd_val;
    if (!g_bridge.initialized) zan_ios_init_bridge();
    if (g_bridge.objc_getClass && g_bridge.sel_registerName && g_bridge.objc_msgSend) {
        zan_class_t cls_screen = g_bridge.objc_getClass("UIScreen");
        if (cls_screen) {
            typedef zan_id_t (*zan_msg_id0_fn)(zan_id_t, zan_sel_t);
            typedef intptr_t (*zan_msg_int0_fn)(zan_id_t, zan_sel_t);
            zan_id_t screen = ((zan_msg_id0_fn)g_bridge.objc_msgSend)(
                (zan_id_t)cls_screen, g_bridge.sel_registerName("mainScreen"));
            if (screen) {
                zan_sel_t sel_fps = g_bridge.sel_registerName("maximumFramesPerSecond");
                zan_sel_t sel_resp = g_bridge.sel_registerName("respondsToSelector:");
                if (((zan_msg_bool1_fn)g_bridge.objc_msgSend)(screen, sel_resp, (zan_id_t)sel_fps)) {
                    intptr_t fps = ((zan_msg_int0_fn)g_bridge.objc_msgSend)(screen, sel_fps);
                    if (fps > 1 && fps <= 1000) return (double)fps;
                }
            }
        }
    }
    return 60.0;
}
EXPORT i32 zan_gui_titlebar_height(void) { return 0; }
EXPORT i32 zan_gui_caption_button_width(void) { return 0; }
EXPORT i32 zan_gui_set_caption_buttons(iptr h, i32 n) { (void)h; (void)n; return 0; }

typedef struct {
    double top;
    double left;
    double bottom;
    double right;
} zan_ui_edge_insets_t;

EXPORT i32 zan_gui_safe_area_top(void) {
    if (!g_bridge.initialized) zan_ios_init_bridge();
    double scale = (double)g_iwin.dpi / 96.0;
    if (scale < 1.0) scale = 2.0;

    if (g_iwin.ui_view && g_bridge.objc_msgSend && g_bridge.sel_registerName) {
        zan_sel_t sel_insets = g_bridge.sel_registerName("safeAreaInsets");
        zan_sel_t sel_resp = g_bridge.sel_registerName("respondsToSelector:");
        zan_msg_bool1_fn fn_resp = (zan_msg_bool1_fn)g_bridge.objc_msgSend;
        if (fn_resp(g_iwin.ui_view, sel_resp, (zan_id_t)sel_insets)) {
            typedef zan_ui_edge_insets_t (*zan_msg_insets0_fn)(zan_id_t, zan_sel_t);
            zan_msg_insets0_fn fn_insets = (zan_msg_insets0_fn)g_bridge.objc_msgSend;
            zan_ui_edge_insets_t insets = fn_insets(g_iwin.ui_view, sel_insets);
            if (insets.top > 0.0) {
                return (i32)ceil(insets.top * scale);
            }
        }
    }
    /* Fallback on modern iPhone screens: Notch/Dynamic Island is >= 44pt */
    if (g_iwin.height >= 800) {
        return (i32)ceil(44.0 * scale);
    }
    return (i32)ceil(20.0 * scale);
}

EXPORT i32 zan_gui_safe_area_bottom(void) {
    if (!g_bridge.initialized) zan_ios_init_bridge();
    double scale = (double)g_iwin.dpi / 96.0;
    if (scale < 1.0) scale = 2.0;

    if (g_iwin.ui_view && g_bridge.objc_msgSend && g_bridge.sel_registerName) {
        zan_sel_t sel_insets = g_bridge.sel_registerName("safeAreaInsets");
        zan_sel_t sel_resp = g_bridge.sel_registerName("respondsToSelector:");
        zan_msg_bool1_fn fn_resp = (zan_msg_bool1_fn)g_bridge.objc_msgSend;
        if (fn_resp(g_iwin.ui_view, sel_resp, (zan_id_t)sel_insets)) {
            typedef zan_ui_edge_insets_t (*zan_msg_insets0_fn)(zan_id_t, zan_sel_t);
            zan_msg_insets0_fn fn_insets = (zan_msg_insets0_fn)g_bridge.objc_msgSend;
            zan_ui_edge_insets_t insets = fn_insets(g_iwin.ui_view, sel_insets);
            if (insets.bottom > 0.0) {
                return (i32)ceil(insets.bottom * scale);
            }
        }
    }
    /* Fallback on modern iPhone screens: Home bar is ~34pt */
    if (g_iwin.height >= 800) {
        return (i32)ceil(34.0 * scale);
    }
    return 0;
}

EXPORT i32 zan_gui_safe_area_left(void) {
    if (!g_bridge.initialized) zan_ios_init_bridge();
    double scale = (double)g_iwin.dpi / 96.0;
    if (scale < 1.0) scale = 2.0;
    if (g_iwin.ui_view && g_bridge.objc_msgSend && g_bridge.sel_registerName) {
        zan_sel_t sel_insets = g_bridge.sel_registerName("safeAreaInsets");
        zan_sel_t sel_resp = g_bridge.sel_registerName("respondsToSelector:");
        zan_msg_bool1_fn fn_resp = (zan_msg_bool1_fn)g_bridge.objc_msgSend;
        if (fn_resp(g_iwin.ui_view, sel_resp, (zan_id_t)sel_insets)) {
            typedef zan_ui_edge_insets_t (*zan_msg_insets0_fn)(zan_id_t, zan_sel_t);
            zan_msg_insets0_fn fn_insets = (zan_msg_insets0_fn)g_bridge.objc_msgSend;
            zan_ui_edge_insets_t insets = fn_insets(g_iwin.ui_view, sel_insets);
            if (insets.left > 0.0) return (i32)ceil(insets.left * scale);
        }
    }
    return 0;
}

EXPORT i32 zan_gui_safe_area_right(void) {
    if (!g_bridge.initialized) zan_ios_init_bridge();
    double scale = (double)g_iwin.dpi / 96.0;
    if (scale < 1.0) scale = 2.0;
    if (g_iwin.ui_view && g_bridge.objc_msgSend && g_bridge.sel_registerName) {
        zan_sel_t sel_insets = g_bridge.sel_registerName("safeAreaInsets");
        zan_sel_t sel_resp = g_bridge.sel_registerName("respondsToSelector:");
        zan_msg_bool1_fn fn_resp = (zan_msg_bool1_fn)g_bridge.objc_msgSend;
        if (fn_resp(g_iwin.ui_view, sel_resp, (zan_id_t)sel_insets)) {
            typedef zan_ui_edge_insets_t (*zan_msg_insets0_fn)(zan_id_t, zan_sel_t);
            zan_msg_insets0_fn fn_insets = (zan_msg_insets0_fn)g_bridge.objc_msgSend;
            zan_ui_edge_insets_t insets = fn_insets(g_iwin.ui_view, sel_insets);
            if (insets.right > 0.0) return (i32)ceil(insets.right * scale);
        }
    }
    return 0;
}

EXPORT void zan_gui_ios_set_keyboard_height(i32 height) {
    if (height >= 0) g_ios_keyboard_height = (int)height;
}

EXPORT i32 zan_gui_keyboard_height(void) {
    return g_ios_keyboard_height;
}

EXPORT i32 zan_gui_haptic_feedback(i32 type) {
    if (!g_bridge.initialized) zan_ios_init_bridge();
    if (!g_bridge.objc_getClass || !g_bridge.sel_registerName || !g_bridge.objc_msgSend) return 0;
    zan_class_t cls_impact = g_bridge.objc_getClass("UIImpactFeedbackGenerator");
    if (cls_impact) {
        zan_sel_t sel_alloc = g_bridge.sel_registerName("alloc");
        zan_sel_t sel_style = g_bridge.sel_registerName("initWithStyle:");
        zan_sel_t sel_prepare = g_bridge.sel_registerName("prepare");
        zan_sel_t sel_occurred = g_bridge.sel_registerName("impactOccurred");
        typedef zan_id_t (*zan_msg_alloc_fn)(zan_id_t, zan_sel_t);
        typedef zan_id_t (*zan_msg_style_fn)(zan_id_t, zan_sel_t, long);
        zan_msg_alloc_fn fn_alloc = (zan_msg_alloc_fn)g_bridge.objc_msgSend;
        zan_msg_style_fn fn_style = (zan_msg_style_fn)g_bridge.objc_msgSend;
        zan_id_t raw = fn_alloc((zan_id_t)cls_impact, sel_alloc);
        long style = (type == 0) ? 0 : (type == 1 ? 1 : 2);
        zan_id_t gen = fn_style(raw, sel_style, style);
        if (gen) {
            ((zan_msg0_fn)g_bridge.objc_msgSend)(gen, sel_prepare);
            ((zan_msg0_fn)g_bridge.objc_msgSend)(gen, sel_occurred);
        }
    }
    return 0;
}

static float g_sensor_accel[3] = { 0.0f, 9.8f, 0.0f };
static float g_sensor_gyro[3]  = { 0.0f, 0.0f, 0.0f };
static float g_sensor_compass  = 0.0f;

EXPORT i32 zan_gui_sensor_get(i32 sensor_type, float *out_x, float *out_y, float *out_z) {
    if (!out_x || !out_y || !out_z) return -1;
    if (sensor_type == 1) {
        *out_x = g_sensor_accel[0]; *out_y = g_sensor_accel[1]; *out_z = g_sensor_accel[2];
        return 0;
    } else if (sensor_type == 2) {
        *out_x = g_sensor_gyro[0]; *out_y = g_sensor_gyro[1]; *out_z = g_sensor_gyro[2];
        return 0;
    } else if (sensor_type == 3) {
        *out_x = g_sensor_compass; *out_y = 0.0f; *out_z = 0.0f;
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
static char g_dev_model[64] = "iPhone15,2";
static char g_dev_manufacturer[64] = "Apple";
static char g_dev_platform[32] = "iOS";
static char g_dev_os_version[32] = "17.4";
static int  g_dev_is_foldable = 0;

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
static int g_bio_type = 2; /* 2: Face (iOS Face ID) */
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
EXPORT i32 zan_gui_center_window(iptr hwnd_val) { (void)hwnd_val; return 1; }
EXPORT i32 zan_gui_set_topmost(iptr h, i32 on) { (void)h; (void)on; return 0; }
EXPORT i32 zan_gui_set_title(iptr h, const char *t) { (void)h; (void)t; return 0; }
EXPORT i32 zan_gui_set_cursor(i32 cursor_type) { (void)cursor_type; return 0; }
EXPORT void zan_gui_set_cursor_visible(i32 visible) { (void)visible; }
EXPORT i32 zan_gui_is_cursor_visible(void) { return 1; }
EXPORT void zan_gui_set_pointer_lock(iptr h, i32 locked) { (void)h; (void)locked; }
EXPORT i32 zan_gui_is_pointer_lock(iptr h) { (void)h; return 0; }
EXPORT void zan_gui_consume_mouse_delta(iptr h) { (void)h; }
EXPORT double zan_gui_mouse_delta_x(void) { return 0.0; }
EXPORT double zan_gui_mouse_delta_y(void) { return 0.0; }

EXPORT i32 zan_gui_poll_event(void) {
    memset(g_pending_event, 0, sizeof(g_pending_event));
    if (iq_pop()) return 0;
    return g_iwin.closed ? -1 : 1;
}

EXPORT i32 zan_gui_wait_event(void) {
    memset(g_pending_event, 0, sizeof(g_pending_event));
    pthread_mutex_lock(&g_iq_lock);
    while (g_iq_head == g_iq_tail) {
        if (g_iwin.closed) {
            pthread_mutex_unlock(&g_iq_lock);
            return -1;
        }
        pthread_cond_wait(&g_iq_cond, &g_iq_lock);
    }
    zan_iev_t *z = &g_iq[g_iq_head];
    for (int i = 0; i < 8; i++) g_pending_event[i] = z->e[i];
    g_event_win = z->win;
    g_iq_head = (g_iq_head + 1) % g_iq_capacity;
    g_ev_seq++;
    pthread_mutex_unlock(&g_iq_lock);
    return 0;
}

EXPORT i32 zan_gui_wait_event_timeout(i32 ms) {
    memset(g_pending_event, 0, sizeof(g_pending_event));
    pthread_mutex_lock(&g_iq_lock);
    if (g_iq_head != g_iq_tail) {
        zan_iev_t *z = &g_iq[g_iq_head];
        for (int i = 0; i < 8; i++) g_pending_event[i] = z->e[i];
        g_event_win = z->win;
        g_iq_head = (g_iq_head + 1) % g_iq_capacity;
        g_ev_seq++;
        pthread_mutex_unlock(&g_iq_lock);
        return 0;
    }
    if (ms <= 0) {
        pthread_mutex_unlock(&g_iq_lock);
        return 1;
    }
    struct timespec now;
    clock_gettime(CLOCK_REALTIME, &now);
    now.tv_sec += ms / 1000;
    now.tv_nsec += (long)(ms % 1000) * 1000000L;
    if (now.tv_nsec >= 1000000000L) {
        now.tv_sec += 1;
        now.tv_nsec -= 1000000000L;
    }
    while (g_iq_head == g_iq_tail) {
        if (g_iwin.closed) {
            pthread_mutex_unlock(&g_iq_lock);
            return -1;
        }
        int rc = pthread_cond_timedwait(&g_iq_cond, &g_iq_lock, &now);
        if (rc != 0) break;
    }
    if (g_iq_head != g_iq_tail) {
        zan_iev_t *z = &g_iq[g_iq_head];
        for (int i = 0; i < 8; i++) g_pending_event[i] = z->e[i];
        g_event_win = z->win;
        g_iq_head = (g_iq_head + 1) % g_iq_capacity;
        g_ev_seq++;
        pthread_mutex_unlock(&g_iq_lock);
        return 0;
    }
    pthread_mutex_unlock(&g_iq_lock);
    return 1;
}

EXPORT i32 zan_gui_wake(void) {
    pthread_mutex_lock(&g_iq_lock);
    iq_push_locked(0, 0, 0, 0, 0, 0, 0);
    pthread_mutex_unlock(&g_iq_lock);
    return 0;
}

EXPORT i32 zan_gui_inject_event(
    iptr hwnd_val, i32 kind, i32 x, i32 y, i32 button, i32 keycode, i32 mods) {
    (void)hwnd_val;
    pthread_mutex_lock(&g_iq_lock);
    iq_push_locked((int)kind, (int)x, (int)y, (int)button, (int)keycode, (int)mods, 0);
    pthread_mutex_unlock(&g_iq_lock);
    return 0;
}

EXPORT i32 zan_gui_inject_pending(void) {
    pthread_mutex_lock(&g_iq_lock);
    int count = (g_iq_tail - g_iq_head + g_iq_capacity) % g_iq_capacity;
    pthread_mutex_unlock(&g_iq_lock);
    return count;
}

EXPORT i32 zan_gui_event_kind(void)    { return g_pending_event[0]; }
EXPORT i64 zan_gui_event_seq(void)     { return g_ev_seq; }
EXPORT i32 zan_gui_event_x(void)       { return g_pending_event[1]; }
EXPORT i32 zan_gui_event_y(void)       { return g_pending_event[2]; }
EXPORT i32 zan_gui_event_button(void)  { return g_pending_event[3]; }
EXPORT i32 zan_gui_event_keycode(void) { return g_pending_event[4]; }
EXPORT i32 zan_gui_event_mods(void)    { return g_pending_event[5]; }
EXPORT i32 zan_gui_event_flag(void)    { return g_pending_event[6]; }
EXPORT iptr zan_gui_event_hwnd(void)   { return g_event_win; }

EXPORT i32 zan_gui_window_width(void)  { return g_iwin.width > 0 ? g_iwin.width : 390; }
EXPORT i32 zan_gui_window_height(void) { return g_iwin.height > 0 ? g_iwin.height : 844; }
EXPORT i32 zan_gui_client_width(iptr hwnd_val)  { (void)hwnd_val; return zan_gui_window_width(); }
EXPORT i32 zan_gui_client_height(iptr hwnd_val) { (void)hwnd_val; return zan_gui_window_height(); }

EXPORT i32 zan_gui_get_dpi_scale(void) { return (i32)(g_iwin.dpi * 100 / 96); }

EXPORT i64 zan_gui_get_tick_ms(void) {
    return (i64)ios_tick_ms();
}

EXPORT void zan_gui_sleep_ms(i32 ms) {
    if (ms > 0) {
        struct timespec ts = { ms / 1000, (long)(ms % 1000) * 1000 * 1000 };
        nanosleep(&ts, NULL);
    }
}

typedef struct {
    zan_id_t layer;
    CGImageRef img;
} zan_present_ctx_t;

static void zan_ios_present_on_main(void *arg) {
    zan_present_ctx_t *ctx = (zan_present_ctx_t *)arg;
    if (ctx && ctx->layer && ctx->img) {
        zan_class_t cls_tx = g_bridge.objc_getClass("CATransaction");
        if (cls_tx) {
            zan_sel_t sel_begin = g_bridge.sel_registerName("begin");
            zan_sel_t sel_set_disable = g_bridge.sel_registerName("setDisableActions:");
            zan_sel_t sel_commit = g_bridge.sel_registerName("commit");
            zan_sel_t sel_flush = g_bridge.sel_registerName("flush");
            zan_send0((zan_id_t)cls_tx, sel_begin);
            zan_send1_bool((zan_id_t)cls_tx, sel_set_disable, true);
            zan_sel_t sel_set_contents = g_bridge.sel_registerName("setContents:");
            zan_send1(ctx->layer, sel_set_contents, (zan_id_t)ctx->img);
            zan_send0((zan_id_t)cls_tx, sel_commit);
            zan_send0((zan_id_t)cls_tx, sel_flush);
        } else {
            zan_sel_t sel_set_contents = g_bridge.sel_registerName("setContents:");
            zan_send1(ctx->layer, sel_set_contents, (zan_id_t)ctx->img);
        }
    }
}

static void zan_ios_do_present(zan_present_ctx_t *ctx) {
    if (p_pthread_main_np && p_pthread_main_np()) {
        zan_ios_present_on_main(ctx);
    } else if (p_dispatch_sync_f && p_dispatch_main_q) {
        p_dispatch_sync_f(p_dispatch_main_q, ctx, zan_ios_present_on_main);
    } else {
        zan_ios_present_on_main(ctx);
    }
}

/* ========================================================================= */
/* CoreText Native Font Rasterization on iOS (Full Unicode / CJK / Emoji)   */
/* ========================================================================= */
#include "gui_runtime_ios_font.c"

EXPORT void zan_gui_present_full(void) {}

EXPORT i32 zan_gui_present(iptr hwnd_val, i32 surface_id) {
    (void)hwnd_val;
    int sw = 0, sh = 0, stride = 0;
    uint32_t *pixels = zan_gui_internal_surface_data((int64_t)surface_id, &sw, &sh, &stride);
    if (!pixels || sw <= 0 || sh <= 0 || stride < sw) {
        return 1;
    }

    if (!p_CGColorSpaceCreateDeviceRGB || !p_CGDataProviderCreateWithData || !p_CGImageCreate) {
        return 0;
    }

    CGColorSpaceRef cs = p_CGColorSpaceCreateDeviceRGB();
    if (!cs) return 1;

    size_t bytes_per_row = (size_t)stride * sizeof(uint32_t);
    size_t total_bytes = bytes_per_row * (size_t)sh;

    /* Zero-copy 32-bit Little-Endian presentation:
     * In Apple CoreGraphics:
     * kCGBitmapByteOrder32Little | kCGImageAlphaNoneSkipFirst = (2 << 12) | 6.
     * Physically maps [B, G, R, X] in memory directly to Zan's 0xAARRGGBB in little-endian RAM.
     * Zero CPU memory copying, zero byte-swapping latency.
     */
    CGDataProviderRef provider = p_CGDataProviderCreateWithData(
        NULL, pixels, total_bytes, NULL);
    if (!provider) {
        p_CGColorSpaceRelease(cs);
        return 1;
    }

    uint32_t bitmap_info = (2 << 12) | 6; /* kCGBitmapByteOrder32Little | kCGImageAlphaNoneSkipFirst */
    CGImageRef img = p_CGImageCreate(
        (size_t)sw, (size_t)sh,
        8, 32, bytes_per_row,
        cs, bitmap_info, provider,
        NULL, false, 0
    );
    if (!img) {
        bitmap_info = (2 << 12) | 2; /* kCGBitmapByteOrder32Little | kCGImageAlphaPremultipliedFirst */
        img = p_CGImageCreate(
            (size_t)sw, (size_t)sh,
            8, 32, bytes_per_row,
            cs, bitmap_info, provider,
            NULL, false, 0
        );
    }

    if (img) {
        zan_sel_t sel_layer = g_bridge.sel_registerName("layer");
        zan_id_t layer = zan_send0(g_iwin.ui_view, sel_layer);
        if (layer) {
            zan_present_ctx_t ctx = { layer, img };
            zan_ios_do_present(&ctx);
        }
        p_CGImageRelease(img);
    }
    p_CGDataProviderRelease(provider);
    p_CGColorSpaceRelease(cs);
    return 0;
}

EXPORT i32 zan_gui_present_dirty_add(i32 x, i32 y, i32 w, i32 h) {
    (void)x; (void)y; (void)w; (void)h;
    return 0;
}

EXPORT int zan_gui_drop_pending(void) { return 0; }
EXPORT const char *zan_gui_drop_take(void) { return ""; }

EXPORT i32 zan_gui_enable_glass(iptr hwnd_val, i32 tint_argb) { (void)hwnd_val; (void)tint_argb; return 0; }
EXPORT i32 zan_gui_disable_glass(iptr hwnd_val) { (void)hwnd_val; return 0; }
EXPORT i32 zan_gui_set_opacity(iptr hwnd_val, i32 percent) { (void)hwnd_val; (void)percent; return 0; }

static char g_ios_clipboard_buf[2048] = {0};
static pthread_mutex_t g_ios_clip_lock = PTHREAD_MUTEX_INITIALIZER;

EXPORT i32 zan_gui_set_clipboard(const char *utf8) {
    if (!utf8) return 1;
    pthread_mutex_lock(&g_ios_clip_lock);
    strncpy(g_ios_clipboard_buf, utf8, sizeof(g_ios_clipboard_buf) - 1);
    g_ios_clipboard_buf[sizeof(g_ios_clipboard_buf) - 1] = '\0';

    /* 若 UIKit 桥接就绪，尝试写入 UIPasteboard.generalPasteboard */
    if (g_bridge.initialized && g_bridge.objc_getClass && g_bridge.objc_msgSend && g_bridge.sel_registerName) {
        zan_class_t cls_pb = g_bridge.objc_getClass("UIPasteboard");
        zan_sel_t sel_gen = g_bridge.sel_registerName("generalPasteboard");
        zan_sel_t sel_set_str = g_bridge.sel_registerName("setString:");
        zan_class_t cls_nsstr = g_bridge.objc_getClass("NSString");
        zan_sel_t sel_str_utf8 = g_bridge.sel_registerName("stringWithUTF8String:");

        if (cls_pb && sel_gen && sel_set_str && cls_nsstr && sel_str_utf8) {
            zan_msg0_fn fn_gen = (zan_msg0_fn)g_bridge.objc_msgSend;
            zan_id_t pb = fn_gen((zan_id_t)cls_pb, sel_gen);
            zan_msg1_str_fn fn_str = (zan_msg1_str_fn)g_bridge.objc_msgSend;
            zan_id_t ns_text = fn_str((zan_id_t)cls_nsstr, sel_str_utf8, utf8);
            if (pb && ns_text) {
                zan_msg1_fn fn_set = (zan_msg1_fn)g_bridge.objc_msgSend;
                fn_set(pb, sel_set_str, ns_text);
            }
        }
    }
    pthread_mutex_unlock(&g_ios_clip_lock);
    return 0;
}

EXPORT const char *zan_gui_get_clipboard(void) {
    pthread_mutex_lock(&g_ios_clip_lock);
    /* 若 UIKit 桥接就绪，尝试从 UIPasteboard.generalPasteboard 读取最新字符串 */
    if (g_bridge.initialized && g_bridge.objc_getClass && g_bridge.objc_msgSend && g_bridge.sel_registerName) {
        zan_class_t cls_pb = g_bridge.objc_getClass("UIPasteboard");
        zan_sel_t sel_gen = g_bridge.sel_registerName("generalPasteboard");
        zan_sel_t sel_get_str = g_bridge.sel_registerName("string");
        zan_sel_t sel_utf8 = g_bridge.sel_registerName("UTF8String");

        if (cls_pb && sel_gen && sel_get_str && sel_utf8) {
            zan_msg0_fn fn_gen = (zan_msg0_fn)g_bridge.objc_msgSend;
            zan_id_t pb = fn_gen((zan_id_t)cls_pb, sel_gen);
            if (pb) {
                zan_msg0_fn fn_str = (zan_msg0_fn)g_bridge.objc_msgSend;
                zan_id_t ns_text = fn_str(pb, sel_get_str);
                if (ns_text) {
                    typedef const char *(*zan_msg_utf8_fn)(zan_id_t, zan_sel_t);
                    zan_msg_utf8_fn fn_utf8 = (zan_msg_utf8_fn)g_bridge.objc_msgSend;
                    const char *s = fn_utf8(ns_text, sel_utf8);
                    if (s) {
                        strncpy(g_ios_clipboard_buf, s, sizeof(g_ios_clipboard_buf) - 1);
                        g_ios_clipboard_buf[sizeof(g_ios_clipboard_buf) - 1] = '\0';
                    }
                }
            }
        }
    }
    pthread_mutex_unlock(&g_ios_clip_lock);
    return g_ios_clipboard_buf;
}

EXPORT void zan_gui_internal_metal_drop_present(void) {}

__attribute__((weak)) void zan_ui_thread_set(void) {}
