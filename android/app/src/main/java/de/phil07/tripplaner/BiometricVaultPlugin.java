package de.phil07.tripplaner;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyPermanentlyInvalidatedException;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import androidx.annotation.NonNull;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.FragmentActivity;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.nio.charset.StandardCharsets;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

// Fingerabdruck-Tresor für das Sync-Passwort: Ein AES-Schlüssel im Android-Keystore, der sich nur
// nach erfolgreichem Fingerabdruck (BIOMETRIC_STRONG) benutzen lässt, verschlüsselt das Passwort.
// Der Schlüssel verlässt das Gerät nie; ein neu angelegter Fingerabdruck macht ihn ungültig.
@CapacitorPlugin(name = "BiometricVault")
public class BiometricVaultPlugin extends Plugin {

    private static final String KEYSTORE = "AndroidKeyStore";
    private static final String PREFS = "tp_biometric_vault";
    private static final int AUTH = BiometricManager.Authenticators.BIOMETRIC_STRONG;

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static String alias(String id) { return "tp_bio_" + id; }

    @PluginMethod
    public void isAvailable(PluginCall call) {
        int r = BiometricManager.from(getContext()).canAuthenticate(AUTH);
        JSObject ret = new JSObject();
        ret.put("available", r == BiometricManager.BIOMETRIC_SUCCESS);
        String reason = "ok";
        if (r == BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED) reason = "none-enrolled";
        else if (r == BiometricManager.BIOMETRIC_ERROR_NO_HARDWARE || r == BiometricManager.BIOMETRIC_ERROR_HW_UNAVAILABLE) reason = "no-hardware";
        else if (r != BiometricManager.BIOMETRIC_SUCCESS) reason = "unavailable";
        ret.put("reason", reason);
        call.resolve(ret);
    }

    @PluginMethod
    public void has(PluginCall call) {
        String id = call.getString("id", "sync");
        JSObject ret = new JSObject();
        ret.put("stored", prefs().contains(id + ".ct"));
        call.resolve(ret);
    }

    @PluginMethod
    public void save(PluginCall call) {
        String id = call.getString("id", "sync");
        String secret = call.getString("secret");
        if (secret == null || secret.isEmpty()) { call.reject(AppPermissionsPlugin.text(getContext(), R.string.err_empty), "EMPTY"); return; }
        try {
            deleteKey(id);
            SecretKey key = createKey(id);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key);
            prompt(call, cipher, call.getString("title", getContext().getString(R.string.bio_save)), result -> {
                Cipher c = result.getCryptoObject().getCipher();
                byte[] ct = c.doFinal(secret.getBytes(StandardCharsets.UTF_8));
                prefs().edit()
                    .putString(id + ".iv", Base64.encodeToString(c.getIV(), Base64.NO_WRAP))
                    .putString(id + ".ct", Base64.encodeToString(ct, Base64.NO_WRAP))
                    .apply();
                JSObject ret = new JSObject();
                ret.put("saved", true);
                call.resolve(ret);
            });
        } catch (Exception e) {
            call.reject(AppPermissionsPlugin.text(getContext(), R.string.err_no_key) + ": " + e.getMessage(), "ERROR");
        }
    }

    @PluginMethod
    public void load(PluginCall call) {
        String id = call.getString("id", "sync");
        String iv = prefs().getString(id + ".iv", null), ct = prefs().getString(id + ".ct", null);
        if (iv == null || ct == null) { call.reject(getContext().getString(R.string.err_not_saved), "NOT_FOUND"); return; }
        try {
            KeyStore ks = KeyStore.getInstance(KEYSTORE);
            ks.load(null);
            SecretKey key = (SecretKey) ks.getKey(alias(id), null);
            if (key == null) { clear(id); call.reject(getContext().getString(R.string.err_key_missing), "INVALIDATED"); return; }
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP)));
            prompt(call, cipher, call.getString("title", getContext().getString(R.string.bio_unlock)), result -> {
                byte[] plain = result.getCryptoObject().getCipher().doFinal(Base64.decode(ct, Base64.NO_WRAP));
                JSObject ret = new JSObject();
                ret.put("secret", new String(plain, StandardCharsets.UTF_8));
                call.resolve(ret);
            });
        } catch (KeyPermanentlyInvalidatedException e) {
            clear(id);
            call.reject(getContext().getString(R.string.err_changed), "INVALIDATED");
        } catch (Exception e) {
            call.reject(getContext().getString(R.string.err_unlock) + ": " + e.getMessage(), "ERROR");
        }
    }

    @PluginMethod
    public void remove(PluginCall call) {
        clear(call.getString("id", "sync"));
        call.resolve();
    }

    private void clear(String id) {
        prefs().edit().remove(id + ".iv").remove(id + ".ct").apply();
        try { deleteKey(id); } catch (Exception ignored) {}
    }

    private void deleteKey(String id) throws Exception {
        KeyStore ks = KeyStore.getInstance(KEYSTORE);
        ks.load(null);
        if (ks.containsAlias(alias(id))) ks.deleteEntry(alias(id));
    }

    private SecretKey createKey(String id) throws Exception {
        KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE);
        KeyGenParameterSpec.Builder b = new KeyGenParameterSpec.Builder(alias(id),
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setUserAuthenticationRequired(true)
            .setInvalidatedByBiometricEnrollment(true);
        kg.init(b.build());
        return kg.generateKey();
    }

    private interface OnAuth { void run(BiometricPrompt.AuthenticationResult r) throws Exception; }

    private void prompt(PluginCall call, Cipher cipher, String title, OnAuth onAuth) {
        FragmentActivity act = getActivity();
        act.runOnUiThread(() -> {
            BiometricPrompt bp = new BiometricPrompt(act, ContextCompat.getMainExecutor(act), new BiometricPrompt.AuthenticationCallback() {
                @Override
                public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult result) {
                    try { onAuth.run(result); }
                    catch (Exception e) { call.reject(AppPermissionsPlugin.text(getContext(), R.string.err_unlock) + ": " + e.getMessage(), "ERROR"); }
                }
                @Override
                public void onAuthenticationError(int code, @NonNull CharSequence msg) {
                    boolean cancel = code == BiometricPrompt.ERROR_NEGATIVE_BUTTON || code == BiometricPrompt.ERROR_USER_CANCELED || code == BiometricPrompt.ERROR_CANCELED;
                    call.reject(msg.toString(), cancel ? "CANCELLED" : "ERROR");
                }
            });
            BiometricPrompt.PromptInfo info = new BiometricPrompt.PromptInfo.Builder()
                .setTitle(title)
                .setSubtitle(call.getString("subtitle", getContext().getString(R.string.bio_subtitle)))
                .setNegativeButtonText(call.getString("cancel", getContext().getString(R.string.bio_cancel)))
                .setAllowedAuthenticators(AUTH)
                .build();
            bp.authenticate(info, new BiometricPrompt.CryptoObject(cipher));
        });
    }
}
