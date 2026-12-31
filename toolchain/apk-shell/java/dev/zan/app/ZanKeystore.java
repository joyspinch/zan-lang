package dev.zan.app;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Android KeyStore (TEE/StrongBox AES-256-GCM) bridge for Zan.Keychain.
 */
public class ZanKeystore {
    private static final String KEY_ALIAS = "dev.zan.keychain.master.aes256";
    private static final String PREFS_NAME = "zan_secure_keystore_v1";

    private static SecretKey getOrCreateKey() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(KEY_ALIAS)) {
            KeyStore.Entry entry = ks.getEntry(KEY_ALIAS, null);
            if (entry instanceof KeyStore.SecretKeyEntry) {
                return ((KeyStore.SecretKeyEntry) entry).getSecretKey();
            }
        }
        KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        KeyGenParameterSpec spec = new KeyGenParameterSpec.Builder(
                KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build();
        kg.init(spec);
        return kg.generateKey();
    }

    private static String prefKey(String service, String account) {
        return service.length() + ":" + service + ":" + account;
    }

    public static boolean set(Activity a, String service, String account, String valueBase64) {
        if (a == null || service == null || account == null || valueBase64 == null) { return false; }
        try {
            byte[] plain = Base64.decode(valueBase64, Base64.NO_WRAP);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey());
            byte[] iv = cipher.getIV();
            byte[] ct = cipher.doFinal(plain);
            String packed = Base64.encodeToString(iv, Base64.NO_WRAP) + ":"
                + Base64.encodeToString(ct, Base64.NO_WRAP);
            SharedPreferences sp = a.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            return sp.edit().putString(prefKey(service, account), packed).commit();
        } catch (Throwable t) {
            return false;
        }
    }

    public static String get(Activity a, String service, String account) {
        if (a == null || service == null || account == null) { return ""; }
        try {
            SharedPreferences sp = a.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String packed = sp.getString(prefKey(service, account), null);
            if (packed == null) { return ""; }
            int sep = packed.indexOf(':');
            if (sep <= 0) { return ""; }
            byte[] iv = Base64.decode(packed.substring(0, sep), Base64.NO_WRAP);
            byte[] ct = Base64.decode(packed.substring(sep + 1), Base64.NO_WRAP);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), new GCMParameterSpec(128, iv));
            byte[] plain = cipher.doFinal(ct);
            return Base64.encodeToString(plain, Base64.NO_WRAP);
        } catch (Throwable t) {
            return "";
        }
    }

    public static boolean delete(Activity a, String service, String account) {
        if (a == null || service == null || account == null) { return false; }
        try {
            SharedPreferences sp = a.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String k = prefKey(service, account);
            if (!sp.contains(k)) { return false; }
            return sp.edit().remove(k).commit();
        } catch (Throwable t) {
            return false;
        }
    }
}
