package dev.zan.app;

import android.app.Activity;
import android.app.Fragment;
import android.app.FragmentManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.telephony.SmsManager;

import java.util.ArrayList;

/**
 * Runtime permissions, local notifications, SMS, and system intents for Zan.Gui on Android.
 * Permission status codes match Zan.Gui.Core.PermissionStatus:
 *   0 Unknown, 1 Granted, 2 Denied, 3 PermanentlyDenied, 4 Unsupported.
 */
public class ZanSystem {
    static native void zanPermissionResult(int reqId, int status);

    private static final String TAG_PERM = "dev.zan.app.ZanSystem.Perm";
    private static final String CHANNEL_ID = "zan_default";
    private static int notifSeq = 1000;

    static String resolvePermission(String perm) {
        if (perm == null) { return ""; }
        if ("android.permission.POST_NOTIFICATIONS".equals(perm) && Build.VERSION.SDK_INT < 33) {
            return "";
        }
        if (("android.permission.BLUETOOTH_SCAN".equals(perm)
                || "android.permission.BLUETOOTH_CONNECT".equals(perm)
                || "android.permission.BLUETOOTH_ADVERTISE".equals(perm))
                && Build.VERSION.SDK_INT < 31) {
            return "android.permission.ACCESS_FINE_LOCATION";
        }
        if (("android.permission.READ_MEDIA_IMAGES".equals(perm)
                || "android.permission.READ_MEDIA_VIDEO".equals(perm)
                || "android.permission.READ_MEDIA_AUDIO".equals(perm))
                && Build.VERSION.SDK_INT < 33) {
            return "android.permission.READ_EXTERNAL_STORAGE";
        }
        return perm;
    }

    public static int checkPermission(Activity a, String perm) {
        if (a == null || perm == null || perm.length() == 0) { return 0; }
        try {
            if ("android.permission.POST_NOTIFICATIONS".equals(perm) && Build.VERSION.SDK_INT < 33) {
                NotificationManager nm = (NotificationManager) a.getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm == null) { return 0; }
                return nm.areNotificationsEnabled() ? 1 : 2;
            }
            String resolved = resolvePermission(perm);
            if (resolved.length() == 0) { return 1; }
            return a.checkSelfPermission(resolved) == PackageManager.PERMISSION_GRANTED ? 1 : 2;
        } catch (Throwable t) {
            return 0;
        }
    }

    public static void requestPermission(final Activity a, final int reqId, final String perm) {
        if (a == null || perm == null || perm.length() == 0) {
            safePermResult(reqId, 2);
            return;
        }
        if (checkPermission(a, perm) == 1) {
            safePermResult(reqId, 1);
            return;
        }
        final String resolved = resolvePermission(perm);
        if (resolved.length() == 0) {
            safePermResult(reqId, checkPermission(a, perm));
            return;
        }
        a.runOnUiThread(new Runnable() { public void run() {
            try {
                FragmentManager fm = a.getFragmentManager();
                PermHost host = new PermHost();
                host.reqId = reqId;
                host.permission = resolved;
                fm.beginTransaction().add(host, TAG_PERM + "." + reqId).commitAllowingStateLoss();
            } catch (Throwable t) {
                safePermResult(reqId, 2);
            }
        }});
    }

    static void safePermResult(int reqId, int status) {
        try { zanPermissionResult(reqId, status); } catch (Throwable ignored) {}
    }

    public static class PermHost extends Fragment {
        int reqId;
        String permission;
        boolean started;

        public PermHost() {}

        @Override public void onResume() {
            super.onResume();
            if (!started && permission != null) {
                started = true;
                try {
                    requestPermissions(new String[] { permission }, 0x2A10 + (reqId & 0xFF));
                } catch (Throwable t) {
                    finish();
                    safePermResult(reqId, 2);
                }
            } else if (permission == null) {
                finish();
            }
        }

        void finish() {
            try {
                getFragmentManager().beginTransaction().remove(this).commitAllowingStateLoss();
            } catch (Throwable ignored) {}
        }

        @Override public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
            Activity a = getActivity();
            int status = 2;
            if (grantResults != null && grantResults.length > 0
                    && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                status = 1;
            } else if (a != null && permission != null && !a.shouldShowRequestPermissionRationale(permission)) {
                status = 3;
            }
            finish();
            safePermResult(reqId, status);
        }
    }

    public static boolean showNotification(Activity a, String title, String body) {
        if (a == null) { return false; }
        try {
            NotificationManager nm = (NotificationManager) a.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) { return false; }
            Notification.Builder b;
            if (Build.VERSION.SDK_INT >= 26) {
                NotificationChannel ch = new NotificationChannel(
                    CHANNEL_ID, "Notifications", NotificationManager.IMPORTANCE_DEFAULT);
                nm.createNotificationChannel(ch);
                b = new Notification.Builder(a, CHANNEL_ID);
            } else {
                b = new Notification.Builder(a);
            }
            int icon = a.getApplicationInfo().icon;
            if (icon == 0) { icon = android.R.drawable.ic_dialog_info; }
            b.setSmallIcon(icon);
            if (title != null) { b.setContentTitle(title); }
            if (body != null) { b.setContentText(body); }
            b.setAutoCancel(true);
            nm.notify(++notifSeq, b.build());
            return true;
        } catch (Throwable t) {
            return false;
        }
    }

    public static boolean sendSms(Activity a, String phone, String message) {
        if (a == null || phone == null || phone.length() == 0 || message == null) { return false; }
        if (checkPermission(a, "android.permission.SEND_SMS") != 1) { return false; }
        try {
            SmsManager sm = Build.VERSION.SDK_INT >= 31
                ? a.getSystemService(SmsManager.class)
                : SmsManager.getDefault();
            if (sm == null) { return false; }
            ArrayList<String> parts = sm.divideMessage(message);
            if (parts != null && parts.size() > 1) {
                sm.sendMultipartTextMessage(phone, null, parts, null, null);
            } else {
                sm.sendTextMessage(phone, null, message, null, null);
            }
            return true;
        } catch (Throwable t) {
            return false;
        }
    }

    public static boolean composeSms(Activity a, String phone, String message) {
        if (a == null) { return false; }
        try {
            String target = (phone != null && phone.length() > 0) ? ("smsto:" + Uri.encode(phone)) : "smsto:";
            Intent it = new Intent(Intent.ACTION_SENDTO, Uri.parse(target));
            if (message != null && message.length() > 0) {
                it.putExtra("sms_body", message);
            }
            it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            a.startActivity(it);
            return true;
        } catch (Throwable t) {
            return false;
        }
    }

    public static boolean openUrl(Activity a, String url) {
        if (a == null || url == null || url.length() == 0) { return false; }
        try {
            Intent it = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            a.startActivity(it);
            return true;
        } catch (Throwable t) {
            return false;
        }
    }

    public static boolean openAppSettings(Activity a) {
        if (a == null) { return false; }
        try {
            Intent it = new Intent(
                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.fromParts("package", a.getPackageName(), null));
            it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            a.startActivity(it);
            return true;
        } catch (Throwable t) {
            return false;
        }
    }
}
