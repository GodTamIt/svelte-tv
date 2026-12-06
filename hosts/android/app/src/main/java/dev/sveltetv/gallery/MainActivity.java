// SPDX-License-Identifier: BSD-2-Clause

package dev.sveltetv.gallery;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.IOException;

public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private WebView webView;

    @Override
    @SuppressLint("SetJavaScriptEnabled")
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        webView = new WebView(this);
        // The gallery's clear color, so the WebView doesn't flash white before first paint.
        webView.setBackgroundColor(0xFF07080B);
        webView.getSettings().setJavaScriptEnabled(true);
        webView.getSettings().setDomStorageEnabled(true);
        webView.getSettings().setAllowFileAccess(false);
        webView.getSettings().setAllowContentAccess(false);
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                String path = url.getPath();
                if (isGallery(url) && path != null && path.matches("/[A-Za-z0-9._/-]+") && !path.contains("..")) {
                    String type = mimeType(path);
                    try {
                        return new WebResourceResponse(type, type.startsWith("image/") ? null : "UTF-8",
                            getAssets().open(path.substring(1)));
                    } catch (IOException ignored) { }
                }
                return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", null, null);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !isGallery(request.getUrl());
            }
        });
        setContentView(webView);
        webView.requestFocus();
        webView.loadUrl("https://" + HOST + "/index.html");
    }

    // Serve bundled assets on a secure origin without granting file:// cross-origin access.
    private static boolean isGallery(Uri url) {
        return "https".equals(url.getScheme()) && HOST.equals(url.getEncodedAuthority());
    }

    private static String mimeType(String path) {
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".js")) return "application/javascript";
        if (path.endsWith(".json")) return "application/json";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".css")) return "text/css";
        return "text/plain";
    }

    @Override
    public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused) {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
        }
    }

    @Override
    public void onBackPressed() {
        webView.evaluateJavascript("document.dispatchEvent(new KeyboardEvent('keydown', "
            + "{key:'Backspace',bubbles:true,cancelable:true}))", unhandled -> {
                if (!"false".equals(unhandled)) {
                    finish();
                } else if (!isFinishing()) {
                    webView.evaluateJavascript("document.dispatchEvent(new KeyboardEvent('keyup', "
                        + "{key:'Backspace',bubbles:true,cancelable:true}))", null);
                }
            });
    }

    @Override
    protected void onPause() {
        webView.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        webView.onResume();
    }

    @Override
    protected void onDestroy() {
        setContentView(new View(this));
        webView.destroy();
        super.onDestroy();
    }
}
