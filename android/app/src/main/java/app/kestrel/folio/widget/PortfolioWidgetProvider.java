package app.kestrel.folio.widget;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;
import app.kestrel.folio.MainActivity;
import app.kestrel.folio.R;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Passive 4-wide Android Home Screen AppWidget for Kestrel:
 *  - Sits at 0% CPU / 0fps on the home screen between updates.
 *  - Instant (<16ms) offline toggle between TOTAL and DAILY change columns.
 *  - Instant manual refresh (`↻`) via `goAsync()` + hourly OS-batched sync.
 */
public class PortfolioWidgetProvider extends AppWidgetProvider {
    public static final String ACTION_MANUAL_REFRESH =
        "app.kestrel.folio.widget.ACTION_MANUAL_REFRESH";
    public static final String ACTION_TOGGLE_CHANGE_MODE =
        "app.kestrel.folio.widget.ACTION_TOGGLE_CHANGE_MODE";
    public static final String ACTION_SORT_VALUE =
        "app.kestrel.folio.widget.ACTION_SORT_VALUE";
    public static final String ACTION_SORT_SHARES =
        "app.kestrel.folio.widget.ACTION_SORT_SHARES";
    public static final String ACTION_TOGGLE_PRIVACY_MASK =
        "app.kestrel.folio.widget.ACTION_TOGGLE_PRIVACY_MASK";

    private static final ExecutorService REFRESH_EXECUTOR =
        Executors.newSingleThreadExecutor();

    @Override
    public void onEnabled(Context context) {
        super.onEnabled(context);
        WidgetRefreshWorker.ensureHourlySchedule(context);
    }

    @Override
    public void onDisabled(Context context) {
        super.onDisabled(context);
        WidgetRefreshWorker.cancelHourlySchedule(context);
    }

    @Override
    public void onDeleted(Context context, int[] appWidgetIds) {
        super.onDeleted(context, appWidgetIds);
        for (int id : appWidgetIds) {
            WidgetStore.deleteWidgetState(context, id);
        }
        WidgetRefreshWorker.ensureHourlySchedule(context);
    }

    @Override
    public void onUpdate(
        Context context,
        AppWidgetManager appWidgetManager,
        int[] appWidgetIds
    ) {
        WidgetRefreshWorker.ensureHourlySchedule(context);
        for (int appWidgetId : appWidgetIds) {
            renderWidget(context, appWidgetManager, appWidgetId);
        }
        WidgetRefreshWorker.enqueueImmediate(
            context,
            AppWidgetManager.INVALID_APPWIDGET_ID,
            false
        );
    }

    @Override
    public void onAppWidgetOptionsChanged(
        Context context,
        AppWidgetManager appWidgetManager,
        int appWidgetId,
        Bundle newOptions
    ) {
        super.onAppWidgetOptionsChanged(
            context,
            appWidgetManager,
            appWidgetId,
            newOptions
        );
        renderWidget(context, appWidgetManager, appWidgetId);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (intent == null || intent.getAction() == null) {
            return;
        }

        String action = intent.getAction();
        int appWidgetId = intent.getIntExtra(
            AppWidgetManager.EXTRA_APPWIDGET_ID,
            AppWidgetManager.INVALID_APPWIDGET_ID
        );

        if (ACTION_TOGGLE_CHANGE_MODE.equals(action)
            && appWidgetId != AppWidgetManager.INVALID_APPWIDGET_ID) {
            boolean hasExtended = snapshotHasExtendedData(
                WidgetStore.getSnapshotJson(context, appWidgetId)
            );
            WidgetStore.toggleChangeMode(context, appWidgetId, hasExtended);
            AppWidgetManager mgr = AppWidgetManager.getInstance(context);
            renderWidget(context, mgr, appWidgetId);
            notifyLegacyListChangedIfNeeded(mgr, appWidgetId);
            return;
        }

        if (ACTION_SORT_VALUE.equals(action)
            && appWidgetId != AppWidgetManager.INVALID_APPWIDGET_ID) {
            WidgetStore.cycleSortColumn(context, appWidgetId, "value");
            AppWidgetManager mgr = AppWidgetManager.getInstance(context);
            renderWidget(context, mgr, appWidgetId);
            notifyLegacyListChangedIfNeeded(mgr, appWidgetId);
            return;
        }

        if (ACTION_SORT_SHARES.equals(action)
            && appWidgetId != AppWidgetManager.INVALID_APPWIDGET_ID) {
            WidgetStore.cycleSortColumn(context, appWidgetId, "shares");
            AppWidgetManager mgr = AppWidgetManager.getInstance(context);
            renderWidget(context, mgr, appWidgetId);
            notifyLegacyListChangedIfNeeded(mgr, appWidgetId);
            return;
        }

        if (ACTION_TOGGLE_PRIVACY_MASK.equals(action)
            && appWidgetId != AppWidgetManager.INVALID_APPWIDGET_ID) {
            WidgetStore.toggleValueMasked(context, appWidgetId);
            AppWidgetManager mgr = AppWidgetManager.getInstance(context);
            renderWidget(context, mgr, appWidgetId);
            return;
        }

        if (ACTION_MANUAL_REFRESH.equals(action)
            && appWidgetId != AppWidgetManager.INVALID_APPWIDGET_ID) {
            WidgetStore.setSyncing(context, appWidgetId, true);
            AppWidgetManager mgr = AppWidgetManager.getInstance(context);
            renderWidget(context, mgr, appWidgetId);

            final PendingResult pendingResult = goAsync();
            final Context appContext = context.getApplicationContext();
            REFRESH_EXECUTOR.execute(() -> {
                try {
                    WidgetRefreshWorker.syncWidgetsNow(appContext, appWidgetId, true);
                } finally {
                    pendingResult.finish();
                }
            });
        }
    }

    public static boolean snapshotHasExtendedData(String rawSnapshot) {
        if (rawSnapshot == null || rawSnapshot.isEmpty()) {
            return false;
        }
        try {
            JSONObject root = new JSONObject(rawSnapshot);
            JSONObject summary = root.optJSONObject("summary");
            if (summary != null && !summary.isNull("extendedSessionLabel")) {
                String label = summary.optString("extendedSessionLabel", "");
                if (!label.isEmpty()) {
                    return true;
                }
            }
            JSONArray holdings = root.optJSONArray("holdings");
            if (holdings != null) {
                for (int i = 0; i < holdings.length(); i++) {
                    JSONObject item = holdings.optJSONObject(i);
                    if (item != null && !item.isNull("extendedPriceFormatted")) {
                        String p = item.optString("extendedPriceFormatted", "");
                        if (!p.isEmpty() && !"—".equals(p)) {
                            return true;
                        }
                    }
                }
            }
        } catch (Exception ignored) {
            // Ignore malformed JSON
        }
        return false;
    }

    public static void notifyLegacyListChangedIfNeeded(
        AppWidgetManager mgr,
        int appWidgetId
    ) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            mgr.notifyAppWidgetViewDataChanged(appWidgetId, R.id.widget_holdings_list);
        }
    }

    public static void renderAllWidgets(
        Context context,
        boolean notifyListChanged
    ) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(context);
        int[] ids = mgr.getAppWidgetIds(
            new ComponentName(context, PortfolioWidgetProvider.class)
        );
        if (ids == null) {
            return;
        }
        for (int id : ids) {
            renderWidget(context, mgr, id);
            if (notifyListChanged) {
                notifyLegacyListChangedIfNeeded(mgr, id);
            }
        }
    }

    public static void renderWidget(
        Context context,
        AppWidgetManager appWidgetManager,
        int appWidgetId
    ) {
        RemoteViews views = new RemoteViews(
            context.getPackageName(),
            R.layout.widget_portfolio
        );

        String portfolioId = WidgetStore.getPortfolioId(context, appWidgetId);
        String portfolioName = WidgetStore.getPortfolioName(context, appWidgetId);
        String changeMode = WidgetStore.getChangeMode(context, appWidgetId);
        String sortMode = WidgetStore.getSortMode(context, appWidgetId);
        boolean isSyncing = WidgetStore.isSyncing(context, appWidgetId);
        boolean isValueMasked = WidgetStore.isValueMasked(context, appWidgetId);
        String gainScheme = WidgetStore.getGainScheme(context);
        String rawSnapshot = WidgetStore.getSnapshotJson(context, appWidgetId);

        int neutralHeaderColor = Color.parseColor("#9AA4B2");
        int activeSortColor = Color.parseColor("#5B8DEF");

        if (WidgetStore.SORT_VALUE_ASC.equals(sortMode)) {
            views.setTextViewText(R.id.widget_col_value_sort_btn, "VALUE/COST ↑");
            views.setTextColor(R.id.widget_col_value_sort_btn, activeSortColor);
        } else if (WidgetStore.SORT_VALUE_DESC.equals(sortMode)) {
            views.setTextViewText(R.id.widget_col_value_sort_btn, "VALUE/COST ↓");
            views.setTextColor(R.id.widget_col_value_sort_btn, activeSortColor);
        } else {
            views.setTextViewText(R.id.widget_col_value_sort_btn, "VALUE / COST");
            views.setTextColor(R.id.widget_col_value_sort_btn, neutralHeaderColor);
        }

        if (WidgetStore.SORT_SHARES_ASC.equals(sortMode)) {
            views.setTextViewText(R.id.widget_col_shares_sort_btn, "SH/PRICE ↑");
            views.setTextColor(R.id.widget_col_shares_sort_btn, activeSortColor);
        } else if (WidgetStore.SORT_SHARES_DESC.equals(sortMode)) {
            views.setTextViewText(R.id.widget_col_shares_sort_btn, "SH/PRICE ↓");
            views.setTextColor(R.id.widget_col_shares_sort_btn, activeSortColor);
        } else {
            views.setTextViewText(R.id.widget_col_shares_sort_btn, "SH / PRICE");
            views.setTextColor(R.id.widget_col_shares_sort_btn, neutralHeaderColor);
        }

        boolean hasHoldings = false;
        boolean hasExtendedData = false;
        String extendedShortLabel = "Pre";
        JSONArray parsedHoldings = null;

        views.setTextViewText(R.id.widget_day_label, "Today");
        views.setViewVisibility(R.id.widget_extended_session_pill, View.GONE);
        views.setViewVisibility(R.id.widget_session_divider, View.GONE);
        views.setViewVisibility(R.id.widget_extended_change_group, View.GONE);
        views.setImageViewResource(
            R.id.widget_privacy_icon,
            isValueMasked ? R.drawable.ic_widget_eye_off : R.drawable.ic_widget_eye
        );

        if (rawSnapshot != null && !rawSnapshot.isEmpty()) {
            try {
                JSONObject root = new JSONObject(rawSnapshot);
                JSONObject selected = root.optJSONObject("selectedPortfolio");
                if (selected != null) {
                    if (portfolioId == null || portfolioId.isEmpty()) {
                        portfolioId = selected.optString("id", "all");
                    }
                    if (portfolioName == null || portfolioName.isEmpty()) {
                        portfolioName = selected.optString("name", "Portfolio");
                    }
                }

                JSONObject summary = root.optJSONObject("summary");
                if (summary != null) {
                    String regularTotalValue = summary.optString("totalValueFormatted", "—");
                    views.setTextViewText(
                        R.id.widget_total_value,
                        regularTotalValue
                    );
                    views.setTextViewText(
                        R.id.widget_base_currency,
                        summary.optString("baseCurrency", "SGD")
                    );

                    String dayAbs = summary.optString("dayChangeAbsFormatted", "—");
                    String dayPct = summary.optString("dayChangePctFormatted", "—");
                    String dayDir = summary.optString("dayChangeDirection", "flat");
                    WidgetStore.GainStyle dayStyle = WidgetStore.resolveGainStyle(
                        gainScheme,
                        dayDir
                    );
                    views.setTextViewText(
                        R.id.widget_day_pct,
                        dayStyle.arrowPrefix + (dayPct.isEmpty() ? "—" : dayPct)
                    );
                    views.setTextColor(R.id.widget_day_pct, dayStyle.textColor);
                    views.setTextViewText(R.id.widget_day_abs, dayAbs);
                    views.setTextColor(R.id.widget_day_abs, dayStyle.textColor);

                    String totalAbs = summary.optString("totalChangeAbsFormatted", "—");
                    String totalPct = summary.optString("totalChangePctFormatted", "");
                    String totalDir = summary.optString("totalChangeDirection", "flat");
                    WidgetStore.GainStyle totalStyle = WidgetStore.resolveGainStyle(
                        gainScheme,
                        totalDir
                    );
                    String totalText = totalPct.isEmpty() || "—".equals(totalPct)
                        ? totalStyle.arrowPrefix + totalAbs
                        : totalStyle.arrowPrefix + totalAbs + " (" + totalPct + ")";
                    views.setTextViewText(R.id.widget_total_badge, totalText);
                    views.setTextColor(R.id.widget_total_badge, totalStyle.textColor);
                    views.setInt(
                        R.id.widget_total_badge,
                        "setBackgroundResource",
                        totalStyle.badgeDrawableRes
                    );

                    String extSessionLabel = summary.isNull("extendedSessionLabel")
                        ? ""
                        : summary.optString("extendedSessionLabel", "");
                    String extAbs = summary.isNull("extendedChangeAbsFormatted")
                        ? ""
                        : summary.optString("extendedChangeAbsFormatted", "");
                    if (!extSessionLabel.isEmpty() && !extAbs.isEmpty()) {
                        hasExtendedData = true;
                        String shortLbl = summary.isNull("extendedShortLabel")
                            ? ""
                            : summary.optString("extendedShortLabel", "");
                        if (!shortLbl.isEmpty()) {
                            extendedShortLabel = shortLbl;
                        } else if (extSessionLabel.toLowerCase().contains("after")) {
                            extendedShortLabel = "After";
                        }

                        String extPct = summary.isNull("extendedChangePctFormatted")
                            ? "—"
                            : summary.optString("extendedChangePctFormatted", "—");
                        String extDir = summary.isNull("extendedChangeDirection")
                            ? "flat"
                            : summary.optString("extendedChangeDirection", "flat");
                        String extTotalValue = summary.isNull("extendedTotalValueFormatted")
                            ? ""
                            : summary.optString("extendedTotalValueFormatted", "");
                        String extTotalChangeAbs = summary.isNull("extendedTotalChangeAbsFormatted")
                            ? ""
                            : summary.optString("extendedTotalChangeAbsFormatted", "");
                        String extTotalChangePct = summary.isNull("extendedTotalChangePctFormatted")
                            ? ""
                            : summary.optString("extendedTotalChangePctFormatted", "");
                        String extTotalChangeDir = summary.isNull("extendedTotalChangeDirection")
                            ? ""
                            : summary.optString("extendedTotalChangeDirection", "");

                        if (!extTotalValue.isEmpty() && !"—".equals(extTotalValue)) {
                            views.setTextViewText(
                                R.id.widget_total_value,
                                extTotalValue
                            );
                        }

                        if (!extTotalChangeAbs.isEmpty() && !"—".equals(extTotalChangeAbs)) {
                            WidgetStore.GainStyle extTotalStyle =
                                WidgetStore.resolveGainStyle(
                                    gainScheme,
                                    extTotalChangeDir.isEmpty() ? totalDir : extTotalChangeDir
                                );
                            String extTotalText =
                                extTotalChangePct.isEmpty() || "—".equals(extTotalChangePct)
                                    ? extTotalStyle.arrowPrefix + extTotalChangeAbs
                                    : extTotalStyle.arrowPrefix
                                        + extTotalChangeAbs
                                        + " ("
                                        + extTotalChangePct
                                        + ")";
                            views.setTextViewText(R.id.widget_total_badge, extTotalText);
                            views.setTextColor(R.id.widget_total_badge, extTotalStyle.textColor);
                            views.setInt(
                                R.id.widget_total_badge,
                                "setBackgroundResource",
                                extTotalStyle.badgeDrawableRes
                            );
                        }

                        WidgetStore.GainStyle extStyle = WidgetStore.resolveGainStyle(
                            gainScheme,
                            extDir
                        );

                        views.setTextViewText(R.id.widget_day_label, "Last Close");
                        views.setViewVisibility(R.id.widget_extended_session_pill, View.VISIBLE);
                        views.setTextViewText(
                            R.id.widget_extended_session_pill,
                            extSessionLabel
                        );
                        views.setViewVisibility(R.id.widget_session_divider, View.VISIBLE);
                        views.setViewVisibility(R.id.widget_extended_change_group, View.VISIBLE);
                        views.setTextViewText(
                            R.id.widget_extended_change_label,
                            extSessionLabel
                        );
                        views.setTextViewText(
                            R.id.widget_extended_pct,
                            extStyle.arrowPrefix + (extPct.isEmpty() ? "—" : extPct)
                        );
                        views.setTextColor(R.id.widget_extended_pct, extStyle.textColor);
                        views.setTextViewText(R.id.widget_extended_abs, extAbs);
                        views.setTextColor(R.id.widget_extended_abs, extStyle.textColor);
                    }

                    if (isValueMasked) {
                        views.setTextViewText(R.id.widget_total_value, "••••••");
                        views.setTextViewText(R.id.widget_total_badge, "••••••");
                        views.setTextColor(
                            R.id.widget_total_badge,
                            Color.parseColor("#9AA4B2")
                        );
                        views.setInt(
                            R.id.widget_total_badge,
                            "setBackgroundResource",
                            R.drawable.bg_badge_flat
                        );
                    }

                    if (isSyncing) {
                        views.setTextViewText(R.id.widget_updated_label, "Syncing…");
                        views.setTextColor(
                            R.id.widget_updated_label,
                            Color.parseColor("#5B8DEF")
                        );
                    } else {
                        String timeLabel = summary.optString("updatedTimeLabel", "");
                        views.setTextViewText(
                            R.id.widget_updated_label,
                            timeLabel.isEmpty() ? "Synced" : timeLabel
                        );
                        views.setTextColor(
                            R.id.widget_updated_label,
                            Color.parseColor("#6B7686")
                        );
                    }
                }

                JSONArray holdings = root.optJSONArray("holdings");
                parsedHoldings = holdings;
                hasHoldings = holdings != null && holdings.length() > 0;
                if (!hasExtendedData && holdings != null) {
                    for (int i = 0; i < holdings.length(); i++) {
                        JSONObject item = holdings.optJSONObject(i);
                        if (item != null && !item.isNull("extendedPriceFormatted")) {
                            String ep = item.optString("extendedPriceFormatted", "");
                            if (!ep.isEmpty() && !"—".equals(ep)) {
                                hasExtendedData = true;
                                String sLbl = item.isNull("extendedShortLabel")
                                    ? ""
                                    : item.optString("extendedShortLabel", "");
                                if (!sLbl.isEmpty()) {
                                    extendedShortLabel = sLbl;
                                }
                                break;
                            }
                        }
                    }
                }
                if (!hasHoldings) {
                    views.setTextViewText(
                        R.id.widget_empty_title,
                        "No open holdings in this portfolio"
                    );
                    views.setTextViewText(
                        R.id.widget_empty_subtitle,
                        "Open Kestrel Settings to choose a different widget portfolio."
                    );
                }
            } catch (Exception ignored) {
                // Keep default placeholders
            }
        } else {
            if (isSyncing) {
                views.setTextViewText(R.id.widget_updated_label, "Syncing…");
                views.setTextColor(
                    R.id.widget_updated_label,
                    Color.parseColor("#5B8DEF")
                );
            } else {
                views.setTextViewText(R.id.widget_updated_label, "Tap ↻");
                views.setTextColor(
                    R.id.widget_updated_label,
                    Color.parseColor("#6B7686")
                );
            }
        }

        String effectiveChangeMode =
            WidgetStore.MODE_EXTENDED.equals(changeMode) && !hasExtendedData
                ? WidgetStore.MODE_DAILY
                : changeMode;

        if (WidgetStore.MODE_EXTENDED.equals(effectiveChangeMode)) {
            views.setTextViewText(
                R.id.widget_col_toggle_btn,
                extendedShortLabel.toUpperCase() + " ⇄"
            );
            views.setTextColor(
                R.id.widget_col_toggle_btn,
                Color.parseColor("#FBBF24")
            );
            views.setInt(
                R.id.widget_col_toggle_btn,
                "setBackgroundResource",
                R.drawable.bg_widget_toggle_pill_amber
            );
        } else {
            views.setTextViewText(
                R.id.widget_col_toggle_btn,
                WidgetStore.MODE_DAILY.equals(effectiveChangeMode)
                    ? "DAILY ⇄"
                    : "TOTAL ⇄"
            );
            views.setTextColor(
                R.id.widget_col_toggle_btn,
                Color.parseColor("#5B8DEF")
            );
            views.setInt(
                R.id.widget_col_toggle_btn,
                "setBackgroundResource",
                R.drawable.bg_widget_toggle_pill
            );
        }

        views.setTextViewText(
            R.id.widget_portfolio_name,
            portfolioName == null || portfolioName.isEmpty()
                ? "Kestrel Portfolio"
                : portfolioName
        );

        // 1. Portfolio Label, Summary, Pre-Market Strip & Empty State -> opens Kestrel Holdings for this portfolio
        String holdingsTargetPath =
            portfolioId != null && !portfolioId.isEmpty()
                ? "/holdings?portfolio=" + Uri.encode(portfolioId)
                : "/holdings";
        Intent openHoldingsIntent = new Intent(context, MainActivity.class);
        openHoldingsIntent.setPackage(context.getPackageName());
        openHoldingsIntent.putExtra(
            MainActivity.EXTRA_TARGET_PATH,
            holdingsTargetPath
        );
        openHoldingsIntent.setData(
            Uri.parse("kestrel://widget/open-holdings/" + appWidgetId + "/" + Uri.encode(portfolioId == null ? "all" : portfolioId))
        );
        openHoldingsIntent.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
                | Intent.FLAG_ACTIVITY_CLEAR_TOP
        );
        PendingIntent openHoldingsPi = PendingIntent.getActivity(
            context,
            appWidgetId * 10 + 4,
            openHoldingsIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        views.setOnClickPendingIntent(R.id.widget_portfolio_selector, openHoldingsPi);
        views.setOnClickPendingIntent(R.id.widget_summary_tap_area, openHoldingsPi);
        views.setOnClickPendingIntent(R.id.widget_session_tap_area, openHoldingsPi);
        views.setOnClickPendingIntent(R.id.widget_empty_state, openHoldingsPi);

        // 1b. Small Hide Button (`👁` / `👁‍🗨`) -> instant < 16ms Privacy Mask toggle
        Intent maskIntent = new Intent(context, PortfolioWidgetProvider.class);
        maskIntent.setAction(ACTION_TOGGLE_PRIVACY_MASK);
        maskIntent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId);
        maskIntent.setData(
            Uri.parse("kestrel://widget/mask/" + appWidgetId)
        );
        maskIntent.addFlags(Intent.FLAG_RECEIVER_FOREGROUND);
        PendingIntent maskPi = PendingIntent.getBroadcast(
            context,
            appWidgetId * 10 + 8,
            maskIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        views.setOnClickPendingIntent(R.id.widget_privacy_btn, maskPi);

        // 2. Manual Refresh Button (`↻`) — foreground broadcast for < 10ms dispatch
        Intent refreshIntent = new Intent(context, PortfolioWidgetProvider.class);
        refreshIntent.setAction(ACTION_MANUAL_REFRESH);
        refreshIntent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId);
        refreshIntent.setData(
            Uri.parse("kestrel://widget/refresh/" + appWidgetId)
        );
        refreshIntent.addFlags(Intent.FLAG_RECEIVER_FOREGROUND);
        PendingIntent refreshPi = PendingIntent.getBroadcast(
            context,
            appWidgetId * 10 + 2,
            refreshIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        views.setOnClickPendingIntent(R.id.widget_refresh_btn, refreshPi);

        // 3. Column 4 Toggle (`TOTAL ⇄` <-> `DAILY ⇄` <-> `PRE ⇄`) — foreground broadcast
        Intent toggleIntent = new Intent(context, PortfolioWidgetProvider.class);
        toggleIntent.setAction(ACTION_TOGGLE_CHANGE_MODE);
        toggleIntent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId);
        toggleIntent.setData(
            Uri.parse("kestrel://widget/toggle/" + appWidgetId)
        );
        toggleIntent.addFlags(Intent.FLAG_RECEIVER_FOREGROUND);
        PendingIntent togglePi = PendingIntent.getBroadcast(
            context,
            appWidgetId * 10 + 3,
            toggleIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        views.setOnClickPendingIntent(R.id.widget_col_toggle_btn, togglePi);

        // 3b. Column 2 Sort (`VALUE / COST`: default -> asc -> desc -> default)
        Intent sortValueIntent = new Intent(context, PortfolioWidgetProvider.class);
        sortValueIntent.setAction(ACTION_SORT_VALUE);
        sortValueIntent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId);
        sortValueIntent.setData(
            Uri.parse("kestrel://widget/sort-value/" + appWidgetId)
        );
        sortValueIntent.addFlags(Intent.FLAG_RECEIVER_FOREGROUND);
        PendingIntent sortValuePi = PendingIntent.getBroadcast(
            context,
            appWidgetId * 10 + 6,
            sortValueIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        views.setOnClickPendingIntent(R.id.widget_col_value_sort_btn, sortValuePi);

        // 3c. Column 3 Sort (`SH / PRICE`: default -> asc -> desc -> default)
        Intent sortSharesIntent = new Intent(context, PortfolioWidgetProvider.class);
        sortSharesIntent.setAction(ACTION_SORT_SHARES);
        sortSharesIntent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId);
        sortSharesIntent.setData(
            Uri.parse("kestrel://widget/sort-shares/" + appWidgetId)
        );
        sortSharesIntent.addFlags(Intent.FLAG_RECEIVER_FOREGROUND);
        PendingIntent sortSharesPi = PendingIntent.getBroadcast(
            context,
            appWidgetId * 10 + 7,
            sortSharesIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        views.setOnClickPendingIntent(R.id.widget_col_shares_sort_btn, sortSharesPi);

        // 5. Atomic < 16ms Collection Adapter (API 31+) with Service fallback (< API 31)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            RemoteViews.RemoteCollectionItems collectionItems =
                WidgetRowBinder.buildRemoteCollectionItems(
                    context.getPackageName(),
                    parsedHoldings,
                    sortMode,
                    effectiveChangeMode,
                    gainScheme
                );
            views.setRemoteAdapter(R.id.widget_holdings_list, collectionItems);
        } else {
            Intent serviceIntent = new Intent(context, HoldingsWidgetService.class);
            serviceIntent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId);
            serviceIntent.setData(
                Uri.parse(serviceIntent.toUri(Intent.URI_INTENT_SCHEME))
            );
            views.setRemoteAdapter(R.id.widget_holdings_list, serviceIntent);
        }
        views.setEmptyView(R.id.widget_holdings_list, R.id.widget_empty_state);

        Intent rowTemplateIntent = new Intent(context, MainActivity.class);
        rowTemplateIntent.setPackage(context.getPackageName());
        rowTemplateIntent.setData(
            Uri.parse("kestrel://widget/row-click/" + appWidgetId)
        );
        rowTemplateIntent.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP
        );
        PendingIntent rowTemplatePi = PendingIntent.getActivity(
            context,
            appWidgetId * 10 + 5,
            rowTemplateIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE
        );
        views.setPendingIntentTemplate(R.id.widget_holdings_list, rowTemplatePi);

        appWidgetManager.updateAppWidget(appWidgetId, views);
    }
}
