package de.phil07.tripplaner;

import android.content.Intent;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

// Langes Drücken auf das App-Symbol (res/xml/shortcuts.xml): Die Web-Oberfläche holt das Ziel mit take() ab
// bzw. bekommt das Ereignis "launch". Welche Ziele es gibt, prüft app.js (launchAction).
@CapacitorPlugin(name = "LaunchAction")
public class LaunchActionPlugin extends Plugin {
    static final String ACTION = "de.phil07.tripplaner.LAUNCH";
    private String pending = null;

    @Override
    public void load() {
        handle(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        handle(intent);
    }

    @PluginMethod
    public void take(PluginCall call) {
        JSObject out = new JSObject();
        synchronized (this) {
            if (pending != null) out.put("target", pending);
            pending = null;
        }
        call.resolve(out);
    }

    private void handle(Intent intent) {
        if (intent == null || !ACTION.equals(intent.getAction())) return;
        String target = intent.getStringExtra("target");
        // Nicht erneut ausführen, wenn die Activity neu aufgebaut wird
        getActivity().setIntent(new Intent(Intent.ACTION_MAIN));
        if (target == null) return;
        synchronized (this) { pending = target; }
        notifyListeners("launch", new JSObject(), true);
    }
}
