package io.github.pwave;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.util.Log;

import java.nio.charset.StandardCharsets;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Circle keys at rest: encrypted with a key that lives in the phone's keystore and can't be copied out of it. */
final class KeyVault {
    private static final String ALIAS = "pwave-vault";
    private static final String CIPHER = "AES/GCM/NoPadding";
    private final SharedPreferences prefs;

    KeyVault(Context c) {
        prefs = c.getSharedPreferences("vault", Context.MODE_PRIVATE);
    }

    private static SecretKey master(boolean create) throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        SecretKey k = (SecretKey) ks.getKey(ALIAS, null);
        if (k != null || !create) return k;
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build());
        return g.generateKey();
    }

    synchronized boolean save(String json) {
        try {
            Cipher c = Cipher.getInstance(CIPHER);
            c.init(Cipher.ENCRYPT_MODE, master(true));
            byte[] ct = c.doFinal(json.getBytes(StandardCharsets.UTF_8));
            String packed = Base64.encodeToString(c.getIV(), Base64.NO_WRAP) + ":" + Base64.encodeToString(ct, Base64.NO_WRAP);
            return prefs.edit().putString("keys", packed).commit();
        } catch (Exception e) {
            Log.e("P-Wave", "Could not store keys", e);
            return false;
        }
    }

    /** Empty when there is nothing stored yet, or when what is stored can't be opened. */
    synchronized String load() {
        String packed = prefs.getString("keys", null);
        if (packed == null) return "";
        try {
            String[] p = packed.split(":");
            Cipher c = Cipher.getInstance(CIPHER);
            c.init(Cipher.DECRYPT_MODE, master(false), new GCMParameterSpec(128, Base64.decode(p[0], Base64.NO_WRAP)));
            return new String(c.doFinal(Base64.decode(p[1], Base64.NO_WRAP)), StandardCharsets.UTF_8);
        } catch (Exception e) {
            Log.e("P-Wave", "Could not open stored keys", e);
            prefs.edit().putString("unreadable", packed).commit(); // set aside, never silently overwritten
            return "";
        }
    }
}
