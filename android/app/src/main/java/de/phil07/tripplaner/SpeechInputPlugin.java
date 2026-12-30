package de.phil07.tripplaner;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.speech.RecognizerIntent;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.ArrayList;

// Spracheingabe für den Übersetzer: öffnet den Android-Spracheingabe-Dialog (Google) und gibt den
// erkannten Text zurück. Die WebView selbst kann keine Spracherkennung; der Dialog braucht keine
// Mikrofon-Berechtigung der App, das Mikrofon nutzt die Google-App.
@CapacitorPlugin(name = "SpeechInput")
public class SpeechInputPlugin extends Plugin {

    @PluginMethod
    public void listen(PluginCall call) {
        String lang = call.getString("lang", "de-DE");
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, lang);
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        String prompt = call.getString("prompt");
        if (prompt != null) intent.putExtra(RecognizerIntent.EXTRA_PROMPT, prompt);
        try {
            startActivityForResult(call, intent, "onSpeechResult");
        } catch (ActivityNotFoundException e) {
            call.reject(getContext().getString(R.string.err_no_speech_input), "UNAVAILABLE");
        }
    }

    @ActivityCallback
    private void onSpeechResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject ret = new JSObject();
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            ret.put("text", "");
            ret.put("cancelled", true);
            call.resolve(ret);
            return;
        }
        ArrayList<String> list = result.getData().getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
        ret.put("text", list != null && !list.isEmpty() ? list.get(0) : "");
        ret.put("cancelled", false);
        call.resolve(ret);
    }
}
