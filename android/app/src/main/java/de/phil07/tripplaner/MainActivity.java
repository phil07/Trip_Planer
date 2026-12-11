package de.phil07.tripplaner;

import android.content.res.Configuration;
import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

import ee.forgr.capacitor.social.login.ModifiedMainActivityForSocialLoginPlugin;

public class MainActivity extends BridgeActivity implements ModifiedMainActivityForSocialLoginPlugin {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ApkInstallerPlugin.class);
        registerPlugin(AppPermissionsPlugin.class);
        registerPlugin(ShareIntentPlugin.class);
        registerPlugin(SpeechInputPlugin.class);
        registerPlugin(SpeechOutputPlugin.class);
        registerPlugin(BiometricVaultPlugin.class);
        super.onCreate(savedInstanceState);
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

    // Pflicht für das Google-Login-Plugin, damit Scopes (Drive-Zugriff) angefragt werden dürfen.
    @Override
    public void IHaveModifiedTheMainActivityForTheUseWithSocialLoginPlugin() {}
}
