package app.kestrel.folio.widget;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;
import app.kestrel.folio.R;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Private persistent store for Android Home Screen Widget credentials,
 * per-widget configuration (`portfolioId`, `changeMode`), and cached snapshots.
 */
public final class WidgetStore {
    private static final String PREFS_NAME = "kestrel_widget_store";

    private static final String KEY_SERVER_URL = "server_url";
    private static final String KEY_WIDGET_TOKEN = "widget_token";
    private static final String KEY_GAIN_SCHEME = "gain_scheme";
    private static final String KEY_PORTFOLIOS_JSON = "portfolios_json";
    private static final String KEY_ALL_SNAPSHOTS_JSON = "all_snapshots_json";
    private static final String KEY_PENDING_ROUTE = "pending_route";
    private static final String KEY_GLOBAL_PORTFOLIO_ID = "global_widget_portfolio_id";
    private static final String KEY_GLOBAL_PORTFOLIO_NAME = "global_widget_portfolio_name";

    public static final String MODE_TOTAL = "total";
    public static final String MODE_DAILY = "daily";
    public static final String MODE_EXTENDED = "extended";

    public static final String SORT_DEFAULT = "default";
    public static final String SORT_VALUE_ASC = "value:asc";
    public static final String SORT_VALUE_DESC = "value:desc";
    public static final String SORT_SHARES_ASC = "shares:asc";
    public static final String SORT_SHARES_DESC = "shares:desc";

    public static final class PortfolioChoice {
        public final String id;
        public final String name;

        public PortfolioChoice(String id, String name) {
            this.id = id;
            this.name = name;
        }
    }

    public static final class GainStyle {
        public final int textColor;
        public final int badgeDrawableRes;
        public final String arrowPrefix;

        public GainStyle(int textColor, int badgeDrawableRes, String arrowPrefix) {
            this.textColor = textColor;
            this.badgeDrawableRes = badgeDrawableRes;
            this.arrowPrefix = arrowPrefix;
        }
    }

    private WidgetStore() {}

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext()
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    public static void saveCredentials(
        Context context,
        String serverUrl,
        String widgetToken,
        String gainScheme
    ) {
        SharedPreferences.Editor editor = prefs(context).edit();
        if (serverUrl != null && !serverUrl.trim().isEmpty()) {
            editor.putString(KEY_SERVER_URL, stripTrailingSlashes(serverUrl.trim()));
        }
        if (widgetToken != null && !widgetToken.trim().isEmpty()) {
            editor.putString(KEY_WIDGET_TOKEN, widgetToken.trim());
        }
        if (gainScheme != null && !gainScheme.trim().isEmpty()) {
            editor.putString(KEY_GAIN_SCHEME, gainScheme.trim());
        }
        editor.apply();
    }

    public static void saveGainScheme(Context context, String gainScheme) {
        if (gainScheme == null || gainScheme.trim().isEmpty()) {
            return;
        }
        prefs(context).edit().putString(KEY_GAIN_SCHEME, gainScheme.trim()).apply();
    }

    public static void clearCredentials(Context context) {
        prefs(context)
            .edit()
            .remove(KEY_WIDGET_TOKEN)
            .remove(KEY_ALL_SNAPSHOTS_JSON)
            .remove(KEY_PORTFOLIOS_JSON)
            .apply();
    }

    public static String getWidgetToken(Context context) {
        return prefs(context).getString(KEY_WIDGET_TOKEN, null);
    }

    public static String getGainScheme(Context context) {
        return prefs(context).getString(KEY_GAIN_SCHEME, "green-up");
    }

    /**
     * Resolves the Kestrel backend URL from synced credentials or falls back to
     * `assets/capacitor.config.json` (`server.url`) so widgets work immediately
     * after install even before `NativeBridge` runs.
     */
    public static String getServerUrl(Context context) {
        String stored = prefs(context).getString(KEY_SERVER_URL, null);
        if (stored != null && !stored.trim().isEmpty()) {
            return stripTrailingSlashes(stored.trim());
        }

        try (InputStream is = context.getAssets().open("capacitor.config.json")) {
            ByteArrayOutputStream buffer = new ByteArrayOutputStream();
            byte[] chunk = new byte[1024];
            int read;
            while ((read = is.read(chunk)) != -1) {
                buffer.write(chunk, 0, read);
            }
            JSONObject root = new JSONObject(
                new String(buffer.toByteArray(), StandardCharsets.UTF_8)
            );
            JSONObject server = root.optJSONObject("server");
            if (server != null) {
                String url = server.optString("url", "").trim();
                if (!url.isEmpty()) {
                    return stripTrailingSlashes(url);
                }
            }
        } catch (Exception ignored) {
            // Ignore asset read failure
        }

        return "https://kestrel-tracker.vercel.app";
    }

    public static void setPendingRoute(Context context, String path) {
        if (path == null || path.trim().isEmpty()) {
            prefs(context).edit().remove(KEY_PENDING_ROUTE).apply();
        } else {
            prefs(context).edit().putString(KEY_PENDING_ROUTE, path.trim()).apply();
        }
    }

    public static String consumePendingRoute(Context context) {
        SharedPreferences sp = prefs(context);
        String route = sp.getString(KEY_PENDING_ROUTE, null);
        if (route != null) {
            sp.edit().remove(KEY_PENDING_ROUTE).apply();
        }
        return route;
    }

    public static String getGlobalWidgetPortfolioId(Context context) {
        return prefs(context).getString(KEY_GLOBAL_PORTFOLIO_ID, "");
    }

    public static String getGlobalWidgetPortfolioName(Context context) {
        return prefs(context).getString(KEY_GLOBAL_PORTFOLIO_NAME, "");
    }

    public static String getPortfolioId(Context context, int appWidgetId) {
        String globalId = getGlobalWidgetPortfolioId(context);
        if (globalId != null && !globalId.isEmpty()) {
            return globalId;
        }
        return prefs(context).getString("widget_" + appWidgetId + "_portfolio_id", "");
    }

    public static String getPortfolioName(Context context, int appWidgetId) {
        String globalName = getGlobalWidgetPortfolioName(context);
        if (globalName != null && !globalName.isEmpty()) {
            return globalName;
        }
        return prefs(context).getString("widget_" + appWidgetId + "_portfolio_name", "");
    }

    /**
     * Updates the app-controlled widget portfolio across every pinned Kestrel
     * widget and immediately hydrates each widget's snapshot from the cached
     * `snapshotsByPortfolio` bundle (`0ms` offline) whenever available.
     *
     * @return `true` if the pre-valued snapshot for `portfolioId` was hydrated
     *         locally; `false` if a background network sync should also run.
     */
    public static boolean setGlobalWidgetPortfolio(
        Context context,
        int[] appWidgetIds,
        String portfolioId,
        String portfolioName
    ) {
        String cleanId = portfolioId == null ? "all" : portfolioId.trim();
        if (cleanId.isEmpty()) {
            cleanId = "all";
        }
        String cleanName =
            portfolioName == null || portfolioName.trim().isEmpty()
                ? ("all".equals(cleanId) ? "All Portfolios" : "Portfolio")
                : portfolioName.trim();

        SharedPreferences sp = prefs(context);
        SharedPreferences.Editor editor = sp.edit();
        editor.putString(KEY_GLOBAL_PORTFOLIO_ID, cleanId);
        editor.putString(KEY_GLOBAL_PORTFOLIO_NAME, cleanName);

        String mergedSnapshotStr = null;
        String mergedHash = "";
        String allSnapshotsRaw = sp.getString(KEY_ALL_SNAPSHOTS_JSON, null);
        if (allSnapshotsRaw != null) {
            try {
                JSONObject map = new JSONObject(allSnapshotsRaw);
                JSONObject scoped = map.optJSONObject(cleanId);
                if (scoped != null) {
                    JSONObject merged = new JSONObject(scoped.toString());
                    JSONObject selected = merged.optJSONObject("selectedPortfolio");
                    if (selected != null) {
                        selected.put("name", cleanName);
                    }
                    String portfoliosRaw = sp.getString(KEY_PORTFOLIOS_JSON, null);
                    if (portfoliosRaw != null) {
                        merged.put("portfolios", new JSONArray(portfoliosRaw));
                    }
                    mergedSnapshotStr = merged.toString();
                    mergedHash = merged.optString("contentHash", "");
                }
            } catch (Exception ignored) {
                // Fall back to background refresh below
            }
        }

        boolean hydrated = mergedSnapshotStr != null;
        if (appWidgetIds != null) {
            for (int appWidgetId : appWidgetIds) {
                editor.putString("widget_" + appWidgetId + "_portfolio_id", cleanId);
                editor.putString("widget_" + appWidgetId + "_portfolio_name", cleanName);
                if (hydrated) {
                    editor.putString(
                        "widget_" + appWidgetId + "_snapshot",
                        mergedSnapshotStr
                    );
                    editor.putString("widget_" + appWidgetId + "_hash", mergedHash);
                    editor.putBoolean("widget_" + appWidgetId + "_syncing", false);
                } else {
                    editor.remove("widget_" + appWidgetId + "_snapshot");
                    editor.remove("widget_" + appWidgetId + "_hash");
                    editor.putBoolean("widget_" + appWidgetId + "_syncing", true);
                }
            }
        }

        editor.apply();
        return hydrated;
    }

    /**
     * Switches a widget's selected portfolio and immediately hydrates its local
     * snapshot from the pre-cached `snapshotsByPortfolio` bundle (`0ms` offline)
     * whenever available.
     *
     * @return `true` if a pre-valued snapshot for `portfolioId` was applied
     *         immediately from local cache; `false` if a network fetch is needed.
     */
    public static boolean setWidgetPortfolio(
        Context context,
        int appWidgetId,
        String portfolioId,
        String portfolioName
    ) {
        SharedPreferences sp = prefs(context);
        SharedPreferences.Editor editor = sp.edit();
        editor.putString("widget_" + appWidgetId + "_portfolio_id", portfolioId);
        editor.putString("widget_" + appWidgetId + "_portfolio_name", portfolioName);

        boolean hydrated = false;
        String allSnapshotsRaw = sp.getString(KEY_ALL_SNAPSHOTS_JSON, null);
        if (allSnapshotsRaw != null && portfolioId != null && !portfolioId.isEmpty()) {
            try {
                JSONObject map = new JSONObject(allSnapshotsRaw);
                JSONObject scoped = map.optJSONObject(portfolioId);
                if (scoped != null) {
                    JSONObject merged = new JSONObject(scoped.toString());
                    String portfoliosRaw = sp.getString(KEY_PORTFOLIOS_JSON, null);
                    if (portfoliosRaw != null) {
                        merged.put("portfolios", new JSONArray(portfoliosRaw));
                    }
                    editor.putString("widget_" + appWidgetId + "_snapshot", merged.toString());
                    editor.putString(
                        "widget_" + appWidgetId + "_hash",
                        merged.optString("contentHash", "")
                    );
                    hydrated = true;
                }
            } catch (Exception ignored) {
                // Fall back to clearing old snapshot below
            }
        }

        if (!hydrated) {
            editor.remove("widget_" + appWidgetId + "_snapshot");
            editor.remove("widget_" + appWidgetId + "_hash");
        }

        editor.apply();
        return hydrated;
    }

    public static String getChangeMode(Context context, int appWidgetId) {
        return prefs(context).getString("widget_" + appWidgetId + "_mode", MODE_TOTAL);
    }

    public static String toggleChangeMode(Context context, int appWidgetId) {
        return toggleChangeMode(context, appWidgetId, false);
    }

    public static String toggleChangeMode(
        Context context,
        int appWidgetId,
        boolean hasExtendedData
    ) {
        String current = getChangeMode(context, appWidgetId);
        String next;
        if (hasExtendedData) {
            if (MODE_TOTAL.equals(current)) {
                next = MODE_DAILY;
            } else if (MODE_DAILY.equals(current)) {
                next = MODE_EXTENDED;
            } else {
                next = MODE_TOTAL;
            }
        } else {
            next = MODE_DAILY.equals(current) ? MODE_TOTAL : MODE_DAILY;
        }
        prefs(context).edit().putString("widget_" + appWidgetId + "_mode", next).apply();
        return next;
    }

    public static String getSortMode(Context context, int appWidgetId) {
        return prefs(context).getString("widget_" + appWidgetId + "_sort", SORT_DEFAULT);
    }

    /**
     * Cycles a column header between `default` -> `asc` -> `desc` -> `default`.
     */
    public static String cycleSortColumn(
        Context context,
        int appWidgetId,
        String column
    ) {
        String current = getSortMode(context, appWidgetId);
        String next;
        if ("value".equals(column)) {
            if (SORT_VALUE_ASC.equals(current)) {
                next = SORT_VALUE_DESC;
            } else if (SORT_VALUE_DESC.equals(current)) {
                next = SORT_DEFAULT;
            } else {
                next = SORT_VALUE_ASC;
            }
        } else if ("shares".equals(column)) {
            if (SORT_SHARES_ASC.equals(current)) {
                next = SORT_SHARES_DESC;
            } else if (SORT_SHARES_DESC.equals(current)) {
                next = SORT_DEFAULT;
            } else {
                next = SORT_SHARES_ASC;
            }
        } else {
            next = SORT_DEFAULT;
        }
        prefs(context).edit().putString("widget_" + appWidgetId + "_sort", next).apply();
        return next;
    }

    public static boolean isSyncing(Context context, int appWidgetId) {
        return prefs(context).getBoolean("widget_" + appWidgetId + "_syncing", false);
    }

    public static void setSyncing(Context context, int appWidgetId, boolean syncing) {
        prefs(context)
            .edit()
            .putBoolean("widget_" + appWidgetId + "_syncing", syncing)
            .apply();
    }

    public static boolean isValueMasked(Context context, int appWidgetId) {
        return prefs(context).getBoolean("widget_" + appWidgetId + "_masked", false);
    }

    public static boolean toggleValueMasked(Context context, int appWidgetId) {
        boolean next = !isValueMasked(context, appWidgetId);
        prefs(context)
            .edit()
            .putBoolean("widget_" + appWidgetId + "_masked", next)
            .apply();
        return next;
    }

    public static String getSnapshotJson(Context context, int appWidgetId) {
        return prefs(context).getString("widget_" + appWidgetId + "_snapshot", null);
    }

    public static String getContentHash(Context context, int appWidgetId) {
        return prefs(context).getString("widget_" + appWidgetId + "_hash", "");
    }

    public static void saveSnapshot(
        Context context,
        int appWidgetId,
        JSONObject payload
    ) {
        SharedPreferences.Editor editor = prefs(context).edit();

        // Keep each widget's own snapshot slim: the multi-portfolio bundle is
        // stored once in KEY_ALL_SNAPSHOTS_JSON and shared by every widget.
        String slimSnapshot;
        try {
            JSONObject slim = new JSONObject(payload.toString());
            slim.remove("snapshotsByPortfolio");
            slimSnapshot = slim.toString();
        } catch (Exception ex) {
            slimSnapshot = payload.toString();
        }
        editor.putString("widget_" + appWidgetId + "_snapshot", slimSnapshot);
        editor.putString(
            "widget_" + appWidgetId + "_hash",
            payload.optString("contentHash", "")
        );

        JSONObject selected = payload.optJSONObject("selectedPortfolio");
        if (selected != null) {
            String resolvedId = selected.optString("id", "");
            String resolvedName = selected.optString("name", "");
            if (!resolvedName.isEmpty()) {
                editor.putString("widget_" + appWidgetId + "_portfolio_name", resolvedName);
            }
            if (getPortfolioId(context, appWidgetId).isEmpty() && !resolvedId.isEmpty()) {
                editor.putString("widget_" + appWidgetId + "_portfolio_id", resolvedId);
            }
        }

        JSONArray portfolios = payload.optJSONArray("portfolios");
        if (portfolios != null && portfolios.length() > 0) {
            editor.putString(KEY_PORTFOLIOS_JSON, portfolios.toString());
        }

        JSONObject allSnapshots = payload.optJSONObject("snapshotsByPortfolio");
        if (allSnapshots != null && allSnapshots.length() > 0) {
            editor.putString(KEY_ALL_SNAPSHOTS_JSON, allSnapshots.toString());
        }
        editor.apply();
    }

    public static void saveMultiPortfolioBundle(Context context, JSONObject payload) {
        if (payload == null) {
            return;
        }
        SharedPreferences.Editor editor = prefs(context).edit();
        JSONArray portfolios = payload.optJSONArray("portfolios");
        if (portfolios != null && portfolios.length() > 0) {
            editor.putString(KEY_PORTFOLIOS_JSON, portfolios.toString());
        }
        JSONObject allSnapshots = payload.optJSONObject("snapshotsByPortfolio");
        if (allSnapshots != null && allSnapshots.length() > 0) {
            editor.putString(KEY_ALL_SNAPSHOTS_JSON, allSnapshots.toString());
        }
        editor.apply();
    }

    public static void savePortfoliosList(Context context, JSONArray portfolios) {
        if (portfolios != null && portfolios.length() > 0) {
            prefs(context)
                .edit()
                .putString(KEY_PORTFOLIOS_JSON, portfolios.toString())
                .apply();
        }
    }

    public static List<PortfolioChoice> getCachedPortfolios(Context context) {
        List<PortfolioChoice> list = new ArrayList<>();
        String raw = prefs(context).getString(KEY_PORTFOLIOS_JSON, null);
        if (raw != null) {
            try {
                JSONArray arr = new JSONArray(raw);
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject item = arr.optJSONObject(i);
                    if (item != null) {
                        String id = item.optString("id", "");
                        String name = item.optString("name", "");
                        if (!id.isEmpty() && !name.isEmpty()) {
                            list.add(new PortfolioChoice(id, name));
                        }
                    }
                }
            } catch (Exception ignored) {
                // Fall back to default option below
            }
        }
        if (list.isEmpty()) {
            list.add(new PortfolioChoice("all", "All Portfolios"));
        }
        return list;
    }

    public static void deleteWidgetState(Context context, int appWidgetId) {
        prefs(context)
            .edit()
            .remove("widget_" + appWidgetId + "_portfolio_id")
            .remove("widget_" + appWidgetId + "_portfolio_name")
            .remove("widget_" + appWidgetId + "_mode")
            .remove("widget_" + appWidgetId + "_sort")
            .remove("widget_" + appWidgetId + "_syncing")
            .remove("widget_" + appWidgetId + "_masked")
            .remove("widget_" + appWidgetId + "_snapshot")
            .remove("widget_" + appWidgetId + "_hash")
            .apply();
    }

    public static GainStyle resolveGainStyle(String gainScheme, String direction) {
        int neutralColor = Color.parseColor("#9AA4B2");
        if ("flat".equals(direction) || direction == null) {
            return new GainStyle(neutralColor, R.drawable.bg_badge_flat, "");
        }

        boolean isUp = "up".equals(direction);
        if ("red-up".equals(gainScheme)) {
            return isUp
                ? new GainStyle(
                    Color.parseColor("#EF4444"),
                    R.drawable.bg_badge_loss_red,
                    "↗ "
                )
                : new GainStyle(
                    Color.parseColor("#22C55E"),
                    R.drawable.bg_badge_gain_green,
                    "↘ "
                );
        }

        if ("color-blind-safe".equals(gainScheme)) {
            return isUp
                ? new GainStyle(
                    Color.parseColor("#5B8DEF"),
                    R.drawable.bg_badge_gain_blue,
                    "↗ "
                )
                : new GainStyle(
                    Color.parseColor("#F59E0B"),
                    R.drawable.bg_badge_loss_amber,
                    "↘ "
                );
        }

        // Default: green-up (#22C55E / #EF4444)
        return isUp
            ? new GainStyle(
                Color.parseColor("#22C55E"),
                R.drawable.bg_badge_gain_green,
                "↗ "
            )
            : new GainStyle(
                Color.parseColor("#EF4444"),
                R.drawable.bg_badge_loss_red,
                "↘ "
            );
    }

    private static String stripTrailingSlashes(String url) {
        int end = url.length();
        while (end > 0 && url.charAt(end - 1) == '/') {
            end--;
        }
        return url.substring(0, end);
    }
}
