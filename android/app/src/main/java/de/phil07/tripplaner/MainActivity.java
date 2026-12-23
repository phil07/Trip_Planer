package de.phil07.tripplaner;

import android.content.res.Configuration;
import android.os.Bundle;
import android.os.Environment;

import java.io.File;

import androidx.activity.OnBackPressedCallback;

import com.getcapacitor.BridgeActivity;

import ee.forgr.capacitor.social.login.ModifiedMainActivityForSocialLoginPlugin;

public class MainActivity extends BridgeActivity implements ModifiedMainActivityForSocialLoginPlugin {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ApkInstallerPlugin.class);
        registerPlugin(AppPermissionsPlugin.class);
        registerPlugin(ShareIntentPlugin.class);
        registerPlugin(LaunchActionPlugin.class);
        registerPlugin(SpeechInputPlugin.class);
        registerPlugin(SpeechOutputPlugin.class);
        registerPlugin(BiometricVaultPlugin.class);
        super.onCreate(savedInstanceState);
        removeLeftoverFiles();
        handleBack();
        // Bis die Web-Oberfläche steht, Hintergrund in der Designfarbe statt Weiß (kein heller Blitz im dunklen Modus).
        boolean night = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        int bg = night ? 0xFF0B0C0F : 0xFFEEF0F3;
        getWindow().getDecorView().setBackgroundColor(bg);
        if (getBridge() != null && getBridge().getWebView() != null) {
            android.webkit.WebView wv = getBridge().getWebView();
            wv.setBackgroundColor(bg);
            // Puter-Anmeldung: neues Fenster in der App (siehe PopupChromeClient); die Puter-Brücke läuft
            // im iframe auf eigener Adresse und braucht dafür Cookies „von Dritten“.
            wv.getSettings().setSupportMultipleWindows(true);
            wv.setWebChromeClient(new PopupChromeClient(getBridge()));
            android.webkit.CookieManager.getInstance().setAcceptThirdPartyCookies(wv, true);
        }
    }

    // Zurück-Geste und -Taste: Die Web-Oberfläche schließt zuerst Fenster und Menü und geht dann zur vorigen Ansicht
    // (core/backnav.js). Erst wenn dort nichts mehr offen ist, verlässt Zurück die App.
    private void handleBack() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (getBridge() == null || getBridge().getWebView() == null) {
                    leave(this);
                    return;
                }
                getBridge().getWebView().evaluateJavascript("!!(window.appBack && window.appBack())", (done) -> {
                    if (!"true".equals(done)) leave(this);
                });
            }
        });
    }

    private void leave(OnBackPressedCallback callback) {
        callback.setEnabled(false);
        getOnBackPressedDispatcher().onBackPressed();
        callback.setEnabled(true);
    }

    // Unverschlüsselte Zwischendateien entfernen: Kamerafotos aus Datei-Feldern (z. B. ein fotografierter
    // Reisepass – die App speichert ihn danach verschlüsselt) und heruntergeladene Updates. Nur ältere als
    // 10 Minuten, damit ein gerade laufendes Foto nach einem Neustart der Activity nicht verloren geht.
    private void removeLeftoverFiles() {
        long cutoff = System.currentTimeMillis() - 10 * 60 * 1000L;
        deleteOld(getExternalFilesDir(Environment.DIRECTORY_PICTURES), cutoff);
        deleteOld(new File(getCacheDir(), "update"), cutoff);
    }

    private static void deleteOld(File dir, long cutoff) {
        File[] files = dir == null ? null : dir.listFiles();
        if (files == null) return;
        for (File f : files) {
            if (f.isFile() && f.lastModified() < cutoff && !f.delete()) f.deleteOnExit();
        }
    }

    // Pflicht für das Google-Login-Plugin, damit Scopes (Drive-Zugriff) angefragt werden dürfen.
    @Override
    public void IHaveModifiedTheMainActivityForTheUseWithSocialLoginPlugin() {}
}
