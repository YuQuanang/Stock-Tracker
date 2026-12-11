package app.kestrel.folio;

import android.content.Intent;
import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.webkit.CookieManager;
import android.webkit.WebView;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import app.kestrel.folio.widget.WidgetStore;
import app.kestrel.folio.widget.WidgetSyncPlugin;
import com.getcapacitor.BridgeActivity;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    public static final String EXTRA_TARGET_PATH = "kestrel_target_path";
    private static final int KESTREL_BG = Color.parseColor("#0E1117");

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(WidgetSyncPlugin.class);
        captureTargetRouteFromIntent(getIntent(), false);
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        if (window != null) {
            WindowCompat.setDecorFitsSystemWindows(window, false);
            window.getDecorView().setBackgroundColor(KESTREL_BG);
            window.setStatusBarColor(KESTREL_BG);
            window.setNavigationBarColor(KESTREL_BG);
            WindowInsetsControllerCompat controller =
                WindowCompat.getInsetsController(window, window.getDecorView());
            controller.setAppearanceLightStatusBars(false);
            controller.setAppearanceLightNavigationBars(false);
        }

        // Single authoritative insets handler for the Activity (`SystemBars.insetsHandling`
        // is disabled in capacitor.config.ts so `decorView` never double-pads):
        //  1. Pads `contentView` by `systemBars | displayCutout` on top/left/right and
        //     `max(systemBars.bottom, ime.bottom)` on bottom so the WebView sits cleanly
        //     between the status bar and either the navigation bar or open keyboard.
        //  2. Zeroes `systemBars`, `displayCutout`, and `ime` in the insets forwarded to
        //     the WebView so Chromium >= 139/140 never double-applies safe-area CSS insets
        //     or shrinks/pans `visualViewport` a second time inside the resized WebView.
        View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            contentView.setBackgroundColor(KESTREL_BG);
            ViewCompat.setOnApplyWindowInsetsListener(contentView, (view, windowInsets) -> {
                Insets systemBars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars()
                        | WindowInsetsCompat.Type.displayCutout()
                );
                Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
                int bottomInset = Math.max(systemBars.bottom, ime.bottom);
                view.setPadding(
                    systemBars.left,
                    systemBars.top,
                    systemBars.right,
                    bottomInset
                );

                return new WindowInsetsCompat.Builder(windowInsets)
                    .setInsets(
                        WindowInsetsCompat.Type.systemBars()
                            | WindowInsetsCompat.Type.displayCutout(),
                        Insets.NONE
                    )
                    .setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE)
                    .setVisible(WindowInsetsCompat.Type.ime(), false)
                    .build();
            });
            ViewCompat.requestApplyInsets(contentView);
        }

        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            webView.setBackgroundColor(KESTREL_BG);
            webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
            webView.setVerticalScrollBarEnabled(false);
            CookieManager.getInstance().setAcceptCookie(true);
            CookieManager.getInstance().setAcceptThirdPartyCookies(webView, false);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        captureTargetRouteFromIntent(intent, true);
    }

    private void captureTargetRouteFromIntent(Intent intent, boolean dispatchToWarmWebView) {
        if (intent == null) {
            return;
        }
        String targetPath = intent.getStringExtra(EXTRA_TARGET_PATH);
        if (targetPath == null || !targetPath.startsWith("/")) {
            return;
        }
        intent.removeExtra(EXTRA_TARGET_PATH);

        if (dispatchToWarmWebView && getBridge() != null && getBridge().getWebView() != null) {
            final String safePathJson = JSONObject.quote(targetPath);
            getBridge().getWebView().post(() ->
                getBridge().getWebView().evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('kestrel:navigate',{detail:{path:"
                        + safePathJson
                        + "}}));",
                    null
                )
            );
        } else {
            WidgetStore.setPendingRoute(this, targetPath);
        }
    }

    @Override
    public void onPause() {
        CookieManager.getInstance().flush();
        super.onPause();
    }

    @Override
    public void onStop() {
        CookieManager.getInstance().flush();
        super.onStop();
    }
}
