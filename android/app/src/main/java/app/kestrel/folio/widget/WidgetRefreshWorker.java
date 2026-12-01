package app.kestrel.folio.widget;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import androidx.annotation.NonNull;
import androidx.work.Constraints;
import androidx.work.Data;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;

/**
 * Passive, OS-batched background sync worker for the Kestrel Portfolio Widget:
 *  - Scheduled every 60 minutes with a 15-minute flex window so Android
 *    coalesces the ~2 KB HTTPS fetch with existing radio wakeups.
 *  - Respects `requiresBatteryNotLow(true)` on periodic ticks so Battery Saver
 *    never drains power.
 *  - Compares `contentHash` to skip `ListView` re-binds when markets are closed.
 */
public class WidgetRefreshWorker extends Worker {
    public static final String PERIODIC_WORK_NAME = "kestrel_widget_hourly_sync";
    private static final String IMMEDIATE_WORK_PREFIX = "kestrel_widget_immediate_";

    public static final String KEY_TARGET_WIDGET_ID = "target_widget_id";
    public static final String KEY_IS_MANUAL = "is_manual";

    public WidgetRefreshWorker(
        @NonNull Context context,
        @NonNull WorkerParameters params
    ) {
        super(context, params);
    }

    public static void ensureHourlySchedule(Context context) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(context);
        int[] ids = mgr.getAppWidgetIds(
            new ComponentName(context, PortfolioWidgetProvider.class)
        );
        if (ids == null || ids.length == 0) {
            cancelHourlySchedule(context);
            return;
        }

        Constraints constraints = new Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .setRequiresBatteryNotLow(true)
            .build();

        PeriodicWorkRequest periodicRequest = new PeriodicWorkRequest.Builder(
            WidgetRefreshWorker.class,
            60,
            TimeUnit.MINUTES,
            15,
            TimeUnit.MINUTES
        )
            .setConstraints(constraints)
            .build();

        WorkManager.getInstance(context).enqueueUniquePeriodicWork(
            PERIODIC_WORK_NAME,
            ExistingPeriodicWorkPolicy.KEEP,
            periodicRequest
        );
    }

    public static void cancelHourlySchedule(Context context) {
        WorkManager.getInstance(context).cancelUniqueWork(PERIODIC_WORK_NAME);
    }

    public static void enqueueImmediate(
        Context context,
        int targetWidgetId,
        boolean isManual
    ) {
        Constraints constraints = new Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build();

        Data input = new Data.Builder()
            .putInt(KEY_TARGET_WIDGET_ID, targetWidgetId)
            .putBoolean(KEY_IS_MANUAL, isManual)
            .build();

        OneTimeWorkRequest request = new OneTimeWorkRequest.Builder(
            WidgetRefreshWorker.class
        )
            .setConstraints(constraints)
            .setInputData(input)
            .build();

        String workName = IMMEDIATE_WORK_PREFIX
            + (targetWidgetId == AppWidgetManager.INVALID_APPWIDGET_ID
                ? "all"
                : targetWidgetId);

        WorkManager.getInstance(context).enqueueUniqueWork(
            workName,
            ExistingWorkPolicy.REPLACE,
            request
        );
    }

    @NonNull
    @Override
    public Result doWork() {
        Context context = getApplicationContext();
        int targetWidgetId = getInputData().getInt(
            KEY_TARGET_WIDGET_ID,
            AppWidgetManager.INVALID_APPWIDGET_ID
        );
        boolean isManual = getInputData().getBoolean(KEY_IS_MANUAL, false);

        syncWidgetsNow(context, targetWidgetId, isManual);
        return Result.success();
    }

    /**
     * Shared synchronous fetch routine callable from both `WidgetRefreshWorker`
     * and `PortfolioWidgetProvider`'s `goAsync()` manual refresh thread.
     */
    public static void syncWidgetsNow(
        Context context,
        int singleWidgetId,
        boolean forceUiRefresh
    ) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(context);
        int[] widgetIds;
        if (singleWidgetId != AppWidgetManager.INVALID_APPWIDGET_ID) {
            widgetIds = new int[] { singleWidgetId };
        } else {
            widgetIds = mgr.getAppWidgetIds(
                new ComponentName(context, PortfolioWidgetProvider.class)
            );
        }

        if (widgetIds == null || widgetIds.length == 0) {
            return;
        }

        JSONObject sharedBundle = null;
        boolean attemptedNetworkFetch = false;

        for (int appWidgetId : widgetIds) {
            String previousHash = WidgetStore.getContentHash(context, appWidgetId);
            String requestedPortfolioId = WidgetStore.getPortfolioId(
                context,
                appWidgetId
            );
            String requestKey =
                requestedPortfolioId == null ? "" : requestedPortfolioId;

            try {
                if (!attemptedNetworkFetch) {
                    attemptedNetworkFetch = true;
                    sharedBundle = WidgetHttpClient.fetchPortfolioSnapshot(
                        context,
                        requestKey
                    );
                }

                WidgetStore.setSyncing(context, appWidgetId, false);

                if (sharedBundle == null) {
                    // 401 Unauthorized: prompt user cleanly to open app once
                    PortfolioWidgetProvider.renderWidget(context, mgr, appWidgetId);
                    continue;
                }

                JSONObject payload = resolveScopedPayloadForWidget(
                    sharedBundle,
                    requestKey
                );
                String newHash = payload.optString("contentHash", "");
                boolean contentChanged =
                    newHash.isEmpty() || !newHash.equals(previousHash);

                WidgetStore.saveSnapshot(context, appWidgetId, payload);

                if (contentChanged || forceUiRefresh) {
                    PortfolioWidgetProvider.renderWidget(context, mgr, appWidgetId);
                }
                if (contentChanged) {
                    PortfolioWidgetProvider.notifyLegacyListChangedIfNeeded(
                        mgr,
                        appWidgetId
                    );
                }
            } catch (Exception ignored) {
                WidgetStore.setSyncing(context, appWidgetId, false);
                if (forceUiRefresh) {
                    PortfolioWidgetProvider.renderWidget(context, mgr, appWidgetId);
                }
            }
        }
    }

    private static JSONObject resolveScopedPayloadForWidget(
        JSONObject bundle,
        String requestedPortfolioId
    ) {
        if (requestedPortfolioId == null || requestedPortfolioId.isEmpty()) {
            return bundle;
        }
        JSONObject allSnapshots = bundle.optJSONObject("snapshotsByPortfolio");
        if (allSnapshots == null) {
            return bundle;
        }
        JSONObject scoped = allSnapshots.optJSONObject(requestedPortfolioId);
        if (scoped == null) {
            return bundle;
        }
        try {
            JSONObject merged = new JSONObject(scoped.toString());
            if (bundle.has("portfolios")) {
                merged.put("portfolios", bundle.optJSONArray("portfolios"));
            }
            merged.put("snapshotsByPortfolio", allSnapshots);
            return merged;
        } catch (Exception ex) {
            return bundle;
        }
    }
}
