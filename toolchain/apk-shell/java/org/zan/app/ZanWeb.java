package org.zan.app;

import android.app.Activity;
import android.graphics.Color;
import android.graphics.Rect;
import android.os.Looper;
import android.util.SparseArray;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.graphics.PixelFormat;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.WindowManager;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;


/**
 * Embedded-browser bridge backing Gui.Component.WebView's WebViewBackend on
 * Android: one android.webkit.WebView (the system engine, updated through
 * Play) per Zan handle. AndroidWebView registers zanGuiWebEvent on the
 * activity class loader. The APK needs only libmain.so.
 */
public class ZanWeb {
    private static final int EV_PAGE_STARTED = 1;   // s1 = url
    private static final int EV_PAGE_FINISHED = 2;  // s1 = url
    private static final int EV_TITLE = 3;          // s2 = title
    private static final int EV_ERROR = 5;          // s1 = url, i1 = code
    private static final int EV_HISTORY = 6;        // s1 = url, i1 = canBack, i2 = canFwd
    private static final int EV_REQUEST = 7;        // s1 = url
    private static final int EV_MSG = 9;            // s1 = handler, s2 = body
    private static final int EV_EVAL = 10;          // s1 = json result

    private static final SparseArray<WebView> VIEWS = new SparseArray<WebView>();
    private static final SparseArray<List<String>> SCRIPTS_START = new SparseArray<List<String>>();
    private static final SparseArray<List<String>> SCRIPTS_END = new SparseArray<List<String>>();
    private static final SparseArray<List<String>> HANDLERS = new SparseArray<List<String>>();

    private ZanWeb() {}

    private static native void zanGuiWebEvent(int id, int kind,
                                              String s1, String s2,
                                              int i1, int i2);

    private static WebView view(int id) { return VIEWS.get(id); }

    // ---- lifecycle -------------------------------------------------------

    public static WebView create(final Activity act, final int id) {
        FutureTask<WebView> task = new FutureTask<>(() -> {
            if (act.isFinishing() || act.isDestroyed() || view(id) != null) return null;
            WebView wv = new WebView(act);
            WebSettings s = wv.getSettings();
            s.setJavaScriptEnabled(true);
            s.setDomStorageEnabled(true);
            s.setMediaPlaybackRequiresUserGesture(false);
            wv.setBackgroundColor(Color.TRANSPARENT);
            wv.setWebViewClient(new ZanClient(id));
            wv.setWebChromeClient(new ZanChrome(id));
            wv.setVisibility(WebView.GONE);
            // NativeActivity takes over its Surface for EGL. A child of the decor
            // gets laid out but never drawn. Attach a real, non-modal app panel.
            WindowManager.LayoutParams lp = new WindowManager.LayoutParams(1, 1,
                WindowManager.LayoutParams.TYPE_APPLICATION_PANEL,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE |
                WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL |
                WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH |
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN |
                WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
                PixelFormat.TRANSLUCENT);
            lp.token = act.getWindow().getDecorView().getWindowToken();
            lp.gravity = Gravity.TOP | Gravity.LEFT;
            if (android.os.Build.VERSION.SDK_INT >= 30) lp.setFitInsetsTypes(0);
            wv.setOnTouchListener((v, event) -> {
                int flags = lp.flags;
                if (event.getActionMasked() == MotionEvent.ACTION_DOWN) {
                    lp.flags &= ~WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE;
                } else if (event.getActionMasked() == MotionEvent.ACTION_OUTSIDE) {
                    lp.flags |= WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE;
                }
                if (flags != lp.flags) act.getWindowManager().updateViewLayout(wv, lp);
                return false;
            });
            act.getWindowManager().addView(wv, lp);
            VIEWS.put(id, wv);
            return wv;
        });
        act.runOnUiThread(task);
        try {
            return task.get(5, TimeUnit.SECONDS);
        } catch (Exception failure) {
            if (failure instanceof InterruptedException) Thread.currentThread().interrupt();
            task.cancel(false);
            destroy(act, id);
            android.util.Log.e("ZanWeb", "Cannot create WebView", failure);
            return null;
        }
    }

    public static void destroy(final Activity act, final int id) {
        act.runOnUiThread(new Runnable() {
            public void run() {
                WebView wv = view(id);
                if (wv == null) { return; }
                if (wv.getParent() != null) act.getWindowManager().removeViewImmediate(wv);
                wv.destroy();
                VIEWS.remove(id);
                SCRIPTS_START.remove(id);
                SCRIPTS_END.remove(id);
                HANDLERS.remove(id);
            }
        });
    }

    // ---- geometry / visibility ------------------------------------------

    public static void frame(final Activity act, final int id,
                             final int x, final int y,
                             final int w, final int h) {
        act.runOnUiThread(new Runnable() {
            public void run() {
                WebView wv = view(id);
                if (wv == null) { return; }
                WindowManager.LayoutParams lp = (WindowManager.LayoutParams) wv.getLayoutParams();
                if (lp.width == w && lp.height == h && lp.x == x && lp.y == y) return;
                lp.width = Math.max(1, w);
                lp.height = Math.max(1, h);
                lp.x = x;
                lp.y = y;
                act.getWindowManager().updateViewLayout(wv, lp);
            }
        });
    }

    public static void visible(final Activity act, final int id, final int v) {
        act.runOnUiThread(new Runnable() {
            public void run() {
                WebView wv = view(id);
                if (wv != null) {
                    wv.setVisibility(v != 0 ? WebView.VISIBLE : WebView.GONE);
                }
            }
        });
    }

    /**
     * Partial-occlusion clip, "x,y,w,h;..." window-pixel rects ("" = fully
     * covered). The union's bounding box becomes the view's clip bounds in
     * view-local coordinates; an empty spec hides the view, matching the
     * macOS CAShapeLayer mask behavior.
     */
    public static void clip(final Activity act, final int id, final String spec) {
        act.runOnUiThread(new Runnable() {
            public void run() {
                WebView wv = view(id);
                if (wv == null) { return; }
                if (spec == null || spec.length() == 0) {
                    wv.setVisibility(WebView.GONE);
                    return;
                }
                WindowManager.LayoutParams lp = (WindowManager.LayoutParams) wv.getLayoutParams();
                int vx = lp.x, vy = lp.y;
                int minX = 0, minY = 0, maxX = 0, maxY = 0;
                int rects = 0;
                for (String part : spec.split(";")) {
                    String[] c = part.split(",");
                    if (c.length < 4) { continue; }
                    try {
                        int rx = Integer.parseInt(c[0].trim()) - vx;
                        int ry = Integer.parseInt(c[1].trim()) - vy;
                        int rw = Integer.parseInt(c[2].trim());
                        int rh = Integer.parseInt(c[3].trim());
                        if (rw <= 0 || rh <= 0) { continue; }
                        if (rects == 0) {
                            minX = rx; minY = ry; maxX = rx + rw; maxY = ry + rh;
                        } else {
                            minX = Math.min(minX, rx); minY = Math.min(minY, ry);
                            maxX = Math.max(maxX, rx + rw);
                            maxY = Math.max(maxY, ry + rh);
                        }
                        rects++;
                    } catch (NumberFormatException ignored) { }
                }
                if (rects == 0) {
                    wv.setVisibility(WebView.GONE);
                    return;
                }
                wv.setClipBounds(new Rect(minX, minY, maxX, maxY));
                wv.setVisibility(WebView.VISIBLE);
            }
        });
    }

    // ---- navigation ------------------------------------------------------

    public static void navigate(final Activity act, final int id, final String url) {
        act.runOnUiThread(new Runnable() {
            public void run() {
                WebView wv = view(id);
                if (wv != null && url != null && url.length() > 0) {
                    wv.loadUrl(url);
                }
            }
        });
    }

    public static void loadHtml(final Activity act, final int id,
                                final String html, final String baseUrl) {
        act.runOnUiThread(new Runnable() {
            public void run() {
                WebView wv = view(id);
                if (wv != null) {
                    wv.loadDataWithBaseURL(baseUrl, html, "text/html", "utf-8", null);
                }
            }
        });
    }

    public static void back(final Activity act, final int id) {
        act.runOnUiThread(new Runnable() { public void run() {
            WebView wv = view(id); if (wv != null && wv.canGoBack()) { wv.goBack(); }
        }});
    }

    public static void forward(final Activity act, final int id) {
        act.runOnUiThread(new Runnable() { public void run() {
            WebView wv = view(id); if (wv != null && wv.canGoForward()) { wv.goForward(); }
        }});
    }

    public static void reload(final Activity act, final int id) {
        act.runOnUiThread(new Runnable() { public void run() {
            WebView wv = view(id); if (wv != null) { wv.reload(); }
        }});
    }

    public static void stop(final Activity act, final int id) {
        act.runOnUiThread(new Runnable() { public void run() {
            WebView wv = view(id); if (wv != null) { wv.stopLoading(); }
        }});
    }

    public static void zoom(Activity act, int id, int percent) {
        act.runOnUiThread(() -> {
            WebView wv = view(id);
            if (wv != null && percent > 0) wv.getSettings().setTextZoom(percent);
        });
    }

    public static void contextMenu(Activity act, int id, int enabled) {
        act.runOnUiThread(() -> {
            WebView wv = view(id);
            if (wv != null) wv.setOnLongClickListener(enabled == 0 ? v -> true : null);
        });
    }

    public static void devTools(Activity act, int id, int enabled) {
        act.runOnUiThread(() -> {
            if (view(id) != null) WebView.setWebContentsDebuggingEnabled(enabled != 0);
        });
    }

    private static CompletableFuture<String> evaluate(Activity act, int id, String js) {
        CompletableFuture<String> result = new CompletableFuture<>();
        act.runOnUiThread(() -> {
            WebView wv = view(id);
            if (wv == null) result.complete("");
            else wv.evaluateJavascript(js, json -> result.complete(json == null ? "" : json));
        });
        return result;
    }

    // NativeActivity's app thread may wait, the Java UI thread must keep pumping.
    public static String eval(Activity act, int id, String js) {
        if (Looper.myLooper() == Looper.getMainLooper()) return "";
        try {
            return evaluate(act, id, js).get(5, TimeUnit.SECONDS);
        } catch (Exception failure) {
            if (failure instanceof InterruptedException) Thread.currentThread().interrupt();
            return "";
        }
    }

    public static void evalResult(Activity act, int id, String js, int token) {
        evaluate(act, id, js).thenAccept(json -> zanGuiWebEvent(id, EV_EVAL, json, "", token, 0));
    }

    /** Fire-and-forget variant: no result is reported back. */
    public static void evalAsync(final Activity act, final int id, final String js) {
        act.runOnUiThread(new Runnable() {
            public void run() {
                WebView wv = view(id);
                if (wv != null) { wv.evaluateJavascript(js, null); }
            }
        });
    }

    // ---- user scripts / styles / message handlers ------------------------

    public static void addScript(final Activity act, final int id,
                                 final String js, final int atEnd) {
        act.runOnUiThread(new Runnable() {
            public void run() {
                list(atEnd != 0 ? SCRIPTS_END : SCRIPTS_START, id).add(js);
            }
        });
    }

    public static void addStyle(final Activity act, final int id, final String css) {
        // Styles are user scripts that re-append a <style> element on every
        // page; org.json is public API on Android, quote() yields a safe JS
        // string literal.
        final String script = "(function(){var s=document.createElement('style');"
            + "s.textContent=" + org.json.JSONObject.quote(css == null ? "" : css)
            + ";document.head.appendChild(s);})();";
        act.runOnUiThread(new Runnable() {
            public void run() { list(SCRIPTS_END, id).add(script); }
        });
    }

    public static void removeScripts(final Activity act, final int id) {
        act.runOnUiThread(new Runnable() {
            public void run() {
                SCRIPTS_START.remove(id);
                SCRIPTS_END.remove(id);
            }
        });
    }

    /**
     * Registers window.webkit.messageHandlers.<name>.postMessage(x) on every
     * page load: a JavascriptInterface named <name> plus a small shim that
     * reproduces the WKWebView calling convention the Zan side documents.
     */
    public static void addHandler(final Activity act, final int id, final String name) {
        act.runOnUiThread(new Runnable() {
            public void run() {
                WebView wv = view(id);
                if (wv == null) { return; }
                List<String> names = HANDLERS.get(id);
                if (names == null) {
                    names = new ArrayList<String>();
                    HANDLERS.put(id, names);
                }
                if (!names.contains(name)) { names.add(name); }
                wv.addJavascriptInterface(new MsgSink(id, name), name);
                injectShims(wv, names);
            }
        });
    }

    public static void removeHandler(final Activity act, final int id, final String name) {
        act.runOnUiThread(new Runnable() {
            public void run() {
                WebView wv = view(id);
                if (wv == null) { return; }
                List<String> names = HANDLERS.get(id);
                if (names != null) { names.remove(name); }
                if (android.os.Build.VERSION.SDK_INT >= 28) {
                    wv.removeJavascriptInterface(name);
                }
            }
        });
    }

    private static void injectShims(WebView wv, List<String> names) {
        if (names.isEmpty()) { return; }
        StringBuilder sb = new StringBuilder("window.webkit=window.webkit||{};"
            + "window.webkit.messageHandlers=window.webkit.messageHandlers||{};");
        for (String n : names) {
            String key = org.json.JSONObject.quote(n);
            sb.append("window.webkit.messageHandlers[").append(key)
              .append("]={postMessage:function(x){window[").append(key)
              .append("].postMessage(typeof x==='string'?x:JSON.stringify(x));}};");
        }
        wv.evaluateJavascript(sb.toString(), null);
    }

    // ---- site data -------------------------------------------------------

    /** CookieManager is process-global and callable off the UI thread. */
    public static String getCookie(String url) {
        String c = CookieManager.getInstance().getCookie(url);
        return c == null ? "" : c;
    }

    public static void setCookie(String url, String name, String value) {
        CookieManager cm = CookieManager.getInstance();
        cm.setCookie(url, name + "=" + value);
        cm.flush();
    }

    public static void clearCookies() {
        CookieManager cm = CookieManager.getInstance();
        cm.removeAllCookies(null);
        cm.flush();
    }

    public static void clearData(final Activity act, final int id) {
        act.runOnUiThread(new Runnable() {
            public void run() {
                WebView wv = view(id);
                if (wv != null) {
                    wv.clearCache(true);
                    wv.clearHistory();
                    wv.clearFormData();
                }
                android.webkit.WebStorage.getInstance().deleteAllData();
            }
        });
        clearCookies();
    }

    // ---- clients ---------------------------------------------------------

    private static List<String> list(SparseArray<List<String>> map, int id) {
        List<String> l = map.get(id);
        if (l == null) {
            l = new ArrayList<String>();
            map.put(id, l);
        }
        return l;
    }

    private static final class ZanClient extends WebViewClient {
        private final int id;
        ZanClient(int id) { this.id = id; }

        @Override
        public void onPageStarted(WebView wv, String url, android.graphics.Bitmap favicon) {
            zanGuiWebEvent(id, EV_PAGE_STARTED, url == null ? "" : url, "", 0, 0);
            for (String js : list(SCRIPTS_START, id)) { wv.evaluateJavascript(js, null); }
            injectShims(wv, list(HANDLERS, id));
        }

        @Override
        public void onPageFinished(WebView wv, String url) {
            injectShims(wv, list(HANDLERS, id));
            for (String js : list(SCRIPTS_END, id)) { wv.evaluateJavascript(js, null); }
            zanGuiWebEvent(id, EV_PAGE_FINISHED, url == null ? "" : url, "", 0, 0);
        }

        @Override
        public void doUpdateVisitedHistory(WebView wv, String url, boolean reload) {
            zanGuiWebEvent(id, EV_HISTORY, url, "", wv.canGoBack() ? 1 : 0, wv.canGoForward() ? 1 : 0);
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView wv, WebResourceRequest req) {
            zanGuiWebEvent(id, EV_REQUEST, req.getUrl().toString(), "", 0, 0);
            return false;
        }

        @Override
        public void onReceivedError(WebView wv, WebResourceRequest req,
                                    WebResourceError err) {
            if (req.isForMainFrame()) {
                zanGuiWebEvent(id, EV_ERROR, req.getUrl().toString(),
                               err.getDescription() == null ? ""
                                                           : err.getDescription().toString(),
                               err.getErrorCode(), 0);
            }
        }
    }

    private static final class ZanChrome extends WebChromeClient {
        private final int id;
        ZanChrome(int id) { this.id = id; }

        @Override
        public void onReceivedTitle(WebView wv, String title) {
            zanGuiWebEvent(id, EV_TITLE, "", title == null ? "" : title, 0, 0);
        }

        @Override
        public void onProgressChanged(WebView wv, int progress) {
            zanGuiWebEvent(id, 4, "", "", progress, 0);
        }
    }

    /** JS → native sink bound under the handler name (WKWebView-shaped). */
    private static final class MsgSink {
        private final int id;
        private final String name;
        MsgSink(int id, String name) { this.id = id; this.name = name; }

        @JavascriptInterface
        public void postMessage(String body) {
            zanGuiWebEvent(id, EV_MSG, name, body == null ? "" : body, 0, 0);
        }
    }
}
