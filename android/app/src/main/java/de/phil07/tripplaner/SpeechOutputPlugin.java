package de.phil07.tripplaner;

import android.os.Bundle;
import android.speech.tts.TextToSpeech;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

// Vorlesen (Übersetzer, Phrasen, Notfall): Die Android-WebView bringt keine Web-Sprachausgabe
// mit, daher spricht die App über die Sprachausgabe des Systems (meist Google).
@CapacitorPlugin(name = "SpeechOutput")
public class SpeechOutputPlugin extends Plugin {

    private TextToSpeech tts;
    private boolean ready = false;
    private final List<PluginCall> pending = new ArrayList<>();

    private void ensure() {
        if (tts != null) return;
        tts = new TextToSpeech(getContext(), status -> {
            ready = status == TextToSpeech.SUCCESS;
            List<PluginCall> calls = new ArrayList<>(pending);
            pending.clear();
            for (PluginCall c : calls) {
                if (ready) doSpeak(c); else c.reject(getContext().getString(R.string.err_no_speech_output), "UNAVAILABLE");
            }
        });
    }

    @PluginMethod
    public void speak(PluginCall call) {
        if (call.getString("text", "").isEmpty()) { call.reject(getContext().getString(R.string.err_no_text), "EMPTY"); return; }
        ensure();
        if (ready) doSpeak(call); else pending.add(call);
    }

    private void doSpeak(PluginCall call) {
        String text = call.getString("text", "");
        String lang = call.getString("lang", "ja-JP");
        Locale loc = Locale.forLanguageTag(lang);
        int res = tts.setLanguage(loc);
        if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
            call.reject(getContext().getString(R.string.err_no_voice) + " " + lang, "NO_VOICE");
            return;
        }
        Float rate = call.getFloat("rate", 0.9f);
        tts.setSpeechRate(rate == null ? 0.9f : rate);
        int r = tts.speak(text, TextToSpeech.QUEUE_FLUSH, new Bundle(), "tp-" + System.currentTimeMillis());
        if (r == TextToSpeech.ERROR) { call.reject(getContext().getString(R.string.err_speak), "ERROR"); return; }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        if (tts != null) tts.stop();
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        if (tts != null) { tts.stop(); tts.shutdown(); tts = null; }
        super.handleOnDestroy();
    }
}
