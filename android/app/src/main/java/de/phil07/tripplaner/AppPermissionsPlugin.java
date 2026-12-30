package de.phil07.tripplaner;

import android.Manifest;
import android.content.Context;
import android.content.res.Configuration;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.Locale;

// Fragt beim Start die Android-Berechtigungen an, die die App braucht: Standort und Benachrichtigungen.
// Der Nutzer entscheidet im System-Dialog; abgelehnte Rechte kann man später in den Einstellungen ändern.
@CapacitorPlugin(name = "AppPermissions", permissions = {
    @Permission(strings = { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION }, alias = "location"),
    @Permission(strings = { Manifest.permission.POST_NOTIFICATIONS }, alias = "notifications")
})
public class AppPermissionsPlugin extends Plugin {

    // Sprache der App-Oberfläche (de, en, ja); leer = noch nicht gemeldet, dann gilt die Handy-Sprache
    private static volatile String lang = "";

    // Text aus strings.xml in der App-Sprache
    static String text(Context ctx, int id) {
        if (lang.isEmpty()) return ctx.getString(id);
        Configuration cfg = new Configuration(ctx.getResources().getConfiguration());
        cfg.setLocale(Locale.forLanguageTag(lang));
        return ctx.createConfigurationContext(cfg).getString(id);
    }

    @PluginMethod
    public void setLanguage(PluginCall call) {
        String l = call.getString("lang", "");
        lang = l != null && l.matches("de|en|ja") ? l : "";
        call.resolve();
    }

    @PluginMethod
    public void request(PluginCall call) {
        requestPermissionForAliases(new String[] { "location", "notifications" }, call, "permissionsCallback");
    }

    @PermissionCallback
    private void permissionsCallback(PluginCall call) {
        JSObject result = new JSObject();
        result.put("location", getPermissionState("location").toString());
        result.put("notifications", getPermissionState("notifications").toString());
        call.resolve(result);
    }
}
