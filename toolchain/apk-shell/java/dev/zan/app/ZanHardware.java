package dev.zan.app;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.location.Location;
import android.location.LocationManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Build;
import android.os.CancellationSignal;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.view.Window;
import android.view.WindowManager;

import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Android hardware bridge for Zan.Hardware (haptics, torch, battery, network,
 * screen, geolocation, device info, biometrics, dialer, share sheet).
 */
public class ZanHardware {
    private static volatile boolean sKeepAwake = false;
    private static volatile float sBrightness = -1.0f;
    private static volatile boolean sTorchOn = false;

    public static boolean vibrate(Activity a, int durationMs, int amplitude) {
        if (a == null) { return false; }
        try {
            Vibrator v = (Vibrator) a.getSystemService(Context.VIBRATOR_SERVICE);
            if (v == null || !v.hasVibrator()) { return false; }
            int ms = durationMs < 1 ? 10 : (durationMs > 5000 ? 5000 : durationMs);
            if (Build.VERSION.SDK_INT >= 26) {
                int amp = amplitude <= 0 ? VibrationEffect.DEFAULT_AMPLITUDE : Math.min(255, amplitude);
                v.vibrate(VibrationEffect.createOneShot(ms, amp));
            } else {
                v.vibrate(ms);
            }
            return true;
        } catch (Throwable t) {
            return false;
        }
    }

    public static boolean isTorchAvailable(Activity a) {
        if (a == null) { return false; }
        try {
            return a.getPackageManager().hasSystemFeature(PackageManager.FEATURE_CAMERA_FLASH);
        } catch (Throwable t) {
            return false;
        }
    }

    public static boolean setTorch(Activity a, boolean on) {
        if (a == null) { return false; }
        try {
            CameraManager cm = (CameraManager) a.getSystemService(Context.CAMERA_SERVICE);
            if (cm == null) { return false; }
            String[] ids = cm.getCameraIdList();
            for (int i = 0; i < ids.length; i++) {
                CameraCharacteristics cc = cm.getCameraCharacteristics(ids[i]);
                Boolean hasFlash = cc.get(CameraCharacteristics.FLASH_INFO_AVAILABLE);
                Integer facing = cc.get(CameraCharacteristics.LENS_FACING);
                if (Boolean.TRUE.equals(hasFlash) && (facing == null || facing == CameraCharacteristics.LENS_FACING_BACK)) {
                    cm.setTorchMode(ids[i], on);
                    sTorchOn = on;
                    return true;
                }
            }
            return false;
        } catch (Throwable t) {
            return false;
        }
    }

    public static boolean isTorchOn() {
        return sTorchOn;
    }

    /** Returns "level\tcharging(0|1)\tlowPower(0|1)". */
    public static String getBatteryInfo(Activity a) {
        if (a == null) { return "-1\t0\t0"; }
        try {
            int level = -1;
            boolean charging = false;
            Intent intent = a.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
            if (intent != null) {
                int lv = intent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
                int sc = intent.getIntExtra(BatteryManager.EXTRA_SCALE, 100);
                if (lv >= 0 && sc > 0) { level = (lv * 100) / sc; }
                int st = intent.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
                charging = (st == BatteryManager.BATTERY_STATUS_CHARGING || st == BatteryManager.BATTERY_STATUS_FULL);
            }
            boolean lowPower = false;
            PowerManager pm = (PowerManager) a.getSystemService(Context.POWER_SERVICE);
            if (pm != null && Build.VERSION.SDK_INT >= 21) {
                lowPower = pm.isPowerSaveMode();
            }
            return level + "\t" + (charging ? 1 : 0) + "\t" + (lowPower ? 1 : 0);
        } catch (Throwable t) {
            return "-1\t0\t0";
        }
    }

    /** 0=None, 1=Wifi, 2=Cellular, 3=Ethernet, -1=Unknown. */
    public static int getNetworkType(Activity a) {
        if (a == null) { return -1; }
        try {
            ConnectivityManager cm = (ConnectivityManager) a.getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) { return -1; }
            Network net = cm.getActiveNetwork();
            if (net == null) { return 0; }
            NetworkCapabilities caps = cm.getNetworkCapabilities(net);
            if (caps == null) { return 0; }
            if (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) { return 1; }
            if (caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) { return 2; }
            if (caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) { return 3; }
            return 0;
        } catch (Throwable t) {
            return -1;
        }
    }

    public static boolean isDarkMode(Activity a) {
        if (a == null) { return false; }
        try {
            int mode = a.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
            return mode == Configuration.UI_MODE_NIGHT_YES;
        } catch (Throwable t) {
            return false;
        }
    }

    public static boolean shareText(Activity a, String text, String title) {
        if (a == null || text == null) { return false; }
        try {
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType("text/plain");
            send.putExtra(Intent.EXTRA_TEXT, text);
            if (title != null && title.length() > 0) {
                send.putExtra(Intent.EXTRA_SUBJECT, title);
            }
            Intent chooser = Intent.createChooser(send, (title != null && title.length() > 0) ? title : "Share");
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            a.startActivity(chooser);
            return true;
        } catch (Throwable t) {
            return false;
        }
    }

    public static boolean dialPhone(Activity a, String phone) {
        if (a == null || phone == null || phone.length() == 0) { return false; }
        try {
            Intent it = new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + Uri.encode(phone)));
            it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            a.startActivity(it);
            return true;
        } catch (Throwable t) {
            return false;
        }
    }

    public static void setKeepScreenOn(final Activity a, final boolean enable) {
        sKeepAwake = enable;
        if (a == null) { return; }
        a.runOnUiThread(new Runnable() { public void run() {
            try {
                Window w = a.getWindow();
                if (w != null) {
                    if (enable) { w.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); }
                    else { w.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); }
                }
            } catch (Throwable ignored) {}
        }});
    }

    public static boolean isKeepScreenOn() {
        return sKeepAwake;
    }

    public static void setBrightness(final Activity a, final float brightness) {
        sBrightness = brightness;
        if (a == null) { return; }
        a.runOnUiThread(new Runnable() { public void run() {
            try {
                Window w = a.getWindow();
                if (w != null) {
                    WindowManager.LayoutParams lp = w.getAttributes();
                    lp.screenBrightness = brightness < 0.0f ? WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
                        : Math.max(0.01f, Math.min(1.0f, brightness));
                    w.setAttributes(lp);
                }
            } catch (Throwable ignored) {}
        }});
    }

    public static float getBrightness() {
        return sBrightness;
    }

    /** Returns "lat\tlon\talt\tacc\tspeed" or "" if unavailable. */
    public static String getLastLocation(Activity a) {
        if (a == null) { return ""; }
        try {
            LocationManager lm = (LocationManager) a.getSystemService(Context.LOCATION_SERVICE);
            if (lm == null) { return ""; }
            List<String> providers = lm.getProviders(true);
            Location best = null;
            for (int i = 0; i < providers.size(); i++) {
                try {
                    Location loc = lm.getLastKnownLocation(providers.get(i));
                    if (loc != null && (best == null || loc.getAccuracy() < best.getAccuracy())) {
                        best = loc;
                    }
                } catch (SecurityException ignored) {}
            }
            if (best == null) { return ""; }
            return best.getLatitude() + "\t" + best.getLongitude() + "\t" + best.getAltitude()
                + "\t" + best.getAccuracy() + "\t" + best.getSpeed();
        } catch (Throwable t) {
            return "";
        }
    }

    /** 1=Model, 2=Manufacturer, 3=Platform, 4=OSVersion. */
    public static String getDeviceInfo(int key) {
        switch (key) {
            case 1: return Build.MODEL != null ? Build.MODEL : "";
            case 2: return Build.MANUFACTURER != null ? Build.MANUFACTURER : "";
            case 3: return "Android";
            case 4: return Build.VERSION.RELEASE != null ? Build.VERSION.RELEASE : "";
            default: return "";
        }
    }

    public static boolean canAuthenticateBiometrics(Activity a) {
        if (a == null) { return false; }
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                BiometricManager bm = (BiometricManager) a.getSystemService(Context.BIOMETRIC_SERVICE);
                if (bm != null) {
                    return bm.canAuthenticate() == BiometricManager.BIOMETRIC_SUCCESS;
                }
            }
            PackageManager pm = a.getPackageManager();
            return pm.hasSystemFeature(PackageManager.FEATURE_FINGERPRINT);
        } catch (Throwable t) {
            return false;
        }
    }

    /** 0=None, 1=Fingerprint, 2=Face, 3=Iris. */
    public static int getBiometricType(Activity a) {
        if (!canAuthenticateBiometrics(a)) { return 0; }
        try {
            PackageManager pm = a.getPackageManager();
            if (Build.VERSION.SDK_INT >= 29 && pm.hasSystemFeature("android.hardware.biometrics.face")) { return 2; }
            if (Build.VERSION.SDK_INT >= 29 && pm.hasSystemFeature("android.hardware.biometrics.iris")) { return 3; }
            if (pm.hasSystemFeature(PackageManager.FEATURE_FINGERPRINT)) { return 1; }
            return 1;
        } catch (Throwable t) {
            return 0;
        }
    }

    public static boolean authenticateBiometrics(final Activity a, final String title, final String subtitle) {
        if (a == null || Build.VERSION.SDK_INT < 28) { return false; }
        final CountDownLatch latch = new CountDownLatch(1);
        final AtomicBoolean ok = new AtomicBoolean(false);
        a.runOnUiThread(new Runnable() { public void run() {
            try {
                BiometricPrompt.Builder b = new BiometricPrompt.Builder(a)
                    .setTitle((title != null && title.length() > 0) ? title : "Authenticate");
                if (subtitle != null && subtitle.length() > 0) { b.setSubtitle(subtitle); }
                b.setNegativeButton("Cancel", a.getMainExecutor(), new android.content.DialogInterface.OnClickListener() {
                    public void onClick(android.content.DialogInterface d, int w) {
                        latch.countDown();
                    }
                });
                BiometricPrompt prompt = b.build();
                CancellationSignal cs = new CancellationSignal();
                prompt.authenticate(cs, a.getMainExecutor(), new BiometricPrompt.AuthenticationCallback() {
                    @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                        ok.set(true);
                        latch.countDown();
                    }
                    @Override public void onAuthenticationError(int errorCode, CharSequence errString) {
                        latch.countDown();
                    }
                });
            } catch (Throwable t) {
                latch.countDown();
            }
        }});
        try { latch.await(60, TimeUnit.SECONDS); } catch (InterruptedException ignored) {}
        return ok.get();
    }

    /** Returns newline-separated "id\tname\tkind(0=Cam,1=Mic)" rows for Zan.Capture. */
    public static String listCaptureDevices(Activity a) {
        StringBuilder sb = new StringBuilder();
        if (a != null) {
            try {
                CameraManager cm = (CameraManager) a.getSystemService(Context.CAMERA_SERVICE);
                if (cm != null) {
                    String[] ids = cm.getCameraIdList();
                    for (int i = 0; i < ids.length; i++) {
                        CameraCharacteristics cc = cm.getCameraCharacteristics(ids[i]);
                        Integer facing = cc.get(CameraCharacteristics.LENS_FACING);
                        String label = (facing != null && facing == CameraCharacteristics.LENS_FACING_FRONT)
                            ? ("Front Camera " + ids[i]) : ("Back Camera " + ids[i]);
                        sb.append("cam:").append(ids[i]).append("\t").append(label).append("\t0\n");
                    }
                }
            } catch (Throwable ignored) {}
        }
        sb.append("mic:default\tBuilt-in Microphone\t1\n");
        return sb.toString();
    }
}
