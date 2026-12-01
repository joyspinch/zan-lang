/* Getting a GL 3 */

#include "gui_gl.h"

#include <stddef.h>
#include <string.h>

int zan_gl_api_load(zan_gl_api *api, void *(*getproc)(const char *name)) {
    struct { const char *name; size_t off; } table[] = {
#define E(field, sym) { sym, offsetof(zan_gl_api, field) }
        E(Enable, "glEnable"),
        E(Disable, "glDisable"),
        E(BlendFunc, "glBlendFunc"),
        E(BlendFuncSeparate, "glBlendFuncSeparate"),
        E(Viewport, "glViewport"),
        E(Scissor, "glScissor"),
        E(ClearColor, "glClearColor"),
        E(Clear, "glClear"),
        E(PixelStorei, "glPixelStorei"),
        E(Flush, "glFlush"),
        E(Finish, "glFinish"),
        E(GetError, "glGetError"),
        E(GetString, "glGetString"),
        E(DrawArrays, "glDrawArrays"),
        E(DrawElements, "glDrawElements"),
        E(DrawElementsInstanced, "glDrawElementsInstanced"),
        E(DepthFunc, "glDepthFunc"),
        E(ReadPixels, "glReadPixels"),
        E(CreateShader, "glCreateShader"),
        E(ShaderSource, "glShaderSource"),
        E(CompileShader, "glCompileShader"),
        E(GetShaderiv, "glGetShaderiv"),
        E(GetShaderInfoLog, "glGetShaderInfoLog"),
        E(DeleteShader, "glDeleteShader"),
        E(CreateProgram, "glCreateProgram"),
        E(AttachShader, "glAttachShader"),
        E(LinkProgram, "glLinkProgram"),
        E(GetProgramiv, "glGetProgramiv"),
        E(GetProgramInfoLog, "glGetProgramInfoLog"),
        E(UseProgram, "glUseProgram"),
        E(DeleteProgram, "glDeleteProgram"),
        E(GetUniformLocation, "glGetUniformLocation"),
        E(GetAttribLocation, "glGetAttribLocation"),
        E(Uniform1i, "glUniform1i"),
        E(Uniform2f, "glUniform2f"),
        E(Uniform3fv, "glUniform3fv"),
        E(Uniform4f, "glUniform4f"),
        E(UniformMatrix4fv, "glUniformMatrix4fv"),
        E(GenBuffers, "glGenBuffers"),
        E(DeleteBuffers, "glDeleteBuffers"),
        E(BindBuffer, "glBindBuffer"),
        E(BufferData, "glBufferData"),
        E(GenVertexArrays, "glGenVertexArrays"),
        E(DeleteVertexArrays, "glDeleteVertexArrays"),
        E(BindVertexArray, "glBindVertexArray"),
        E(EnableVertexAttribArray, "glEnableVertexAttribArray"),
        E(VertexAttribPointer, "glVertexAttribPointer"),
        E(VertexAttribDivisor, "glVertexAttribDivisor"),
        E(BufferSubData, "glBufferSubData"),
        E(GenTextures, "glGenTextures"),
        E(DeleteTextures, "glDeleteTextures"),
        E(BindTexture, "glBindTexture"),
        E(ActiveTexture, "glActiveTexture"),
        E(TexParameteri, "glTexParameteri"),
        E(TexImage2D, "glTexImage2D"),
        E(TexSubImage2D, "glTexSubImage2D"),
        E(GenFramebuffers, "glGenFramebuffers"),
        E(DeleteFramebuffers, "glDeleteFramebuffers"),
        E(BindFramebuffer, "glBindFramebuffer"),
        E(FramebufferTexture2D, "glFramebufferTexture2D"),
        E(GenRenderbuffers, "glGenRenderbuffers"),
        E(DeleteRenderbuffers, "glDeleteRenderbuffers"),
        E(BindRenderbuffer, "glBindRenderbuffer"),
        E(RenderbufferStorage, "glRenderbufferStorage"),
        E(FramebufferRenderbuffer, "glFramebufferRenderbuffer"),
        E(CheckFramebufferStatus, "glCheckFramebufferStatus"),
        E(BlitFramebuffer, "glBlitFramebuffer"),
#undef E
    };
    memset(api, 0, sizeof(*api));
    for (size_t i = 0; i < sizeof(table) / sizeof(table[0]); i++) {
        void *fn = getproc(table[i].name);
        if (!fn) return 0;
        *(void **)((char *)api + table[i].off) = fn;
    }
    /* Optional / CAD-enhanced GL 3.3 + GLES 3.0 core symbols: graceful NULL on legacy drivers */
    struct { const char *name; size_t off; } opt_table[] = {
#define E(field, sym) { sym, offsetof(zan_gl_api, field) }
        E(DrawArraysInstanced, "glDrawArraysInstanced"),
        E(PolygonOffset, "glPolygonOffset"),
        E(DepthMask, "glDepthMask"),
        E(ColorMask, "glColorMask"),
        E(CullFace, "glCullFace"),
        E(FrontFace, "glFrontFace"),
        E(StencilFunc, "glStencilFunc"),
        E(StencilOp, "glStencilOp"),
        E(StencilMask, "glStencilMask"),
        E(ClearStencil, "glClearStencil"),
        E(RenderbufferStorageMultisample, "glRenderbufferStorageMultisample"),
        E(GetIntegerv, "glGetIntegerv"),
        E(Uniform1f, "glUniform1f"),
        E(Uniform4fv, "glUniform4fv"),
        E(InvalidateFramebuffer, "glInvalidateFramebuffer"),
#undef E
    };
    for (size_t i = 0; i < sizeof(opt_table) / sizeof(opt_table[0]); i++) {
        void *fn = getproc(opt_table[i].name);
        *(void **)((char *)api + opt_table[i].off) = fn;
    }
    return 1;
}

#ifdef _WIN32
/* Win32/WGL */
#include <windows.h>

#define WGL_CONTEXT_MAJOR_VERSION_ARB       0x2091
#define WGL_CONTEXT_MINOR_VERSION_ARB       0x2092
#define WGL_CONTEXT_PROFILE_MASK_ARB        0x9126
#define WGL_CONTEXT_CORE_PROFILE_BIT_ARB    0x00000001

typedef struct {
    HMODULE opengl32;
    HWND    wnd;
    HDC     dc;
    HDC     cur_dc;
    HGLRC   rc;
    int     pf;
    HGLRC (WINAPI *CreateContext)(HDC);
    BOOL  (WINAPI *DeleteContext)(HGLRC);
    BOOL  (WINAPI *MakeCurrent)(HDC, HGLRC);
    BOOL  (WINAPI *SwapBuffers_)(HDC);
    PROC  (WINAPI *GetProcAddress_)(LPCSTR);
    BOOL  (WINAPI *SwapIntervalEXT)(int);
} zan_gl_ctx;

typedef struct {
    HWND host, child;
    HDC  dc;
    int  w, h;
} zan_gl_present_win;
static zan_gl_present_win g_glpres[8];

static void *zan_gl_ctx_getproc(const char *name);
static zan_gl_ctx g_glctx;

static void *zan_gl_ctx_getproc(const char *name) {
    PROC p = g_glctx.GetProcAddress_ ? g_glctx.GetProcAddress_(name) : NULL;
    if (p) return (void *)p;
    return (void *)GetProcAddress(g_glctx.opengl32, name);
}

static void zan_gl_ctx_present_drop_all(void);

static void zan_gl_ctx_destroy(void) {
    zan_gl_ctx_present_drop_all();
    if (g_glctx.rc && g_glctx.MakeCurrent && g_glctx.DeleteContext) {
        g_glctx.MakeCurrent(NULL, NULL);
        g_glctx.DeleteContext(g_glctx.rc);
    }
    if (g_glctx.dc) ReleaseDC(g_glctx.wnd, g_glctx.dc);
    if (g_glctx.wnd) DestroyWindow(g_glctx.wnd);
    if (g_glctx.opengl32) FreeLibrary(g_glctx.opengl32);
    memset(&g_glctx, 0, sizeof(g_glctx));
}

static int zan_gl_ctx_create(void) {
    g_glctx.opengl32 = LoadLibraryA("opengl32.dll");
    if (!g_glctx.opengl32) return 0;
    g_glctx.CreateContext = (HGLRC (WINAPI *)(HDC))
        GetProcAddress(g_glctx.opengl32, "wglCreateContext");
    g_glctx.DeleteContext = (BOOL (WINAPI *)(HGLRC))
        GetProcAddress(g_glctx.opengl32, "wglDeleteContext");
    g_glctx.MakeCurrent = (BOOL (WINAPI *)(HDC, HGLRC))
        GetProcAddress(g_glctx.opengl32, "wglMakeCurrent");
    g_glctx.SwapBuffers_ = (BOOL (WINAPI *)(HDC))
        GetProcAddress(g_glctx.opengl32, "wglSwapBuffers");
    g_glctx.GetProcAddress_ = (PROC (WINAPI *)(LPCSTR))
        GetProcAddress(g_glctx.opengl32, "wglGetProcAddress");
    if (!g_glctx.CreateContext || !g_glctx.DeleteContext ||
        !g_glctx.MakeCurrent || !g_glctx.GetProcAddress_) {
        zan_gl_ctx_destroy();
        return 0;
    }

    WNDCLASSA wc;
    memset(&wc, 0, sizeof(wc));
    wc.lpfnWndProc = DefWindowProcA;
    wc.hInstance = GetModuleHandleA(NULL);
    wc.lpszClassName = "ZanGLBootstrap";
    RegisterClassA(&wc);
    g_glctx.wnd = CreateWindowA("ZanGLBootstrap", "", WS_OVERLAPPED,
                                0, 0, 8, 8, NULL, NULL, wc.hInstance, NULL);
    if (!g_glctx.wnd) { zan_gl_ctx_destroy(); return 0; }
    g_glctx.dc = GetDC(g_glctx.wnd);

    PIXELFORMATDESCRIPTOR pfd;
    memset(&pfd, 0, sizeof(pfd));
    pfd.nSize = sizeof(pfd);
    pfd.nVersion = 1;
    pfd.dwFlags = PFD_DRAW_TO_WINDOW | PFD_SUPPORT_OPENGL | PFD_DOUBLEBUFFER;
    pfd.iPixelType = PFD_TYPE_RGBA;
    pfd.cColorBits = 32;
    pfd.cAlphaBits = 8;
    int pf = ChoosePixelFormat(g_glctx.dc, &pfd);
    if (!pf || !SetPixelFormat(g_glctx.dc, pf, &pfd)) {
        zan_gl_ctx_destroy(); return 0;
    }
    g_glctx.pf = pf;

    HGLRC boot = g_glctx.CreateContext(g_glctx.dc);
    if (!boot) { zan_gl_ctx_destroy(); return 0; }
    g_glctx.MakeCurrent(g_glctx.dc, boot);

    HGLRC (WINAPI *create_attribs)(HDC, HGLRC, const int *) =
        (HGLRC (WINAPI *)(HDC, HGLRC, const int *))
            g_glctx.GetProcAddress_("wglCreateContextAttribsARB");
    if (create_attribs) {
        const int attribs[] = {
            WGL_CONTEXT_MAJOR_VERSION_ARB, 3,
            WGL_CONTEXT_MINOR_VERSION_ARB, 3,
            WGL_CONTEXT_PROFILE_MASK_ARB, WGL_CONTEXT_CORE_PROFILE_BIT_ARB,
            0
        };
        HGLRC core = create_attribs(g_glctx.dc, NULL, attribs);
        if (core) {
            g_glctx.MakeCurrent(NULL, NULL);
            g_glctx.DeleteContext(boot);
            g_glctx.rc = core;
            g_glctx.MakeCurrent(g_glctx.dc, core);
        }
    }
    if (!g_glctx.rc) {
        g_glctx.MakeCurrent(NULL, NULL);
        g_glctx.DeleteContext(boot);
        zan_gl_ctx_destroy();
        return 0;
    }
    g_glctx.cur_dc = g_glctx.dc;
    /* Frame pacing is owned by Win32Shell (DwmFlush / FrameCadence); disable
     * WGL SwapBuffers VSync busy-spin so NVIDIA/AMD/Intel drivers don't burn
     * 100% of a CPU core waiting for VBlank inside SwapBuffers. */
    g_glctx.SwapIntervalEXT = (BOOL (WINAPI *)(int))
        g_glctx.GetProcAddress_("wglSwapIntervalEXT");
    if (g_glctx.SwapIntervalEXT) g_glctx.SwapIntervalEXT(0);
    return 1;
}

static int zan_gl_ctx_make_current(void) {
    if (!g_glctx.MakeCurrent || !g_glctx.rc) return 0;
    if (g_glctx.cur_dc) return 1;
    if (!g_glctx.MakeCurrent(g_glctx.dc, g_glctx.rc)) return 0;
    g_glctx.cur_dc = g_glctx.dc;
    return 1;
}

static LRESULT CALLBACK zan_gl_present_proc(HWND h, UINT msg, WPARAM wp,
                                           LPARAM lp) {
    if (msg == WM_NCHITTEST) return HTTRANSPARENT;
    if (msg == WM_ERASEBKGND) return 1;
    return DefWindowProcA(h, msg, wp, lp);
}

static zan_gl_present_win *zan_gl_present_slot(HWND host) {
    int n = (int)(sizeof(g_glpres) / sizeof(g_glpres[0]));
    for (int i = 0; i < n; i++) if (g_glpres[i].host == host) return &g_glpres[i];
    for (int i = 0; i < n; i++) if (!g_glpres[i].host) return &g_glpres[i];
    return NULL;
}

static void zan_gl_ctx_present_drop(void *host) {
    zan_gl_present_win *p = NULL;
    int n = (int)(sizeof(g_glpres) / sizeof(g_glpres[0]));
    for (int i = 0; i < n; i++)
        if (g_glpres[i].host == (HWND)host) p = &g_glpres[i];
    if (!p) return;
    if (g_glctx.cur_dc == p->dc) {
        g_glctx.cur_dc = NULL;
        if (g_glctx.MakeCurrent) {
            if (g_glctx.dc && g_glctx.rc &&
                g_glctx.MakeCurrent(g_glctx.dc, g_glctx.rc)) {
                g_glctx.cur_dc = g_glctx.dc;
            } else {
                g_glctx.MakeCurrent(NULL, NULL);
            }
        }
    }
    if (p->dc) ReleaseDC(p->child, p->dc);
    if (p->child) DestroyWindow(p->child);
    memset(p, 0, sizeof(*p));
}

static void zan_gl_ctx_present_drop_all(void) {
    int n = (int)(sizeof(g_glpres) / sizeof(g_glpres[0]));
    for (int i = 0; i < n; i++)
        if (g_glpres[i].host) zan_gl_ctx_present_drop((void *)g_glpres[i].host);
}

static int zan_gl_ctx_present_begin(void *host, int w, int h) {
    HWND hw = (HWND)host;
    if (!hw || !g_glctx.rc || !g_glctx.pf || !g_glctx.SwapBuffers_) return 0;
    if (w <= 0 || h <= 0) return 0;
    zan_gl_present_win *p = zan_gl_present_slot(hw);
    if (!p) return 0;

    int created = 0;
    if (!p->child) {
        WNDCLASSA wc;
        memset(&wc, 0, sizeof(wc));
        wc.lpfnWndProc = zan_gl_present_proc;
        wc.hInstance = GetModuleHandleA(NULL);
        wc.lpszClassName = "ZanGLPresent";
        wc.style = CS_OWNDC;
        RegisterClassA(&wc);
        HWND child = CreateWindowExA(0, "ZanGLPresent", "",
                                     WS_CHILD | WS_VISIBLE | WS_CLIPSIBLINGS,
                                     0, 0, w, h, hw, NULL, wc.hInstance, NULL);
        if (!child) return 0;
        SetWindowPos(child, HWND_BOTTOM, 0, 0, 0, 0,
                     SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
        HDC dc = GetDC(child);
        PIXELFORMATDESCRIPTOR pfd;
        memset(&pfd, 0, sizeof(pfd));
        if (!dc || !DescribePixelFormat(dc, g_glctx.pf, sizeof(pfd), &pfd) ||
            !SetPixelFormat(dc, g_glctx.pf, &pfd)) {
            if (dc) ReleaseDC(child, dc);
            DestroyWindow(child);
            return 0;
        }
        p->host = hw; p->child = child; p->dc = dc; p->w = w; p->h = h;
        created = 1;
    } else if (p->w != w || p->h != h) {
        MoveWindow(p->child, 0, 0, w, h, FALSE);
        p->w = w; p->h = h;
    }
    /* Keep the OpenGL presenter behind native child hosts (WebView2/CEF/Gecko)
       that may be created after the first GL frame (CreateWindowEx appends new
       WS_CHILD windows at the bottom of Z-order). */
    if (GetWindow(p->child, GW_HWNDNEXT) != NULL) {
        SetWindowPos(p->child, HWND_BOTTOM, 0, 0, 0, 0,
                     SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
    }

    if (g_glctx.cur_dc != p->dc) {
        if (!g_glctx.MakeCurrent(p->dc, g_glctx.rc)) {
            g_glctx.cur_dc = NULL;
            zan_gl_ctx_present_drop(hw);
            return 0;
        }
        g_glctx.cur_dc = p->dc;
    }
    if (created && g_glctx.SwapIntervalEXT) g_glctx.SwapIntervalEXT(0);
    return 1;
}

static void zan_gl_ctx_present_end(void *host) {
    zan_gl_present_win *p = NULL;
    int n = (int)(sizeof(g_glpres) / sizeof(g_glpres[0]));
    for (int i = 0; i < n; i++)
        if (g_glpres[i].host == (HWND)host) p = &g_glpres[i];
    if (p && p->dc && g_glctx.SwapBuffers_) g_glctx.SwapBuffers_(p->dc);
}

#elif defined(__linux__) && !defined(__ANDROID__) && !defined(__OHOS__)
/* X11/GLX */
#include <dlfcn.h>
#include <X11/Xlib.h>

typedef void *GLXFBConfig_t;
typedef void *GLXContext_t;
typedef unsigned long GLXPbuffer_t;

#define GLX_RENDER_TYPE          0x8011
#define GLX_RGBA_BIT             0x00000001
#define GLX_DRAWABLE_TYPE        0x8010
#define GLX_PBUFFER_BIT          0x00000004
#define GLX_WINDOW_BIT           0x00000001
#define GLX_RED_SIZE             8
#define GLX_GREEN_SIZE           9
#define GLX_BLUE_SIZE            10
#define GLX_ALPHA_SIZE           11
#define GLX_DOUBLEBUFFER         5
#define GLX_PBUFFER_WIDTH        0x8041
#define GLX_PBUFFER_HEIGHT       0x8040
#define GLX_CONTEXT_MAJOR_VERSION_ARB 0x2091
#define GLX_CONTEXT_MINOR_VERSION_ARB 0x2092
#define GLX_CONTEXT_PROFILE_MASK_ARB  0x9126
#define GLX_CONTEXT_CORE_PROFILE_BIT_ARB 0x00000001

typedef struct {
    void *libgl;
    Display *dpy;
    int owns_dpy;
    GLXPbuffer_t pbuf;
    GLXPbuffer_t cur_drawable;
    GLXContext_t rc;
    GLXFBConfig_t cfg;
    int can_present;
    void *(*get_proc)(const char *);
    GLXFBConfig_t *(*choose_fbconfig)(Display *, int, const int *, int *);
    GLXPbuffer_t (*create_pbuffer)(Display *, GLXFBConfig_t, const int *);
    void (*destroy_pbuffer)(Display *, GLXPbuffer_t);
    GLXContext_t (*create_context_attribs)(Display *, GLXFBConfig_t,
                                           GLXContext_t, int, const int *);
    int (*make_context_current)(Display *, GLXPbuffer_t, GLXPbuffer_t,
                                GLXContext_t);
    void (*destroy_context)(Display *, GLXContext_t);
    XVisualInfo *(*get_visual)(Display *, GLXFBConfig_t);
    GLXPbuffer_t (*create_glxwindow)(Display *, GLXFBConfig_t, Window,
                                     const int *);
    void (*destroy_glxwindow)(Display *, GLXPbuffer_t);
    void (*swap_buffers)(Display *, GLXPbuffer_t);
    void (*swap_interval_ext)(Display *, GLXPbuffer_t, int);
    int  (*swap_interval_mesa)(unsigned int);
} zan_gl_ctx;

static zan_gl_ctx g_glctx;

typedef struct {
    Window       host, child;
    Colormap     cmap;
    GLXPbuffer_t glxwin;
    int          w, h;
} zan_gl_present_win;
static zan_gl_present_win g_glpres[8];

typedef void (*zan_anyfn)(void);
static zan_anyfn zan_gl_dlfn(void *lib, const char *name) {
    union { void *obj; zan_anyfn fn; } u;
    u.obj = dlsym(lib, name);
    return u.fn;
}

static void *zan_gl_ctx_getproc(const char *name) {
    void *p = NULL;
    if (g_glctx.get_proc) p = g_glctx.get_proc(name);
    if (!p) p = dlsym(g_glctx.libgl, name);
    return p;
}

static zan_anyfn zan_gl_glxfn(const char *name) {
    union { void *obj; zan_anyfn fn; } u;
    u.obj = zan_gl_ctx_getproc(name);
    return u.fn;
}

static void zan_gl_ctx_present_drop_all(void);

static void zan_gl_ctx_destroy(void) {
    zan_gl_ctx_present_drop_all();
    if (g_glctx.rc && g_glctx.make_context_current)
        g_glctx.make_context_current(g_glctx.dpy, 0, 0, NULL);
    if (g_glctx.rc && g_glctx.destroy_context)
        g_glctx.destroy_context(g_glctx.dpy, g_glctx.rc);
    if (g_glctx.pbuf && g_glctx.destroy_pbuffer)
        g_glctx.destroy_pbuffer(g_glctx.dpy, g_glctx.pbuf);
    if (g_glctx.dpy && g_glctx.owns_dpy) XCloseDisplay(g_glctx.dpy);
    if (g_glctx.libgl) dlclose(g_glctx.libgl);
    memset(&g_glctx, 0, sizeof(g_glctx));
}

static int zan_gl_ctx_create(void) {
    g_glctx.libgl = dlopen("libGL.so.1", RTLD_LAZY | RTLD_LOCAL);
    if (!g_glctx.libgl) g_glctx.libgl = dlopen("libGL.so", RTLD_LAZY | RTLD_LOCAL);
    if (!g_glctx.libgl) return 0;

    g_glctx.get_proc = (void *(*)(const char *))
        zan_gl_dlfn(g_glctx.libgl, "glXGetProcAddressARB");
    if (!g_glctx.get_proc) g_glctx.get_proc = (void *(*)(const char *))
        zan_gl_dlfn(g_glctx.libgl, "glXGetProcAddress");

#define ZGL_GLX(field, type, sym) g_glctx.field = (type)zan_gl_glxfn(sym)
    ZGL_GLX(choose_fbconfig,
            GLXFBConfig_t *(*)(Display *, int, const int *, int *),
            "glXChooseFBConfig");
    ZGL_GLX(create_pbuffer,
            GLXPbuffer_t (*)(Display *, GLXFBConfig_t, const int *),
            "glXCreatePbuffer");
    ZGL_GLX(destroy_pbuffer, void (*)(Display *, GLXPbuffer_t),
            "glXDestroyPbuffer");
    ZGL_GLX(create_context_attribs,
            GLXContext_t (*)(Display *, GLXFBConfig_t, GLXContext_t, int,
                             const int *),
            "glXCreateContextAttribsARB");
    ZGL_GLX(make_context_current,
            int (*)(Display *, GLXPbuffer_t, GLXPbuffer_t, GLXContext_t),
            "glXMakeContextCurrent");
    ZGL_GLX(destroy_context, void (*)(Display *, GLXContext_t),
            "glXDestroyContext");
    ZGL_GLX(get_visual, XVisualInfo *(*)(Display *, GLXFBConfig_t),
            "glXGetVisualFromFBConfig");
    ZGL_GLX(create_glxwindow,
            GLXPbuffer_t (*)(Display *, GLXFBConfig_t, Window, const int *),
            "glXCreateWindow");
    ZGL_GLX(destroy_glxwindow, void (*)(Display *, GLXPbuffer_t),
            "glXDestroyWindow");
    ZGL_GLX(swap_buffers, void (*)(Display *, GLXPbuffer_t),
            "glXSwapBuffers");
    ZGL_GLX(swap_interval_ext, void (*)(Display *, GLXPbuffer_t, int),
            "glXSwapIntervalEXT");
    ZGL_GLX(swap_interval_mesa, int (*)(unsigned int),
            "glXSwapIntervalMESA");
#undef ZGL_GLX
    if (!g_glctx.choose_fbconfig || !g_glctx.create_pbuffer ||
        !g_glctx.create_context_attribs || !g_glctx.make_context_current) {
        zan_gl_ctx_destroy();
        return 0;
    }

    g_glctx.dpy = g_display;
    if (!g_glctx.dpy) {
        g_glctx.dpy = XOpenDisplay(NULL);
        g_glctx.owns_dpy = 1;
    }
    if (!g_glctx.dpy) { zan_gl_ctx_destroy(); return 0; }

    const int present_attribs[] = {
        GLX_RENDER_TYPE,   GLX_RGBA_BIT,
        GLX_DRAWABLE_TYPE, GLX_PBUFFER_BIT | GLX_WINDOW_BIT,
        GLX_RED_SIZE, 8, GLX_GREEN_SIZE, 8, GLX_BLUE_SIZE, 8, GLX_ALPHA_SIZE, 8,
        GLX_DOUBLEBUFFER, 1,
        0
    };
    const int offscreen_attribs[] = {
        GLX_RENDER_TYPE,   GLX_RGBA_BIT,
        GLX_DRAWABLE_TYPE, GLX_PBUFFER_BIT,
        GLX_RED_SIZE, 8, GLX_GREEN_SIZE, 8, GLX_BLUE_SIZE, 8, GLX_ALPHA_SIZE, 8,
        GLX_DOUBLEBUFFER, 0,
        0
    };
    int n = 0;
    GLXFBConfig_t *cfgs = NULL;
    if (g_glctx.get_visual && g_glctx.create_glxwindow && g_glctx.swap_buffers) {
        cfgs = g_glctx.choose_fbconfig(g_glctx.dpy, DefaultScreen(g_glctx.dpy),
                                      present_attribs, &n);
        if (cfgs && n > 0) g_glctx.can_present = 1;
    }
    if (!g_glctx.can_present) {
        if (cfgs) XFree(cfgs);
        n = 0;
        cfgs = g_glctx.choose_fbconfig(g_glctx.dpy, DefaultScreen(g_glctx.dpy),
                                      offscreen_attribs, &n);
    }
    if (!cfgs || n <= 0) { zan_gl_ctx_destroy(); return 0; }
    g_glctx.cfg = cfgs[0];

    const int pb_attribs[] = {
        GLX_PBUFFER_WIDTH, 16, GLX_PBUFFER_HEIGHT, 16, 0
    };
    g_glctx.pbuf = g_glctx.create_pbuffer(g_glctx.dpy, cfgs[0], pb_attribs);
    const int ctx_attribs[] = {
        GLX_CONTEXT_MAJOR_VERSION_ARB, 3,
        GLX_CONTEXT_MINOR_VERSION_ARB, 3,
        GLX_CONTEXT_PROFILE_MASK_ARB, GLX_CONTEXT_CORE_PROFILE_BIT_ARB,
        0
    };
    g_glctx.rc = g_glctx.create_context_attribs(g_glctx.dpy, cfgs[0], NULL, 1,
                                                ctx_attribs);
    XFree(cfgs);
    if (!g_glctx.rc || !g_glctx.pbuf) { zan_gl_ctx_destroy(); return 0; }
    if (!g_glctx.make_context_current(g_glctx.dpy, g_glctx.pbuf, g_glctx.pbuf,
                                      g_glctx.rc)) {
        zan_gl_ctx_destroy();
        return 0;
    }
    g_glctx.cur_drawable = g_glctx.pbuf;
    if (g_glctx.swap_interval_mesa) g_glctx.swap_interval_mesa(0);
    return 1;
}

static int zan_gl_ctx_make_current(void) {
    if (g_glctx.cur_drawable) return 1;
    if (!g_glctx.make_context_current(g_glctx.dpy, g_glctx.pbuf, g_glctx.pbuf,
                                      g_glctx.rc)) return 0;
    g_glctx.cur_drawable = g_glctx.pbuf;
    return 1;
}

static zan_gl_present_win *zan_gl_present_find(Window host) {
    int n = (int)(sizeof(g_glpres) / sizeof(g_glpres[0]));
    for (int i = 0; i < n; i++) if (g_glpres[i].host == host) return &g_glpres[i];
    return NULL;
}

static void zan_gl_ctx_present_drop(void *host) {
    zan_gl_present_win *p = zan_gl_present_find((Window)(size_t)host);
    if (!p) return;
    if (g_glctx.cur_drawable == p->glxwin) {
        g_glctx.cur_drawable = 0;
        if (g_glctx.make_context_current(g_glctx.dpy, g_glctx.pbuf, g_glctx.pbuf,
                                         g_glctx.rc)) {
            g_glctx.cur_drawable = g_glctx.pbuf;
        } else {
            g_glctx.make_context_current(g_glctx.dpy, 0, 0, NULL);
        }
    }
    if (p->glxwin && g_glctx.destroy_glxwindow)
        g_glctx.destroy_glxwindow(g_glctx.dpy, p->glxwin);
    if (p->child) XDestroyWindow(g_glctx.dpy, p->child);
    if (p->cmap) XFreeColormap(g_glctx.dpy, p->cmap);
    memset(p, 0, sizeof(*p));
}

static int zan_gl_ctx_present_begin(void *host, int w, int h) {
    Window hw = (Window)(size_t)host;
    if (!hw || !g_glctx.rc || !g_glctx.can_present) return 0;
    if (w <= 0 || h <= 0) return 0;

    zan_gl_present_win *p = zan_gl_present_find(hw);
    if (!p) {
        int n = (int)(sizeof(g_glpres) / sizeof(g_glpres[0]));
        for (int i = 0; i < n && !p; i++) if (!g_glpres[i].host) p = &g_glpres[i];
        if (!p) return 0;

        XVisualInfo *vi = g_glctx.get_visual(g_glctx.dpy, g_glctx.cfg);
        if (!vi) return 0;
        Colormap cmap = XCreateColormap(g_glctx.dpy, hw, vi->visual, AllocNone);
        XSetWindowAttributes swa;
        memset(&swa, 0, sizeof(swa));
        swa.colormap = cmap;
        swa.border_pixel = 0;
        swa.event_mask = 0;
        Window child = XCreateWindow(g_glctx.dpy, hw, 0, 0,
                                     (unsigned)w, (unsigned)h, 0, vi->depth,
                                     InputOutput, vi->visual,
                                     CWColormap | CWBorderPixel | CWEventMask,
                                     &swa);
        XFree(vi);
        if (!child) { XFreeColormap(g_glctx.dpy, cmap); return 0; }
        GLXPbuffer_t glxwin = g_glctx.create_glxwindow(g_glctx.dpy, g_glctx.cfg,
                                                      child, NULL);
        if (!glxwin) {
            XDestroyWindow(g_glctx.dpy, child);
            XFreeColormap(g_glctx.dpy, cmap);
            return 0;
        }
        XMapWindow(g_glctx.dpy, child);
        if (g_glctx.swap_interval_ext)
            g_glctx.swap_interval_ext(g_glctx.dpy, glxwin, 0);
        p->host = hw; p->child = child; p->glxwin = glxwin; p->cmap = cmap;
        p->w = w; p->h = h;
    } else if (p->w != w || p->h != h) {
        XResizeWindow(g_glctx.dpy, p->child, (unsigned)w, (unsigned)h);
        p->w = w; p->h = h;
    }

    if (g_glctx.cur_drawable != p->glxwin) {
        if (!g_glctx.make_context_current(g_glctx.dpy, p->glxwin, p->glxwin,
                                         g_glctx.rc)) {
            g_glctx.cur_drawable = 0;
            zan_gl_ctx_present_drop(host);
            return 0;
        }
        g_glctx.cur_drawable = p->glxwin;
    }
    return 1;
}

static void zan_gl_ctx_present_drop_all(void) {
    int n = (int)(sizeof(g_glpres) / sizeof(g_glpres[0]));
    for (int i = 0; i < n; i++)
        if (g_glpres[i].host)
            zan_gl_ctx_present_drop((void *)(size_t)g_glpres[i].host);
}

static void zan_gl_ctx_present_end(void *host) {
    zan_gl_present_win *p = zan_gl_present_find((Window)(size_t)host);
    if (p && p->glxwin && g_glctx.swap_buffers)
        g_glctx.swap_buffers(g_glctx.dpy, p->glxwin);
}

#elif defined(__APPLE__)
/* macOS/CGL */
#include <dlfcn.h>

typedef void *CGLPixelFormatObj_t;
typedef void *CGLContextObj_t;

#define kCGLPFAOpenGLProfile     99
#define kCGLPFAAccelerated       73
#define kCGLPFAColorSize          8
#define kCGLPFAAlphaSize         11
#define kCGLOGLPVersion_GL4_Core 0x4100
#define kCGLOGLPVersion_3_2_Core 0x3200

typedef struct {
    void                *fw;
    CGLPixelFormatObj_t  pf;
    CGLContextObj_t      rc;
    int (*ChoosePixelFormat)(const int *, CGLPixelFormatObj_t *, int *);
    int (*DestroyPixelFormat)(CGLPixelFormatObj_t);
    int (*CreateContext)(CGLPixelFormatObj_t, CGLContextObj_t, CGLContextObj_t *);
    int (*DestroyContext)(CGLContextObj_t);
    int (*SetCurrentContext)(CGLContextObj_t);
} zan_gl_ctx;
static zan_gl_ctx g_glctx;

typedef void (*zan_anyfn)(void);
static zan_anyfn zan_gl_cglfn(const char *name) {
    union { void *obj; zan_anyfn fn; } u;
    u.obj = g_glctx.fw ? dlsym(g_glctx.fw, name) : NULL;
    return u.fn;
}

static void *zan_gl_ctx_getproc(const char *name) {
    return g_glctx.fw ? dlsym(g_glctx.fw, name) : NULL;
}

static int zan_gl_ctx_make_current(void) {
    if (!g_glctx.rc || !g_glctx.SetCurrentContext) return 0;
    return g_glctx.SetCurrentContext(g_glctx.rc) == 0;
}

static void zan_gl_ctx_destroy(void) {
    if (g_glctx.SetCurrentContext) g_glctx.SetCurrentContext(NULL);
    if (g_glctx.rc && g_glctx.DestroyContext) g_glctx.DestroyContext(g_glctx.rc);
    if (g_glctx.pf && g_glctx.DestroyPixelFormat)
        g_glctx.DestroyPixelFormat(g_glctx.pf);
    if (g_glctx.fw) dlclose(g_glctx.fw);
    memset(&g_glctx, 0, sizeof(g_glctx));
}

static int zan_gl_ctx_create(void) {
    g_glctx.fw = dlopen("/System/Library/Frameworks/OpenGL.framework/OpenGL",
                        RTLD_LAZY | RTLD_LOCAL);
    if (!g_glctx.fw) return 0;
#define ZGL_CGL(field, type, sym) g_glctx.field = (type)zan_gl_cglfn(sym)
    ZGL_CGL(ChoosePixelFormat,
            int (*)(const int *, CGLPixelFormatObj_t *, int *),
            "CGLChoosePixelFormat");
    ZGL_CGL(DestroyPixelFormat, int (*)(CGLPixelFormatObj_t),
            "CGLDestroyPixelFormat");
    ZGL_CGL(CreateContext,
            int (*)(CGLPixelFormatObj_t, CGLContextObj_t, CGLContextObj_t *),
            "CGLCreateContext");
    ZGL_CGL(DestroyContext, int (*)(CGLContextObj_t), "CGLDestroyContext");
    ZGL_CGL(SetCurrentContext, int (*)(CGLContextObj_t),
            "CGLSetCurrentContext");
#undef ZGL_CGL
    if (!g_glctx.ChoosePixelFormat || !g_glctx.CreateContext ||
        !g_glctx.SetCurrentContext) { zan_gl_ctx_destroy(); return 0; }

    const int profiles[] = { kCGLOGLPVersion_GL4_Core, kCGLOGLPVersion_3_2_Core };
    for (int i = 0; i < 2 && !g_glctx.pf; i++) {
        const int attribs[] = {
            kCGLPFAOpenGLProfile, profiles[i],
            kCGLPFAAccelerated,
            kCGLPFAColorSize, 32,
            kCGLPFAAlphaSize, 8,
            0
        };
        int npix = 0;
        CGLPixelFormatObj_t pf = NULL;
        if (g_glctx.ChoosePixelFormat(attribs, &pf, &npix) == 0 && pf && npix > 0)
            g_glctx.pf = pf;
        else if (pf && g_glctx.DestroyPixelFormat)
            g_glctx.DestroyPixelFormat(pf);
    }
    if (!g_glctx.pf) { zan_gl_ctx_destroy(); return 0; }

    if (g_glctx.CreateContext(g_glctx.pf, NULL, &g_glctx.rc) != 0 || !g_glctx.rc) {
        g_glctx.rc = NULL;
        zan_gl_ctx_destroy();
        return 0;
    }
    if (!zan_gl_ctx_make_current()) { zan_gl_ctx_destroy(); return 0; }
    return 1;
}

static int zan_gl_ctx_present_begin(void *host, int w, int h) {
    (void)host; (void)w; (void)h; return 0;
}
static void zan_gl_ctx_present_end(void *host) { (void)host; }
static void zan_gl_ctx_present_drop(void *host) { (void)host; }
static void zan_gl_ctx_present_drop_all(void) { }

#elif defined(__ANDROID__) || defined(__OHOS__) || defined(ZAN_USE_EGL)
/* EGL (Android / OpenHarmony / Linux EGL) */
#include <EGL/egl.h>
#include <EGL/eglext.h>
#include <dlfcn.h>
#include <stdlib.h>

#ifndef EGL_OPENGL_ES3_BIT_KHR
#define EGL_OPENGL_ES3_BIT_KHR 0x00000040
#endif

typedef struct {
    EGLDisplay dpy;
    EGLSurface surf;
    EGLSurface cur_surf;
    EGLContext ctx;
    EGLConfig  cfg;
    int        external;
    void      *libgles;
} zan_egl_ctx_t;

static zan_egl_ctx_t g_eglctx;

typedef struct {
    void      *host;
    EGLSurface surf;
    int        w;
    int        h;
} zan_egl_present_win;

static zan_egl_present_win g_eglpres[4];

static zan_egl_present_win *zan_egl_present_find(void *host) {
    if (!host) return NULL;
    int n = (int)(sizeof(g_eglpres) / sizeof(g_eglpres[0]));
    for (int i = 0; i < n; i++)
        if (g_eglpres[i].host == host) return &g_eglpres[i];
    return NULL;
}

static void *zan_gl_ctx_getproc(const char *name) {
    if (!name) return NULL;
    void *fn = (void *)eglGetProcAddress(name);
    if (fn) return fn;
    if (!g_eglctx.libgles) {
        g_eglctx.libgles = dlopen("libGLESv3.so", RTLD_NOW | RTLD_GLOBAL);
        if (!g_eglctx.libgles)
            g_eglctx.libgles = dlopen("libGLESv2.so", RTLD_NOW | RTLD_GLOBAL);
    }
    if (g_eglctx.libgles) {
        fn = dlsym(g_eglctx.libgles, name);
        if (fn) return fn;
    }
    return dlsym(RTLD_DEFAULT, name);
}

static int zan_gl_ctx_make_current(void) {
    if (!g_eglctx.dpy || !g_eglctx.ctx) return 0;
    EGLSurface target = (g_eglctx.cur_surf != EGL_NO_SURFACE)
        ? g_eglctx.cur_surf : g_eglctx.surf;
    if (target == EGL_NO_SURFACE) return 0;
    if (eglGetCurrentContext() == g_eglctx.ctx &&
        eglGetCurrentSurface(EGL_DRAW) == target &&
        eglGetCurrentSurface(EGL_READ) == target) {
        g_eglctx.cur_surf = target;
        return 1;
    }
    if (eglMakeCurrent(g_eglctx.dpy, target, target, g_eglctx.ctx) == EGL_TRUE) {
        g_eglctx.cur_surf = target;
        return 1;
    }
    if (target != g_eglctx.surf && g_eglctx.surf != EGL_NO_SURFACE &&
        eglMakeCurrent(g_eglctx.dpy, g_eglctx.surf, g_eglctx.surf, g_eglctx.ctx) == EGL_TRUE) {
        g_eglctx.cur_surf = g_eglctx.surf;
        return 1;
    }
    g_eglctx.cur_surf = EGL_NO_SURFACE;
    return 0;
}

static void zan_gl_ctx_present_drop(void *host);
static void zan_gl_ctx_present_drop_all(void);

static void zan_gl_ctx_destroy(void) {
    zan_gl_ctx_present_drop_all();
    if (g_eglctx.dpy && !g_eglctx.external) {
        eglMakeCurrent(g_eglctx.dpy, EGL_NO_SURFACE, EGL_NO_SURFACE, EGL_NO_CONTEXT);
        if (g_eglctx.surf != EGL_NO_SURFACE) eglDestroySurface(g_eglctx.dpy, g_eglctx.surf);
        if (g_eglctx.ctx != EGL_NO_CONTEXT) eglDestroyContext(g_eglctx.dpy, g_eglctx.ctx);
        eglTerminate(g_eglctx.dpy);
    }
    if (g_eglctx.libgles) {
        dlclose(g_eglctx.libgles);
        g_eglctx.libgles = NULL;
    }
    memset(&g_eglctx, 0, sizeof(g_eglctx));
}

static int zan_gl_ctx_create(void) {
    /* 1. 若当前环境已有活跃外部 EGL 状态，直接复用以零成本衔接主循环 */
    EGLDisplay cur_dpy = eglGetCurrentDisplay();
    EGLContext cur_ctx = eglGetCurrentContext();
    EGLSurface cur_surf = eglGetCurrentSurface(EGL_DRAW);
    if (cur_dpy != EGL_NO_DISPLAY && cur_ctx != EGL_NO_CONTEXT) {
        g_eglctx.dpy = cur_dpy;
        g_eglctx.ctx = cur_ctx;
        g_eglctx.surf = cur_surf;
        g_eglctx.cur_surf = cur_surf;
        g_eglctx.external = 1;
        return 1;
    }

    /* 2. 独立初始化 EGL 离屏上下文（兼容窗口直显表面） */
    g_eglctx.dpy = eglGetDisplay(EGL_DEFAULT_DISPLAY);
    if (g_eglctx.dpy == EGL_NO_DISPLAY || !eglInitialize(g_eglctx.dpy, NULL, NULL)) {
        zan_gl_ctx_destroy();
        return 0;
    }

    const EGLint cfg_attrs[] = {
        EGL_SURFACE_TYPE, EGL_PBUFFER_BIT | EGL_WINDOW_BIT,
        EGL_RENDERABLE_TYPE, EGL_OPENGL_ES3_BIT_KHR,
        EGL_RED_SIZE, 8, EGL_GREEN_SIZE, 8, EGL_BLUE_SIZE, 8, EGL_ALPHA_SIZE, 8,
        EGL_NONE
    };
    EGLint n = 0;
    if (!eglChooseConfig(g_eglctx.dpy, cfg_attrs, &g_eglctx.cfg, 1, &n) || n < 1) {
        const EGLint cfg_fallback_win[] = {
            EGL_SURFACE_TYPE, EGL_PBUFFER_BIT | EGL_WINDOW_BIT,
            EGL_RENDERABLE_TYPE, EGL_OPENGL_ES2_BIT,
            EGL_RED_SIZE, 8, EGL_GREEN_SIZE, 8, EGL_BLUE_SIZE, 8, EGL_ALPHA_SIZE, 8,
            EGL_NONE
        };
        if (!eglChooseConfig(g_eglctx.dpy, cfg_fallback_win, &g_eglctx.cfg, 1, &n) || n < 1) {
            const EGLint cfg_fallback[] = {
                EGL_SURFACE_TYPE, EGL_PBUFFER_BIT,
                EGL_RENDERABLE_TYPE, EGL_OPENGL_ES2_BIT,
                EGL_NONE
            };
            if (!eglChooseConfig(g_eglctx.dpy, cfg_fallback, &g_eglctx.cfg, 1, &n) || n < 1) {
                zan_gl_ctx_destroy();
                return 0;
            }
        }
    }

    const EGLint pbuf_attrs[] = {
        EGL_WIDTH, 1,
        EGL_HEIGHT, 1,
        EGL_NONE
    };
    g_eglctx.surf = eglCreatePbufferSurface(g_eglctx.dpy, g_eglctx.cfg, pbuf_attrs);
    if (g_eglctx.surf == EGL_NO_SURFACE) {
        zan_gl_ctx_destroy();
        return 0;
    }

    const EGLint ctx_attrs_v3[] = { EGL_CONTEXT_CLIENT_VERSION, 3, EGL_NONE };
    g_eglctx.ctx = eglCreateContext(g_eglctx.dpy, g_eglctx.cfg, EGL_NO_CONTEXT, ctx_attrs_v3);
    if (g_eglctx.ctx == EGL_NO_CONTEXT) {
        const EGLint ctx_attrs_v2[] = { EGL_CONTEXT_CLIENT_VERSION, 2, EGL_NONE };
        g_eglctx.ctx = eglCreateContext(g_eglctx.dpy, g_eglctx.cfg, EGL_NO_CONTEXT, ctx_attrs_v2);
    }
    if (g_eglctx.ctx == EGL_NO_CONTEXT) {
        zan_gl_ctx_destroy();
        return 0;
    }

    g_eglctx.cur_surf = g_eglctx.surf;
    if (!zan_gl_ctx_make_current()) {
        zan_gl_ctx_destroy();
        return 0;
    }
    return 1;
}

static void zan_gl_ctx_present_drop(void *host) {
    zan_egl_present_win *p = zan_egl_present_find(host);
    if (!p) return;
    if (g_eglctx.cur_surf == p->surf) {
        g_eglctx.cur_surf = EGL_NO_SURFACE;
        if (g_eglctx.dpy && g_eglctx.surf != EGL_NO_SURFACE && g_eglctx.ctx != EGL_NO_CONTEXT &&
            eglMakeCurrent(g_eglctx.dpy, g_eglctx.surf, g_eglctx.surf, g_eglctx.ctx) == EGL_TRUE) {
            g_eglctx.cur_surf = g_eglctx.surf;
        } else if (g_eglctx.dpy) {
            eglMakeCurrent(g_eglctx.dpy, EGL_NO_SURFACE, EGL_NO_SURFACE, EGL_NO_CONTEXT);
        }
    }
    if (g_eglctx.dpy && p->surf != EGL_NO_SURFACE)
        eglDestroySurface(g_eglctx.dpy, p->surf);
    memset(p, 0, sizeof(*p));
}

static void zan_gl_ctx_present_drop_all(void) {
    int n = (int)(sizeof(g_eglpres) / sizeof(g_eglpres[0]));
    for (int i = 0; i < n; i++)
        if (g_eglpres[i].host) zan_gl_ctx_present_drop(g_eglpres[i].host);
}

static int zan_gl_ctx_present_begin(void *host, int w, int h) {
    if (!host || !g_eglctx.dpy || !g_eglctx.ctx || w <= 0 || h <= 0) return 0;
    if (g_eglctx.external) return zan_gl_ctx_make_current();

    zan_egl_present_win *p = zan_egl_present_find(host);
    if (!p) {
        int n = (int)(sizeof(g_eglpres) / sizeof(g_eglpres[0]));
        for (int i = 0; i < n && !p; i++)
            if (!g_eglpres[i].host) p = &g_eglpres[i];
        if (!p) return 0;
        EGLSurface ws = eglCreateWindowSurface(
            g_eglctx.dpy, g_eglctx.cfg, (EGLNativeWindowType)(intptr_t)host, NULL);
        if (ws == EGL_NO_SURFACE) return 0;
        p->host = host;
        p->surf = ws;
        p->w = w;
        p->h = h;
    } else {
        p->w = w;
        p->h = h;
    }

    if (g_eglctx.cur_surf != p->surf ||
        eglGetCurrentContext() != g_eglctx.ctx ||
        eglGetCurrentSurface(EGL_DRAW) != p->surf) {
        if (eglMakeCurrent(g_eglctx.dpy, p->surf, p->surf, g_eglctx.ctx) != EGL_TRUE) {
            g_eglctx.cur_surf = EGL_NO_SURFACE;
            zan_gl_ctx_present_drop(host);
            return 0;
        }
        g_eglctx.cur_surf = p->surf;
#ifdef __ANDROID__
        /* Android uses AChoreographer for display pacing; disable blocking EGL VSync
         * so a slightly late swap does not drop straight to half/quarter refresh rate. */
        eglSwapInterval(g_eglctx.dpy, 0);
#endif
    }
    return 1;
}

static void zan_gl_ctx_present_end(void *host) {
    if (!g_eglctx.dpy) return;
    if (g_eglctx.external) {
        if (g_eglctx.surf != EGL_NO_SURFACE)
            eglSwapBuffers(g_eglctx.dpy, g_eglctx.surf);
        return;
    }
    zan_egl_present_win *p = zan_egl_present_find(host);
    if (p && p->surf != EGL_NO_SURFACE)
        eglSwapBuffers(g_eglctx.dpy, p->surf);
}

#elif defined(__EMSCRIPTEN__) || defined(__wasm__)
/* WebAssembly / WebGL 2.0 (GLES 3.0 Compatible) */
#if defined(__EMSCRIPTEN__)
#include <emscripten/html5.h>
#include <emscripten/emscripten.h>
#include <GLES3/gl3.h>

static EMSCRIPTEN_WEBGL_CONTEXT_HANDLE g_wasm_glctx = 0;

static int zan_gl_ctx_create(void) {
    if (g_wasm_glctx > 0) return 1;
    EmscriptenWebGLContextAttributes attr;
    emscripten_webgl_init_context_attributes(&attr);
    attr.majorVersion = 2;
    attr.minorVersion = 0;
    attr.alpha = 1;
    attr.depth = 1;
    attr.stencil = 0;
    attr.antialias = 1;
    attr.preserveDrawingBuffer = 1;
    g_wasm_glctx = emscripten_webgl_create_context("#canvas", &attr);
    if (g_wasm_glctx <= 0) {
        g_wasm_glctx = emscripten_webgl_create_context(NULL, &attr);
    }
    if (g_wasm_glctx <= 0) return 0;
    return emscripten_webgl_make_context_current(g_wasm_glctx) == EMSCRIPTEN_RESULT_SUCCESS;
}

static int zan_gl_ctx_make_current(void) {
    if (g_wasm_glctx <= 0) return 0;
    return emscripten_webgl_make_context_current(g_wasm_glctx) == EMSCRIPTEN_RESULT_SUCCESS;
}

static void zan_gl_ctx_destroy(void) {
    if (g_wasm_glctx > 0) {
        emscripten_webgl_destroy_context(g_wasm_glctx);
        g_wasm_glctx = 0;
    }
}

static void *zan_gl_ctx_getproc(const char *name) {
    return emscripten_webgl_get_proc_address(name);
}

static int zan_gl_ctx_present_begin(void *host, int w, int h) {
    (void)host; (void)w; (void)h;
    return zan_gl_ctx_make_current();
}
static void zan_gl_ctx_present_end(void *host) { (void)host; }
static void zan_gl_ctx_present_drop(void *host) { (void)host; }
static void zan_gl_ctx_present_drop_all(void) { }

#else
/* Raw WASI / non-emscripten wasm stub */
static int zan_gl_ctx_create(void) { return 0; }
static int zan_gl_ctx_make_current(void) { return 0; }
static void zan_gl_ctx_destroy(void) { }
static void *zan_gl_ctx_getproc(const char *name) { (void)name; return NULL; }
static int zan_gl_ctx_present_begin(void *host, int w, int h) { (void)host; (void)w; (void)h; return 0; }
static void zan_gl_ctx_present_end(void *host) { (void)host; }
static void zan_gl_ctx_present_drop(void *host) { (void)host; }
static void zan_gl_ctx_present_drop_all(void) { }
#endif

#else
static int zan_gl_ctx_create(void) { return 0; }
static int zan_gl_ctx_make_current(void) { return 0; }
static void zan_gl_ctx_destroy(void) { }
static void *zan_gl_ctx_getproc(const char *name) { (void)name; return NULL; }
static int zan_gl_ctx_present_begin(void *host, int w, int h) {
    (void)host; (void)w; (void)h; return 0;
}
static void zan_gl_ctx_present_end(void *host) { (void)host; }
static void zan_gl_ctx_present_drop(void *host) { (void)host; }
static void zan_gl_ctx_present_drop_all(void) { }
#endif
