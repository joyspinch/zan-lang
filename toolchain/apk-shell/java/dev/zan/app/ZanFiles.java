package dev.zan.app;

import android.app.Activity;
import android.app.Fragment;
import android.app.FragmentManager;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.FileObserver;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import android.webkit.MimeTypeMap;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;

/**
 * Storage Access Framework host for Gui.Dialogs.FileDialog on Android.
 * NativeActivity has no onActivityResult hook, so pick() attaches a
 * headless framework Fragment that starts ACTION_OPEN_DOCUMENT /
 * ACTION_CREATE_DOCUMENT / ACTION_OPEN_DOCUMENT_TREE and receives the
 * result. The native side wants file paths:
 *   open   - each picked document is copied into cacheDir/zan-picked/N/
 *            (off the UI thread) and that path is returned;
 *   save   - an empty cacheDir/zan-save/N/name is returned; when the
 *            program closes it after writing (FileObserver CLOSE_WRITE)
 *            its bytes are copied to the document the user created;
 *   folder - primary-storage trees map to /storage/emulated/0/...; other
 *            providers have no path and return the tree URI string
 *            (persistable read/write permission is taken either way).
 * Results arrive through the native zanFileResult(code, paths, error):
 * code 0 ok, 1 cancel, 2 error. kind: 0 open, 1 save, 2 folder.
 */
public class ZanFiles {
    static native void zanFileResult(int code, String[] paths, String error);

    private static final String TAG = "dev.zan.app.ZanFiles";
    private static int seq;
    private static final ArrayList<FileObserver> observers = new ArrayList<FileObserver>();

    public static void pick(final Activity a, final int kind, final boolean multiple,
                            final String[] exts, final String name, final String initial) {
        a.runOnUiThread(new Runnable() { public void run() {
            try {
                Intent it;
                if (kind == 2) {
                    it = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                } else {
                    it = new Intent(kind == 1 ? Intent.ACTION_CREATE_DOCUMENT
                                              : Intent.ACTION_OPEN_DOCUMENT);
                    it.addCategory(Intent.CATEGORY_OPENABLE);
                    String[] mimes = mimesFor(exts);
                    if (mimes.length == 1) {
                        it.setType(mimes[0]);
                    } else {
                        it.setType("*/*");
                        if (mimes.length > 1) {
                            it.putExtra(Intent.EXTRA_MIME_TYPES, mimes);
                        }
                    }
                    if (kind == 0 && multiple) {
                        it.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                    }
                    if (kind == 1 && name != null && name.length() > 0) {
                        it.putExtra(Intent.EXTRA_TITLE, name);
                    }
                }
                if (initial != null && initial.startsWith("content://")) {
                    it.putExtra(DocumentsContract.EXTRA_INITIAL_URI,
                                Uri.parse(initial));
                }
                FragmentManager fm = a.getFragmentManager();
                Host h = new Host();
                h.kind = kind;
                h.name = name;
                h.intent = it;
                fm.beginTransaction().add(h, TAG).commitAllowingStateLoss();
            } catch (Throwable t) {
                zanFileResult(2, null, String.valueOf(t));
            }
        }});
    }

    static String[] mimesFor(String[] exts) {
        ArrayList<String> out = new ArrayList<String>();
        if (exts != null) {
            MimeTypeMap map = MimeTypeMap.getSingleton();
            for (String e : exts) {
                String m = map.getMimeTypeFromExtension(e.toLowerCase());
                if (m == null) { return new String[] { "*/*" }; }
                if (!out.contains(m)) { out.add(m); }
            }
        }
        if (out.isEmpty()) { out.add("*/*"); }
        return out.toArray(new String[0]);
    }

    /** Headless fragment: starts the picker once, reports, removes itself. */
    public static class Host extends Fragment {
        int kind;
        String name;
        Intent intent;
        boolean started;

        public Host() {}

        @Override public void onResume() {
            super.onResume();
            if (!started && intent != null) {
                started = true;
                try {
                    startActivityForResult(intent, 0x2A0F);
                } catch (Throwable t) {
                    finish();
                    zanFileResult(2, null, "no document picker: " + t);
                }
            } else if (intent == null) {
                finish(); // recreated after process death: the request is gone
            }
        }

        void finish() {
            try {
                getFragmentManager().beginTransaction().remove(this)
                    .commitAllowingStateLoss();
            } catch (Throwable ignored) {}
        }

        @Override public void onActivityResult(int req, int res, final Intent data) {
            final Activity a = getActivity();
            finish();
            if (res != Activity.RESULT_OK || data == null || a == null) {
                zanFileResult(1, null, null);
                return;
            }
            new Thread(new Runnable() { public void run() {
                try {
                    deliver(a, kind, name, data);
                } catch (Throwable t) {
                    zanFileResult(2, null, String.valueOf(t));
                }
            }}).start();
        }
    }

    static void deliver(Activity a, int kind, String name, Intent data) throws Exception {
        ContentResolver cr = a.getContentResolver();
        int flags = Intent.FLAG_GRANT_READ_URI_PERMISSION
                  | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
        if (kind == 2) {
            Uri tree = data.getData();
            try { cr.takePersistableUriPermission(tree, flags); } catch (Throwable ignored) {}
            zanFileResult(0, new String[] { treePath(tree) }, null);
            return;
        }
        int n = ++seq;
        if (kind == 1) {
            final Uri target = data.getData();
            String display = queryName(cr, target);
            File dir = new File(a.getCacheDir(), "zan-save/" + n);
            dir.mkdirs();
            final File f = new File(dir, display != null ? display : (name != null && name.length() > 0 ? name : "Untitled"));
            new FileOutputStream(f).close();
            final ContentResolver res = cr;
            FileObserver ob = new FileObserver(dir.getPath(), FileObserver.CLOSE_WRITE) {
                @Override public void onEvent(int event, String path) {
                    if (path == null || !path.equals(f.getName())) { return; }
                    try {
                        InputStream in = new FileInputStream(f);
                        OutputStream out = res.openOutputStream(target, "wt");
                        copy(in, out);
                    } catch (Throwable ignored) {}
                }
            };
            ob.startWatching();
            synchronized (observers) { observers.add(ob); }
            zanFileResult(0, new String[] { f.getPath() }, null);
            return;
        }
        ArrayList<Uri> uris = new ArrayList<Uri>();
        if (data.getClipData() != null) {
            for (int i = 0; i < data.getClipData().getItemCount(); i++) {
                uris.add(data.getClipData().getItemAt(i).getUri());
            }
        } else if (data.getData() != null) {
            uris.add(data.getData());
        }
        File dir = new File(a.getCacheDir(), "zan-picked/" + n);
        dir.mkdirs();
        ArrayList<String> paths = new ArrayList<String>();
        for (int i = 0; i < uris.size(); i++) {
            Uri u = uris.get(i);
            String display = queryName(cr, u);
            if (display == null) { display = "file" + i; }
            display = display.replace('/', '_');
            File f = new File(dir, display);
            if (f.exists()) { f = new File(dir, i + "_" + display); }
            copy(cr.openInputStream(u), new FileOutputStream(f));
            paths.add(f.getPath());
        }
        zanFileResult(paths.isEmpty() ? 1 : 0, paths.toArray(new String[0]), null);
    }

    static String treePath(Uri tree) {
        try {
            String id = DocumentsContract.getTreeDocumentId(tree);
            if ("com.android.externalstorage.documents".equals(tree.getAuthority())
                    && id.startsWith("primary:")) {
                return "/storage/emulated/0/" + id.substring("primary:".length());
            }
        } catch (Throwable ignored) {}
        return tree.toString();
    }

    static String queryName(ContentResolver cr, Uri u) {
        Cursor c = null;
        try {
            c = cr.query(u, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null);
            if (c != null && c.moveToFirst()) { return c.getString(0); }
        } catch (Throwable ignored) {
        } finally {
            if (c != null) { c.close(); }
        }
        return null;
    }

    static void copy(InputStream in, OutputStream out) throws Exception {
        try {
            byte[] buf = new byte[65536];
            int r;
            while ((r = in.read(buf)) > 0) { out.write(buf, 0, r); }
        } finally {
            in.close();
            out.close();
        }
    }
}
