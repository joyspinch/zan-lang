package dev.zan.app;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.res.Configuration;
import android.database.Cursor;
import android.hardware.usb.UsbDevice;
import android.hardware.usb.UsbManager;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.net.Uri;
import android.net.wifi.ScanResult;
import android.net.wifi.WifiInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Environment;
import android.provider.CalendarContract;
import android.provider.ContactsContract;
import android.provider.MediaStore;
import android.speech.RecognizerIntent;
import android.speech.tts.TextToSpeech;
import android.util.Base64;
import android.view.InputDevice;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Extended Android hardware & system bridge for Zan Wave 3:
 *   - AudioRecord PCM capture, gallery save
 *   - Contacts & Calendar read/write
 *   - TextToSpeech (TTS) & SpeechRecognizer
 *   - Screen orientation lock, AudioManager routing & media volume
 *   - Wi-Fi SSID & scan
 *   - USB OTG host device enumeration
 *   - Hardware Gamepad enumeration
 */
public class ZanMobileExtras {
    private static TextToSpeech sTts = null;
    private static volatile boolean sTtsReady = false;

    // ── 1. AudioRecord PCM 16-bit capture ───────────────────────────────────
    public static String recordAudioPcm(Activity a, int durationMs, int sampleRate, int channels) {
        if (a == null) { return ""; }
        int sr = sampleRate > 0 ? sampleRate : 16000;
        int chCfg = channels >= 2 ? AudioFormat.CHANNEL_IN_STEREO : AudioFormat.CHANNEL_IN_MONO;
        int ms = durationMs < 100 ? 100 : (durationMs > 30000 ? 30000 : durationMs);
        AudioRecord rec = null;
        try {
            int minBuf = AudioRecord.getMinBufferSize(sr, chCfg, AudioFormat.ENCODING_PCM_16BIT);
            if (minBuf <= 0) { return ""; }
            rec = new AudioRecord(MediaRecorder.AudioSource.MIC, sr, chCfg, AudioFormat.ENCODING_PCM_16BIT, minBuf * 2);
            if (rec.getState() != AudioRecord.STATE_INITIALIZED) { return ""; }
            int targetBytes = (sr * (channels >= 2 ? 2 : 1) * 2 * ms) / 1000;
            ByteArrayOutputStream baos = new ByteArrayOutputStream(targetBytes);
            byte[] chunk = new byte[Math.max(1024, minBuf)];
            rec.startRecording();
            long endTime = System.currentTimeMillis() + ms + 500;
            while (baos.size() < targetBytes && System.currentTimeMillis() < endTime) {
                int r = rec.read(chunk, 0, Math.min(chunk.length, targetBytes - baos.size()));
                if (r > 0) { baos.write(chunk, 0, r); }
                else { break; }
            }
            return Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
        } catch (Throwable t) {
            return "";
        } finally {
            if (rec != null) {
                try { rec.stop(); } catch (Throwable ignored) {}
                try { rec.release(); } catch (Throwable ignored) {}
            }
        }
    }

    // ── 2. Save image to system Gallery (MediaStore) ────────────────────────
    public static boolean saveImageToGallery(Activity a, String filePath, String displayName) {
        if (a == null || filePath == null || filePath.length() == 0) { return false; }
        File src = new File(filePath);
        if (!src.exists() || !src.isFile()) { return false; }
        try {
            String name = (displayName != null && displayName.length() > 0) ? displayName : src.getName();
            String mime = name.toLowerCase(Locale.US).endsWith(".png") ? "image/png" : "image/jpeg";
            ContentValues cv = new ContentValues();
            cv.put(MediaStore.Images.Media.DISPLAY_NAME, name);
            cv.put(MediaStore.Images.Media.MIME_TYPE, mime);
            if (Build.VERSION.SDK_INT >= 29) {
                cv.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Zan");
            }
            ContentResolver cr = a.getContentResolver();
            Uri uri = cr.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, cv);
            if (uri == null) { return false; }
            InputStream in = null;
            OutputStream out = null;
            try {
                in = new FileInputStream(src);
                out = cr.openOutputStream(uri);
                if (out == null) { return false; }
                byte[] buf = new byte[8192];
                int n;
                while ((n = in.read(buf)) > 0) { out.write(buf, 0, n); }
                out.flush();
                return true;
            } finally {
                if (in != null) { try { in.close(); } catch (Throwable ignored) {} }
                if (out != null) { try { out.close(); } catch (Throwable ignored) {} }
            }
        } catch (Throwable t) {
            return false;
        }
    }

    // ── 3. Contacts & Calendar ──────────────────────────────────────────────
    public static String listContacts(Activity a, int limit) {
        if (a == null) { return ""; }
        int max = limit <= 0 ? 100 : Math.min(limit, 1000);
        StringBuilder sb = new StringBuilder();
        Cursor cur = null;
        try {
            cur = a.getContentResolver().query(
                ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                new String[] {
                    ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                    ContactsContract.CommonDataKinds.Phone.NUMBER
                },
                null, null,
                ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " ASC");
            if (cur == null) { return ""; }
            int count = 0;
            while (cur.moveToNext() && count < max) {
                String name = cur.getString(0);
                String num = cur.getString(1);
                if (name == null) { name = ""; }
                if (num == null) { num = ""; }
                sb.append(name.replace('\t', ' ').replace('\n', ' '))
                  .append('\t')
                  .append(num.replace('\t', ' ').replace('\n', ' '))
                  .append('\n');
                count++;
            }
        } catch (Throwable ignored) {
        } finally {
            if (cur != null) { try { cur.close(); } catch (Throwable ignored) {} }
        }
        return sb.toString();
    }

    public static boolean addCalendarEvent(Activity a, String title, String notes, long startMs, long endMs) {
        if (a == null || title == null || title.length() == 0) { return false; }
        try {
            Intent it = new Intent(Intent.ACTION_INSERT);
            it.setData(CalendarContract.Events.CONTENT_URI);
            it.putExtra(CalendarContract.Events.TITLE, title);
            if (notes != null && notes.length() > 0) {
                it.putExtra(CalendarContract.Events.DESCRIPTION, notes);
            }
            if (startMs > 0L) { it.putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, startMs); }
            if (endMs > startMs) { it.putExtra(CalendarContract.EXTRA_EVENT_END_TIME, endMs); }
            it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            a.startActivity(it);
            return true;
        } catch (Throwable t) {
            return false;
        }
    }

    // ── 4. Text-to-Speech (TTS) ─────────────────────────────────────────────
    public static boolean speakText(final Activity a, final String text, final float rate, final float volume) {
        if (a == null || text == null || text.length() == 0) { return false; }
        try {
            if (sTts == null || !sTtsReady) {
                final CountDownLatch latch = new CountDownLatch(1);
                final AtomicBoolean ok = new AtomicBoolean(false);
                a.runOnUiThread(new Runnable() { public void run() {
                    sTts = new TextToSpeech(a.getApplicationContext(), new TextToSpeech.OnInitListener() {
                        @Override public void onInit(int status) {
                            ok.set(status == TextToSpeech.SUCCESS);
                            sTtsReady = ok.get();
                            latch.countDown();
                        }
                    });
                }});
                latch.await(5, TimeUnit.SECONDS);
                if (!ok.get() || sTts == null) { return false; }
            }
            float r = rate <= 0.0f ? 1.0f : Math.max(0.25f, Math.min(3.0f, rate));
            sTts.setSpeechRate(r);
            sTts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "zan_tts_" + System.currentTimeMillis());
            return true;
        } catch (Throwable t) {
            return false;
        }
    }

    // ── 5. Screen Orientation ───────────────────────────────────────────────
    /** mode: 0=Auto, 1=Portrait, 2=Landscape. */
    public static void setOrientation(final Activity a, final int mode) {
        if (a == null) { return; }
        a.runOnUiThread(new Runnable() { public void run() {
            try {
                if (mode == 1) { a.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT); }
                else if (mode == 2) { a.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE); }
                else { a.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED); }
            } catch (Throwable ignored) {}
        }});
    }

    public static int getOrientation(Activity a) {
        if (a == null) { return 0; }
        try {
            int o = a.getResources().getConfiguration().orientation;
            if (o == Configuration.ORIENTATION_PORTRAIT) { return 1; }
            if (o == Configuration.ORIENTATION_LANDSCAPE) { return 2; }
            return 0;
        } catch (Throwable t) {
            return 0;
        }
    }

    // ── 6. Audio Route & Volume ─────────────────────────────────────────────
    public static boolean setSpeakerphone(Activity a, boolean on) {
        if (a == null) { return false; }
        try {
            AudioManager am = (AudioManager) a.getSystemService(Context.AUDIO_SERVICE);
            if (am == null) { return false; }
            am.setSpeakerphoneOn(on);
            return true;
        } catch (Throwable t) {
            return false;
        }
    }

    public static boolean isSpeakerphoneOn(Activity a) {
        if (a == null) { return false; }
        try {
            AudioManager am = (AudioManager) a.getSystemService(Context.AUDIO_SERVICE);
            return am != null && am.isSpeakerphoneOn();
        } catch (Throwable t) {
            return false;
        }
    }

    public static boolean setMediaVolume(Activity a, float vol01) {
        if (a == null) { return false; }
        try {
            AudioManager am = (AudioManager) a.getSystemService(Context.AUDIO_SERVICE);
            if (am == null) { return false; }
            int max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
            float clamped = Math.max(0.0f, Math.min(1.0f, vol01));
            am.setStreamVolume(AudioManager.STREAM_MUSIC, Math.round(clamped * max), 0);
            return true;
        } catch (Throwable t) {
            return false;
        }
    }

    public static float getMediaVolume(Activity a) {
        if (a == null) { return -1.0f; }
        try {
            AudioManager am = (AudioManager) a.getSystemService(Context.AUDIO_SERVICE);
            if (am == null) { return -1.0f; }
            int max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
            if (max <= 0) { return 0.0f; }
            return (float) am.getStreamVolume(AudioManager.STREAM_MUSIC) / (float) max;
        } catch (Throwable t) {
            return -1.0f;
        }
    }

    // ── 7. Wi-Fi SSID & Scan ────────────────────────────────────────────────
    public static String getWifiSsid(Activity a) {
        if (a == null) { return ""; }
        try {
            WifiManager wm = (WifiManager) a.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wm == null) { return ""; }
            WifiInfo info = wm.getConnectionInfo();
            if (info == null || info.getSSID() == null) { return ""; }
            String ssid = info.getSSID();
            if (ssid.startsWith("\"") && ssid.endsWith("\"") && ssid.length() >= 2) {
                ssid = ssid.substring(1, ssid.length() - 1);
            }
            return "<unknown ssid>".equals(ssid) ? "" : ssid;
        } catch (Throwable t) {
            return "";
        }
    }

    public static String scanWifi(Activity a) {
        if (a == null) { return ""; }
        StringBuilder sb = new StringBuilder();
        try {
            WifiManager wm = (WifiManager) a.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wm == null) { return ""; }
            List<ScanResult> res = wm.getScanResults();
            if (res != null) {
                for (int i = 0; i < res.size(); i++) {
                    ScanResult r = res.get(i);
                    if (r == null) { continue; }
                    String ssid = r.SSID != null ? r.SSID.replace('\t', ' ').replace('\n', ' ') : "";
                    String bssid = r.BSSID != null ? r.BSSID : "";
                    sb.append(ssid).append('\t').append(bssid).append('\t').append(r.level).append('\n');
                }
            }
        } catch (Throwable ignored) {}
        return sb.toString();
    }

    // ── 8. USB OTG Host Devices ─────────────────────────────────────────────
    /** Returns newline-separated "vid\tpid\tdeviceName\tproductName\tmanufacturerName". */
    public static String listUsbDevices(Activity a) {
        if (a == null) { return ""; }
        StringBuilder sb = new StringBuilder();
        try {
            UsbManager um = (UsbManager) a.getSystemService(Context.USB_SERVICE);
            if (um == null) { return ""; }
            HashMap<String, UsbDevice> map = um.getDeviceList();
            if (map != null) {
                for (Map.Entry<String, UsbDevice> e : map.entrySet()) {
                    UsbDevice d = e.getValue();
                    if (d == null) { continue; }
                    String path = d.getDeviceName() != null ? d.getDeviceName() : "";
                    String prod = d.getProductName() != null ? d.getProductName() : "";
                    String mfg = d.getManufacturerName() != null ? d.getManufacturerName() : "";
                    sb.append(d.getVendorId()).append('\t')
                      .append(d.getProductId()).append('\t')
                      .append(path.replace('\t', ' ')).append('\t')
                      .append(prod.replace('\t', ' ')).append('\t')
                      .append(mfg.replace('\t', ' ')).append('\n');
                }
            }
        } catch (Throwable ignored) {}
        return sb.toString();
    }

    // ── 9. Hardware Gamepad Enumeration ─────────────────────────────────────
    /** Returns newline-separated "id\tname" for connected hardware gamepads. */
    public static String listGamepads() {
        StringBuilder sb = new StringBuilder();
        try {
            int[] ids = InputDevice.getDeviceIds();
            for (int i = 0; i < ids.length; i++) {
                InputDevice dev = InputDevice.getDevice(ids[i]);
                if (dev == null) { continue; }
                int src = dev.getSources();
                boolean isPad = ((src & InputDevice.SOURCE_GAMEPAD) == InputDevice.SOURCE_GAMEPAD)
                    || ((src & InputDevice.SOURCE_JOYSTICK) == InputDevice.SOURCE_JOYSTICK);
                if (isPad) {
                    String name = dev.getName() != null ? dev.getName().replace('\t', ' ').replace('\n', ' ') : ("Gamepad #" + ids[i]);
                    sb.append(ids[i]).append('\t').append(name).append('\n');
                }
            }
        } catch (Throwable ignored) {}
        return sb.toString();
    }
}
