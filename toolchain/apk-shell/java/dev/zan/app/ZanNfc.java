package dev.zan.app;

import android.app.Activity;
import android.nfc.NdefMessage;
import android.nfc.NdefRecord;
import android.nfc.NfcAdapter;
import android.nfc.Tag;
import android.nfc.tech.IsoDep;
import android.nfc.tech.Ndef;
import android.os.Bundle;
import android.util.Base64;

import java.nio.charset.StandardCharsets;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Android NFC bridge for Zan.Nfc (NDEF read/write and ISO-DEP APDU transceive).
 */
public class ZanNfc {
    private static final int READER_FLAGS =
        NfcAdapter.FLAG_READER_NFC_A | NfcAdapter.FLAG_READER_NFC_B |
        NfcAdapter.FLAG_READER_NFC_F | NfcAdapter.FLAG_READER_NFC_V |
        NfcAdapter.FLAG_READER_NFC_BARCODE;

    public static boolean isAvailable(Activity a) {
        if (a == null) { return false; }
        try { return NfcAdapter.getDefaultAdapter(a) != null; } catch (Throwable t) { return false; }
    }

    public static boolean isEnabled(Activity a) {
        if (a == null) { return false; }
        try {
            NfcAdapter ad = NfcAdapter.getDefaultAdapter(a);
            return ad != null && ad.isEnabled();
        } catch (Throwable t) {
            return false;
        }
    }

    /**
     * Waits up to timeoutMs for a tag and returns "uidHex\ttech\tcapacity\twritable(0|1)\tndefBase64".
     */
    public static String readTag(final Activity a, int timeoutMs) {
        if (a == null) { return ""; }
        final NfcAdapter ad = NfcAdapter.getDefaultAdapter(a);
        if (ad == null || !ad.isEnabled()) { return ""; }
        final CountDownLatch latch = new CountDownLatch(1);
        final AtomicReference<String> out = new AtomicReference<String>("");
        final int waitMs = timeoutMs < 500 ? 500 : (timeoutMs > 60000 ? 60000 : timeoutMs);
        a.runOnUiThread(new Runnable() { public void run() {
            try {
                ad.enableReaderMode(a, new NfcAdapter.ReaderCallback() {
                    @Override public void onTagDiscovered(Tag tag) {
                        try {
                            String uid = toHex(tag.getId());
                            String[] techs = tag.getTechList();
                            String tech = (techs != null && techs.length > 0) ? techs[0] : "NFC";
                            int cap = 0;
                            boolean writable = false;
                            String ndefB64 = "";
                            Ndef ndef = Ndef.get(tag);
                            if (ndef != null) {
                                try {
                                    ndef.connect();
                                    cap = ndef.getMaxSize();
                                    writable = ndef.isWritable();
                                    NdefMessage msg = ndef.getNdefMessage();
                                    if (msg != null) {
                                        ndefB64 = Base64.encodeToString(msg.toByteArray(), Base64.NO_WRAP);
                                    }
                                } finally {
                                    try { ndef.close(); } catch (Throwable ignored) {}
                                }
                            }
                            out.set(uid + "\t" + tech + "\t" + cap + "\t" + (writable ? 1 : 0) + "\t" + ndefB64);
                        } catch (Throwable ignored) {
                        } finally {
                            latch.countDown();
                        }
                    }
                }, READER_FLAGS, new Bundle());
            } catch (Throwable t) {
                latch.countDown();
            }
        }});
        try { latch.await(waitMs, TimeUnit.MILLISECONDS); } catch (InterruptedException ignored) {}
        disableReaderModeSafe(a, ad);
        return out.get();
    }

    public static boolean writeNdefText(final Activity a, final String text, final String lang, int timeoutMs) {
        if (a == null || text == null) { return false; }
        final NfcAdapter ad = NfcAdapter.getDefaultAdapter(a);
        if (ad == null || !ad.isEnabled()) { return false; }
        final CountDownLatch latch = new CountDownLatch(1);
        final AtomicBoolean ok = new AtomicBoolean(false);
        final int waitMs = timeoutMs < 500 ? 500 : (timeoutMs > 60000 ? 60000 : timeoutMs);
        a.runOnUiThread(new Runnable() { public void run() {
            try {
                ad.enableReaderMode(a, new NfcAdapter.ReaderCallback() {
                    @Override public void onTagDiscovered(Tag tag) {
                        try {
                            Ndef ndef = Ndef.get(tag);
                            if (ndef != null) {
                                try {
                                    ndef.connect();
                                    if (ndef.isWritable()) {
                                        String lc = (lang != null && lang.length() > 0) ? lang : "en";
                                        NdefRecord rec = NdefRecord.createTextRecord(lc, text);
                                        ndef.writeNdefMessage(new NdefMessage(new NdefRecord[] { rec }));
                                        ok.set(true);
                                    }
                                } finally {
                                    try { ndef.close(); } catch (Throwable ignored) {}
                                }
                            }
                        } catch (Throwable ignored) {
                        } finally {
                            latch.countDown();
                        }
                    }
                }, READER_FLAGS, new Bundle());
            } catch (Throwable t) {
                latch.countDown();
            }
        }});
        try { latch.await(waitMs, TimeUnit.MILLISECONDS); } catch (InterruptedException ignored) {}
        disableReaderModeSafe(a, ad);
        return ok.get();
    }

    public static String transceiveApdu(final Activity a, final String apduHex, int timeoutMs) {
        if (a == null || apduHex == null || apduHex.length() < 8) { return ""; }
        final NfcAdapter ad = NfcAdapter.getDefaultAdapter(a);
        if (ad == null || !ad.isEnabled()) { return ""; }
        final byte[] cmd = fromHex(apduHex);
        if (cmd.length < 4) { return ""; }
        final CountDownLatch latch = new CountDownLatch(1);
        final AtomicReference<String> out = new AtomicReference<String>("");
        final int waitMs = timeoutMs < 500 ? 500 : (timeoutMs > 60000 ? 60000 : timeoutMs);
        a.runOnUiThread(new Runnable() { public void run() {
            try {
                ad.enableReaderMode(a, new NfcAdapter.ReaderCallback() {
                    @Override public void onTagDiscovered(Tag tag) {
                        try {
                            IsoDep iso = IsoDep.get(tag);
                            if (iso != null) {
                                try {
                                    iso.connect();
                                    byte[] resp = iso.transceive(cmd);
                                    if (resp != null) { out.set(toHex(resp)); }
                                } finally {
                                    try { iso.close(); } catch (Throwable ignored) {}
                                }
                            }
                        } catch (Throwable ignored) {
                        } finally {
                            latch.countDown();
                        }
                    }
                }, READER_FLAGS, new Bundle());
            } catch (Throwable t) {
                latch.countDown();
            }
        }});
        try { latch.await(waitMs, TimeUnit.MILLISECONDS); } catch (InterruptedException ignored) {}
        disableReaderModeSafe(a, ad);
        return out.get();
    }

    private static void disableReaderModeSafe(final Activity a, final NfcAdapter ad) {
        a.runOnUiThread(new Runnable() { public void run() {
            try { ad.disableReaderMode(a); } catch (Throwable ignored) {}
        }});
    }

    private static String toHex(byte[] data) {
        if (data == null || data.length == 0) { return ""; }
        StringBuilder sb = new StringBuilder(data.length * 2);
        final char[] hex = "0123456789ABCDEF".toCharArray();
        for (int i = 0; i < data.length; i++) {
            int v = data[i] & 0xFF;
            sb.append(hex[v >>> 4]).append(hex[v & 0x0F]);
        }
        return sb.toString();
    }

    private static byte[] fromHex(String hex) {
        String s = hex.replaceAll("\\s+", "");
        int len = s.length() / 2;
        byte[] out = new byte[len];
        for (int i = 0; i < len; i++) {
            out[i] = (byte) Integer.parseInt(s.substring(i * 2, i * 2 + 2), 16);
        }
        return out;
    }
}
