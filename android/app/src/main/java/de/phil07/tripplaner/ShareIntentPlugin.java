package de.phil07.tripplaner;

import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;

// „Teilen“ an die App: Text (z. B. eine Buchungsmail), PDF, Bild oder Mail-Datei aus einer anderen App.
// Die Daten bleiben auf dem Gerät; die Web-Oberfläche holt sie mit take() ab bzw. bekommt das Ereignis "share"
// und legt daraus ein Dokument an, aus dem die Buchung gelesen wird.
@CapacitorPlugin(name = "ShareIntent")
public class ShareIntentPlugin extends Plugin {
    private static final int MAX_BYTES = 15 * 1024 * 1024;
    private JSObject pending = null;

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
            if (pending != null) { out = pending; pending = null; }
        }
        call.resolve(out);
    }

    private void handle(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return;
        // Nicht erneut verarbeiten, wenn die Activity neu aufgebaut wird
        getActivity().setIntent(new Intent(Intent.ACTION_MAIN));
        final Intent in = intent;
        new Thread(() -> {
            JSObject data = new JSObject();
            String subject = in.getStringExtra(Intent.EXTRA_SUBJECT);
            CharSequence text = in.getCharSequenceExtra(Intent.EXTRA_TEXT);
            String html = in.getStringExtra(Intent.EXTRA_HTML_TEXT);
            if (subject != null) data.put("title", subject);
            if (text != null) data.put("text", text.toString());
            else if (html != null) data.put("text", html);
            Uri uri = in.getParcelableExtra(Intent.EXTRA_STREAM);
            if (uri != null) {
                try {
                    String mime = getContext().getContentResolver().getType(uri);
                    if (mime == null) mime = in.getType();
                    String name = nameOf(uri);
                    byte[] bytes = read(uri);
                    if (bytes == null) data.put("error", "too-large");
                    else {
                        data.put("name", name != null ? name : "Geteilt");
                        data.put("mime", mime != null ? mime : "");
                        data.put("data", Base64.encodeToString(bytes, Base64.NO_WRAP));
                    }
                } catch (Exception e) {
                    data.put("error", "read");
                }
            }
            if (!data.has("text") && !data.has("data") && !data.has("error")) return;
            synchronized (this) { pending = data; }
            notifyListeners("share", new JSObject(), true);
        }).start();
    }

    private String nameOf(Uri uri) {
        try (Cursor c = getContext().getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst()) return c.getString(0);
        } catch (Exception ignored) {}
        return uri.getLastPathSegment();
    }

    private byte[] read(Uri uri) throws Exception {
        try (InputStream is = getContext().getContentResolver().openInputStream(uri)) {
            if (is == null) throw new Exception("leer");
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[65536];
            int n, total = 0;
            while ((n = is.read(buf)) > 0) {
                total += n;
                if (total > MAX_BYTES) return null;
                bos.write(buf, 0, n);
            }
            return bos.toByteArray();
        }
    }
}
