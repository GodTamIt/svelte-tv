// SPDX-License-Identifier: BSD-2-Clause

package dev.sveltetv.gallery;

import android.annotation.SuppressLint;
import android.annotation.TargetApi;
import android.app.Activity;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;
import java.io.IOException;

public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private WebView webView;
    private Runnable unregisterBack;
    private boolean backPending;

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
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            unregisterBack = Api33.registerBack(this, this::handleBack);
        }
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
    public boolean dispatchKeyEvent(KeyEvent event) {
        String key = mediaKey(event.getKeyCode());
        int action = event.getAction();
        if (key != null && (action == KeyEvent.ACTION_DOWN || action == KeyEvent.ACTION_UP)
                && webView != null && !isFinishing()) {
            boolean down = action == KeyEvent.ACTION_DOWN;
            webView.evaluateJavascript(keyEvent(key, down, down && event.getRepeatCount() > 0), null);
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    private static String mediaKey(int keyCode) {
        switch (keyCode) {
            case KeyEvent.KEYCODE_MEDIA_PLAY: return "MediaPlay";
            case KeyEvent.KEYCODE_MEDIA_PAUSE: return "MediaPause";
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE: return "MediaPlayPause";
            case KeyEvent.KEYCODE_MEDIA_STOP: return "MediaStop";
            case KeyEvent.KEYCODE_MEDIA_NEXT: return "MediaTrackNext";
            case KeyEvent.KEYCODE_MEDIA_PREVIOUS: return "MediaTrackPrevious";
            case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD: return "MediaFastForward";
            case KeyEvent.KEYCODE_MEDIA_REWIND: return "MediaRewind";
            case KeyEvent.KEYCODE_MEDIA_RECORD: return "MediaRecord";
            default: return null;
        }
    }

    private static String keyEvent(String key, boolean down, boolean repeat) {
        return "document.dispatchEvent(new KeyboardEvent('" + (down ? "keydown" : "keyup")
            + "',{key:'" + key + "',bubbles:true,cancelable:true,repeat:" + repeat + "}))";
    }

    @Override
    public void onBackPressed() {
        handleBack();
    }

    private void handleBack() {
        WebView view = webView;
        if (view == null || isFinishing() || backPending) return;
        backPending = true;
        // Keep release in the same evaluation so it can't reach a different page.
        view.evaluateJavascript("(function(){if (" + keyEvent("Backspace", true, false)
            + ") return true;" + keyEvent("Backspace", false, false) + ";return false;})()", unhandled -> {
                backPending = false;
                if (webView == view && !isFinishing() && !"false".equals(unhandled)) {
                    finish();
                }
            });
    }

    @TargetApi(Build.VERSION_CODES.TIRAMISU)
    private static final class Api33 {
        static Runnable registerBack(Activity activity, Runnable handleBack) {
            OnBackInvokedDispatcher dispatcher = activity.getOnBackInvokedDispatcher();
            OnBackInvokedCallback callback = handleBack::run;
            dispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, callback);
            return () -> dispatcher.unregisterOnBackInvokedCallback(callback);
        }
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
        WebView view = webView;
        webView = null;
        if (unregisterBack != null) {
            unregisterBack.run();
            unregisterBack = null;
        }
        setContentView(new View(this));
        view.destroy();
        super.onDestroy();
    }
}
