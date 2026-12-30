package de.phil07.tripplaner;

import android.app.AlertDialog;
import android.app.Dialog;
import android.content.Context;
import android.net.Uri;
import android.os.Message;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JsResult;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebChromeClient;

// Neue Fenster (window.open) der Web-Oberfläche:
// - Anmeldefenster von Puter öffnen sich IN der App (eigenes Vollbild-Fenster). Nur so kann das
//   Fenster die Anmeldung per window.opener an die Puter-Brücke zurückgeben.
// - Alles andere (Google Maps, Websuche, Links …) geht wie bisher an die passende App bzw. den Browser.
public class PopupChromeClient extends BridgeWebChromeClient {
    private final Bridge bridge;

    public PopupChromeClient(Bridge bridge) {
        super(bridge);
        this.bridge = bridge;
    }

    static boolean isPuter(Uri uri) {
        String host = uri == null ? null : uri.getHost();
        if (host == null) return false;
        host = host.toLowerCase();
        return host.equals("puter.com") || host.endsWith(".puter.com") || host.endsWith(".puter.site") || host.endsWith(".puter.app");
    }

    // Rückfragen (confirm) mit „Abbrechen“ in der App-Sprache; Capacitor zeigt sonst immer „Cancel“
    @Override
    public boolean onJsConfirm(WebView view, String url, String message, final JsResult result) {
        if (bridge.getActivity().isFinishing()) return true;
        new AlertDialog.Builder(view.getContext())
            .setMessage(message)
            .setPositiveButton("OK", (d, which) -> result.confirm())
            .setNegativeButton(AppPermissionsPlugin.text(view.getContext(), R.string.dlg_cancel), (d, which) -> result.cancel())
            .setOnCancelListener(d -> result.cancel())
            .show();
        return true;
    }

    @Override
    public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
        Context ctx = view.getContext();
        final WebView popup = new WebView(ctx);
        WebSettings s = popup.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setSupportMultipleWindows(false);
        s.setUserAgentString(view.getSettings().getUserAgentString());
        CookieManager.getInstance().setAcceptThirdPartyCookies(popup, true);
        final Dialog dialog = new Dialog(ctx, android.R.style.Theme_DeviceDefault_NoActionBar);
        final boolean[] decided = { false };

        popup.setWebViewClient(new WebViewClient() {
            // Beim ersten Ziel entscheiden: Puter im Fenster zeigen, alles andere nach außen geben.
            private boolean route(Uri uri) {
                if (decided[0]) return false;
                if (uri == null || "about".equals(uri.getScheme())) return false;
                decided[0] = true;
                if (isPuter(uri)) {
                    dialog.show();
                    return false;
                }
                bridge.launchIntent(uri);
                popup.post(() -> { popup.stopLoading(); popup.destroy(); });
                return true;
            }
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                return route(req.getUrl());
            }
            @Override
            public void onPageStarted(WebView v, String url, android.graphics.Bitmap favicon) {
                if (!decided[0]) route(Uri.parse(url));
                super.onPageStarted(v, url, favicon);
            }
        });
        popup.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onCloseWindow(WebView w) {
                if (dialog.isShowing()) dialog.dismiss();
            }
        });
        dialog.setContentView(popup, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        dialog.setOnDismissListener(d -> popup.destroy());

        WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMsg.obj;
        transport.setWebView(popup);
        resultMsg.sendToTarget();
        return true;
    }
}
