package app.kestrel.folio.widget;

import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.webkit.CookieManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.concurrent.Executors;

/**
 * Capacitor bridge syncing the authenticated app's read-only widget token,
 * gain color scheme, persistent WebView cookies, and deep-link routes with
 * the native Home Screen Portfolio Widget.
 */
@CapacitorPlugin(name = "KestrelWidget")
public class WidgetSyncPlugin extends Plugin {

    @PluginMethod
    public void syncCredentials(PluginCall call) {
        Context context = getContext().getApplicationContext();
        String serverUrl = call.getString("serverUrl", "");
        String widgetToken = call.getString("widgetToken", "");
        String gainScheme = call.getString("gainScheme", "green-up");

        // Flush persistent 400-day session cookie immediately to SQLite disk
        try {
            CookieManager.getInstance().flush();
        } catch (Throwable ignored) {}

        WidgetStore.saveCredentials(context, serverUrl, widgetToken, gainScheme);
        WidgetRefreshWorker.ensureHourlySchedule(context);

        Executors.newSingleThreadExecutor().execute(() ->
            WidgetRefreshWorker.syncWidgetsNow(
                context,
                AppWidgetManager.INVALID_APPWIDGET_ID,
                true
            )
        );
        call.resolve();
    }

    @PluginMethod
    public void syncGainScheme(PluginCall call) {
        Context context = getContext().getApplicationContext();
        String gainScheme = call.getString("gainScheme", "green-up");
        WidgetStore.saveGainScheme(context, gainScheme);
        PortfolioWidgetProvider.renderAllWidgets(context, true);
        call.resolve();
    }

    @PluginMethod
    public void refreshWidgets(PluginCall call) {
        Context context = getContext().getApplicationContext();
        Executors.newSingleThreadExecutor().execute(() ->
            WidgetRefreshWorker.syncWidgetsNow(
                context,
                AppWidgetManager.INVALID_APPWIDGET_ID,
                true
            )
        );
        call.resolve();
    }

    @PluginMethod
    public void clearCredentials(PluginCall call) {
        Context context = getContext().getApplicationContext();
        try {
            CookieManager.getInstance().flush();
        } catch (Throwable ignored) {}
        WidgetStore.clearCredentials(context);
        call.resolve();
    }

    @PluginMethod
    public void consumePendingRoute(PluginCall call) {
        Context context = getContext().getApplicationContext();
        String route = WidgetStore.consumePendingRoute(context);
        JSObject ret = new JSObject();
        ret.put("path", route);
        call.resolve(ret);
    }
}
