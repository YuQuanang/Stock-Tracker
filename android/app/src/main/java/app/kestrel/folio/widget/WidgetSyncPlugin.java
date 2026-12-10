package app.kestrel.folio.widget;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.webkit.CookieManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Capacitor bridge syncing the authenticated app's read-only widget token,
 * selected widget portfolio, gain color scheme, persistent WebView cookies,
 * and deep-link routes with the native Home Screen Portfolio Widget.
 */
@CapacitorPlugin(name = "KestrelWidget")
public class WidgetSyncPlugin extends Plugin {
    private static final ExecutorService SYNC_EXECUTOR =
        Executors.newSingleThreadExecutor();

    @PluginMethod
    public void syncCredentials(PluginCall call) {
        Context context = getContext().getApplicationContext();
        String serverUrl = call.getString("serverUrl", "");
        String widgetToken = call.getString("widgetToken", "");
        String gainScheme = call.getString("gainScheme", "green-up");
        String portfolioId = call.getString("widgetPortfolioId", "");
        String portfolioName = call.getString("widgetPortfolioName", "");

        // Flush persistent 400-day session cookie immediately to SQLite disk
        try {
            CookieManager.getInstance().flush();
        } catch (Throwable ignored) {}

        WidgetStore.saveCredentials(context, serverUrl, widgetToken, gainScheme);
        if (
            portfolioId != null
                && !portfolioId.trim().isEmpty()
                && WidgetStore.getGlobalWidgetPortfolioId(context).isEmpty()
        ) {
            AppWidgetManager mgr = AppWidgetManager.getInstance(context);
            int[] ids = mgr.getAppWidgetIds(
                new ComponentName(context, PortfolioWidgetProvider.class)
            );
            WidgetStore.setGlobalWidgetPortfolio(
                context,
                ids,
                portfolioId,
                portfolioName
            );
        }
        WidgetRefreshWorker.ensureHourlySchedule(context);

        SYNC_EXECUTOR.execute(() ->
            WidgetRefreshWorker.syncWidgetsNow(
                context,
                AppWidgetManager.INVALID_APPWIDGET_ID,
                true
            )
        );
        call.resolve();
    }

    @PluginMethod
    public void setWidgetPortfolio(PluginCall call) {
        Context context = getContext().getApplicationContext();
        String portfolioId = call.getString("portfolioId", "all");
        String portfolioName = call.getString("portfolioName", "All Portfolios");

        AppWidgetManager mgr = AppWidgetManager.getInstance(context);
        int[] ids = mgr.getAppWidgetIds(
            new ComponentName(context, PortfolioWidgetProvider.class)
        );

        boolean hydrated = WidgetStore.setGlobalWidgetPortfolio(
            context,
            ids,
            portfolioId,
            portfolioName
        );
        PortfolioWidgetProvider.renderAllWidgets(context, true);
        WidgetRefreshWorker.ensureHourlySchedule(context);

        // Refresh quietly in the background if cache wasn't warm yet (or to keep live prices fresh)
        final boolean forceUi = !hydrated;
        SYNC_EXECUTOR.execute(() ->
            WidgetRefreshWorker.syncWidgetsNow(
                context,
                AppWidgetManager.INVALID_APPWIDGET_ID,
                forceUi
            )
        );

        JSObject ret = new JSObject();
        ret.put("hydrated", hydrated);
        call.resolve(ret);
    }

    @PluginMethod
    public void getWidgetPortfolio(PluginCall call) {
        Context context = getContext().getApplicationContext();
        JSObject ret = new JSObject();
        ret.put("portfolioId", WidgetStore.getGlobalWidgetPortfolioId(context));
        ret.put("portfolioName", WidgetStore.getGlobalWidgetPortfolioName(context));
        call.resolve(ret);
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
        SYNC_EXECUTOR.execute(() ->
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
