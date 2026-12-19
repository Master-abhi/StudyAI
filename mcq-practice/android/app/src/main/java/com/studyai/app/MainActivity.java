package com.studyai.app;

import android.content.pm.ActivityInfo;
import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.widget.FrameLayout;
import androidx.activity.OnBackPressedCallback;
import androidx.core.splashscreen.SplashScreen;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;

public class MainActivity extends BridgeActivity {
    private View customVideoView = null;
    private WebChromeClient.CustomViewCallback customViewCallback = null;
    private FrameLayout fullscreenContainer = null;
    private boolean isJsLandscapeFullscreen = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        SplashScreen.installSplashScreen(this);
        super.onCreate(savedInstanceState);
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
        // Ensure webview content respects system status bar & does not get drawn behind it
        WindowCompat.setDecorFitsSystemWindows(getWindow(), true);

        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            webView.addJavascriptInterface(new AndroidVideoBridge(), "AndroidVideoBridge");
            webView.setWebChromeClient(new BridgeWebChromeClient(getBridge()) {
                @Override
                public void onShowCustomView(View view, CustomViewCallback callback) {
                    enterCustomVideoFullscreen(view, callback);
                }

                @Override
                public void onHideCustomView() {
                    exitCustomVideoFullscreen();
                }
            });
        }

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (customVideoView != null) {
                    exitCustomVideoFullscreen();
                    return;
                }
                if (isJsLandscapeFullscreen) {
                    exitLandscapeModeOnly();
                    return;
                }
                setEnabled(false);
                getOnBackPressedDispatcher().onBackPressed();
                setEnabled(true);
            }
        });
    }

    private void setImmersiveFullscreen(boolean enabled) {
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (enabled) {
            WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            if (controller != null) {
                controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                controller.hide(WindowInsetsCompat.Type.systemBars());
            }
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
        } else {
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            if (controller != null) {
                controller.show(WindowInsetsCompat.Type.systemBars());
            }
            WindowCompat.setDecorFitsSystemWindows(getWindow(), true);
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
        }
    }

    private void enterCustomVideoFullscreen(View view, WebChromeClient.CustomViewCallback callback) {
        runOnUiThread(() -> {
            if (customVideoView != null) {
                if (callback != null) callback.onCustomViewHidden();
                return;
            }

            customVideoView = view;
            customViewCallback = callback;

            FrameLayout decorView = (FrameLayout) getWindow().getDecorView();
            fullscreenContainer = new FrameLayout(this);
            fullscreenContainer.setBackgroundColor(Color.BLACK);
            fullscreenContainer.addView(
                view,
                new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                )
            );
            decorView.addView(
                fullscreenContainer,
                new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                )
            );

            setImmersiveFullscreen(true);
        });
    }

    private void exitCustomVideoFullscreen() {
        runOnUiThread(() -> {
            if (customVideoView == null) return;

            FrameLayout decorView = (FrameLayout) getWindow().getDecorView();
            if (fullscreenContainer != null) {
                fullscreenContainer.removeAllViews();
                decorView.removeView(fullscreenContainer);
                fullscreenContainer = null;
            }
            customVideoView = null;

            if (customViewCallback != null) {
                WebChromeClient.CustomViewCallback cb = customViewCallback;
                customViewCallback = null;
                cb.onCustomViewHidden();
            }

            isJsLandscapeFullscreen = false;
            setImmersiveFullscreen(false);
        });
    }

    private void exitLandscapeModeOnly() {
        runOnUiThread(() -> {
            isJsLandscapeFullscreen = false;
            setImmersiveFullscreen(false);
            if (getBridge() != null && getBridge().getWebView() != null) {
                getBridge().getWebView().evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('android-exit-landscape-fullscreen'));",
                    null
                );
            }
        });
    }

    @Override
    public void onDestroy() {
        if (customVideoView != null) {
            exitCustomVideoFullscreen();
        } else if (isJsLandscapeFullscreen) {
            isJsLandscapeFullscreen = false;
            setImmersiveFullscreen(false);
        }
        super.onDestroy();
    }

    public class AndroidVideoBridge {
        @JavascriptInterface
        public void setLandscapeFullscreen(boolean enabled) {
            runOnUiThread(() -> {
                isJsLandscapeFullscreen = enabled;
                setImmersiveFullscreen(enabled);
            });
        }
    }
}
