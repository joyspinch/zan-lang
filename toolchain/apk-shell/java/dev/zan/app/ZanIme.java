package dev.zan.app;

import android.app.Activity;
import android.content.Context;
import android.os.Build;
import android.text.InputType;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import java.lang.ref.WeakReference;
import android.view.inputmethod.BaseInputConnection;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;
import android.view.inputmethod.InputMethodManager;

/**
 * Hidden IME host for the NativeActivity shell. NativeActivity has no view
 * of its own, so a soft keyboard has nothing to bind an InputConnection to
 * and every commitText-based IME (all CJK keyboards, most Latin ones) goes
 * unheard. On first open this adds a 1px focusable view to the content
 * view; the keyboard binds to it and committed text lands in
 * {@link #zanCommit} -> the native event ring (kind-6, one event per
 * codepoint). show()/hide() are invoked from the native shell's
 * zan_gui_set_ime_open, on the UI thread.
 */
public class ZanIme {
    private static WeakReference<View> host = new WeakReference<>(null);
    private static int lastHeight = -1;
    private static int currentInputMode = 0;

    private static int mapInputType(int mode) {
        switch (mode) {
            case 1: return InputType.TYPE_CLASS_NUMBER;
            case 2: return InputType.TYPE_CLASS_NUMBER
                | InputType.TYPE_NUMBER_FLAG_DECIMAL
                | InputType.TYPE_NUMBER_FLAG_SIGNED;
            case 3: return InputType.TYPE_CLASS_PHONE;
            case 4: return InputType.TYPE_CLASS_TEXT
                | InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS;
            case 5: return InputType.TYPE_CLASS_TEXT
                | InputType.TYPE_TEXT_VARIATION_PASSWORD;
            case 6: return InputType.TYPE_CLASS_TEXT
                | InputType.TYPE_TEXT_VARIATION_URI;
            default: return InputType.TYPE_CLASS_TEXT;
        }
    }

    private static void reportHeight(View view) {
        if (host.get() != view) { return; }
        WindowInsets insets = view.getRootWindowInsets();
        if (insets == null) { return; }
        int height;
        if (Build.VERSION.SDK_INT >= 30) {
            height = insets.getInsets(WindowInsets.Type.ime()).bottom;
        } else {
            height = Math.max(0, insets.getSystemWindowInsetBottom() - insets.getStableInsetBottom());
        }
        if (height == lastHeight) { return; }
        lastHeight = height;
        try { zanHeight(height); }
        catch (UnsatisfiedLinkError ignored) { /* Older native library. */ }
    }

    public static void show(final Activity a) {
        show(a, 0);
    }

    public static void show(final Activity a, final int inputMode) {
        a.runOnUiThread(new Runnable() { public void run() {
            boolean modeChanged = (currentInputMode != inputMode);
            currentInputMode = inputMode;
            View view = host.get();
            if (view == null || view.getContext() != a || !view.isAttachedToWindow()) {
                ViewGroup content =
                    (ViewGroup) a.findViewById(android.R.id.content);
                if (content == null) { return; }
                View v = new View(a) {
                    @Override public InputConnection onCreateInputConnection(
                            EditorInfo outAttrs) {
                        outAttrs.inputType = mapInputType(currentInputMode);
                        outAttrs.imeOptions =
                            EditorInfo.IME_FLAG_NO_FULLSCREEN |
                            EditorInfo.IME_FLAG_NO_EXTRACT_UI;
                        return new BaseInputConnection(this, true) {
                            @Override public boolean commitText(
                                    CharSequence text, int newPosition) {
                                send(text.toString());
                                return true;
                            }
                            /* Pinyin etc. keep the pre-commit string in the
                             * connection; forward it so the focused widget
                             * can render a dim preview. An empty string
                             * clears the preview. */
                            @Override public boolean setComposingText(
                                    CharSequence text, int newCursorPosition) {
                                sendComposing(text == null ? ""
                                                           : text.toString());
                                return true;
                            }
                            /* The IME folds the composing string into a
                             * commit (or abandons it): drop the preview. */
                            @Override public boolean finishComposingText() {
                                sendComposing("");
                                return true;
                            }
                            /* IMEs erase through the connection when they
                             * manage the text themselves; surface each erase
                             * as the backspace control the native side maps
                             * (codepoint 8 = kind-6 backspace). */
                            @Override public boolean deleteSurroundingText(
                                    int before, int after) {
                                for (int i = 0; i < before; i++) {
                                    send("\b");
                                }
                                return true;
                            }
                        };
                    }
                };
                v.setFocusable(true);
                v.setFocusableInTouchMode(true);
                host = new WeakReference<>(v);
                lastHeight = -1;
                v.getViewTreeObserver().addOnGlobalLayoutListener(() -> reportHeight(v));
                v.setOnApplyWindowInsetsListener((target, insets) -> {
                    reportHeight(target);
                    return insets;
                });
                content.addView(v, new ViewGroup.LayoutParams(1, 1));
                view = v;
                modeChanged = false;
            }
            view.requestFocus();
            InputMethodManager imm = (InputMethodManager)
                a.getSystemService(Context.INPUT_METHOD_SERVICE);
            if (imm != null) {
                if (modeChanged) {
                    imm.restartInput(view);
                }
                imm.showSoftInput(view, InputMethodManager.SHOW_IMPLICIT);
            }
        }});
    }

    public static void hide(final Activity a) {
        a.runOnUiThread(new Runnable() { public void run() {
            View view = host.get();
            if (view == null || view.getContext() != a) { return; }
            InputMethodManager imm = (InputMethodManager)
                a.getSystemService(Context.INPUT_METHOD_SERVICE);
            if (imm != null) {
                imm.hideSoftInputFromWindow(view.getWindowToken(), 0);
            }
            view.clearFocus();
        }});
    }

    /** Bound by AndroidJni via RegisterNatives at init. */
    public static native void zanCommit(String s);

    /** Native half of the composing preview; see zanCommit. */
    public static native void zanSetComposing(String s);
    private static native void zanHeight(int pixels);

    /** A commit that cannot reach the native side must not kill the app
     * (an unbound native is a log, not a crash). */
    private static void send(String s) {
        try {
            // 不记录提交内容：输入法提交可能是密码等敏感文本。
            zanCommit(s);
        } catch (UnsatisfiedLinkError e) {
            android.util.Log.w("ZanIme", "zanCommit not bound: " + e);
        }
    }

    private static void sendComposing(String s) {
        try {
            zanSetComposing(s);
        } catch (UnsatisfiedLinkError e) {
            android.util.Log.w("ZanIme", "zanSetComposing not bound: " + e);
        }
    }
}
