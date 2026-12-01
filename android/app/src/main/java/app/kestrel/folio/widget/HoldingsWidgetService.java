package app.kestrel.folio.widget;

import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;
import app.kestrel.folio.MainActivity;
import app.kestrel.folio.R;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Scrollable `ListView` adapter for the Kestrel Home Screen Portfolio Widget.
 * Switches Column 4 (`TOTAL` <-> `DAILY`) and sorts Column 2 (`VALUE / COST`)
 * or Column 3 (`SH / PRICE`) between `default`, `asc`, and `desc` in <16ms
 * purely from cached snapshot state in `WidgetStore`.
 */
public class HoldingsWidgetService extends RemoteViewsService {

    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        int appWidgetId = intent.getIntExtra(
            AppWidgetManager.EXTRA_APPWIDGET_ID,
            AppWidgetManager.INVALID_APPWIDGET_ID
        );
        return new HoldingsRemoteViewsFactory(getApplicationContext(), appWidgetId);
    }

    private static double parseFormattedNumericFallback(String formatted) {
        if (formatted == null || formatted.isEmpty() || "—".equals(formatted)) {
            return Double.NaN;
        }
        StringBuilder sb = new StringBuilder();
        boolean negative = false;
        for (int i = 0; i < formatted.length(); i++) {
            char c = formatted.charAt(i);
            if (c == '-' || c == '\u2212') {
                negative = true;
            } else if ((c >= '0' && c <= '9') || c == '.') {
                sb.append(c);
            }
        }
        if (sb.length() == 0) {
            return Double.NaN;
        }
        try {
            double val = Double.parseDouble(sb.toString());
            return negative ? -val : val;
        } catch (NumberFormatException ex) {
            return Double.NaN;
        }
    }

    private static final class RowItem {
        final int originalIndex;
        final String symbol;
        final String name;
        final boolean hasValueSort;
        final double valueSort;
        final double sharesSort;
        final String valueFormatted;
        final String costFormatted;
        final String sharesFormatted;
        final String priceFormatted;
        final String totalPctFormatted;
        final String totalAbsFormatted;
        final String totalDirection;
        final String dailyPctFormatted;
        final String dailyAbsFormatted;
        final String dailyDirection;

        RowItem(int originalIndex, JSONObject obj) {
            this.originalIndex = originalIndex;
            this.symbol = obj.optString("symbol", "—");
            this.name = obj.optString("name", this.symbol);
            this.valueFormatted = obj.optString("valueFormatted", "—");
            this.costFormatted = obj.optString("costFormatted", "—");
            this.sharesFormatted = obj.optString("sharesFormatted", "—");
            this.priceFormatted = obj.optString("priceFormatted", "—");
            this.totalPctFormatted = obj.optString("totalPctFormatted", "—");
            this.totalAbsFormatted = obj.optString("totalAbsFormatted", "—");
            this.totalDirection = obj.optString("totalDirection", "flat");
            this.dailyPctFormatted = obj.optString("dailyPctFormatted", "—");
            this.dailyAbsFormatted = obj.optString("dailyAbsFormatted", "—");
            this.dailyDirection = obj.optString("dailyDirection", "flat");

            if (obj.has("valueSort") && !obj.isNull("valueSort")) {
                double v = obj.optDouble("valueSort", Double.NaN);
                this.hasValueSort = !Double.isNaN(v);
                this.valueSort = this.hasValueSort ? v : 0.0;
            } else {
                double fallbackVal = parseFormattedNumericFallback(this.valueFormatted);
                this.hasValueSort = !Double.isNaN(fallbackVal);
                this.valueSort = this.hasValueSort ? fallbackVal : 0.0;
            }

            if (obj.has("sharesSort") && !obj.isNull("sharesSort")) {
                double s = obj.optDouble("sharesSort", Double.NaN);
                this.sharesSort = Double.isNaN(s) ? 0.0 : s;
            } else {
                double fallbackSh = parseFormattedNumericFallback(this.sharesFormatted);
                this.sharesSort = Double.isNaN(fallbackSh) ? 0.0 : fallbackSh;
            }
        }
    }

    private static final class HoldingsRemoteViewsFactory implements RemoteViewsFactory {
        private final Context context;
        private final int appWidgetId;
        private final List<RowItem> items = new ArrayList<>();
        private String changeMode = WidgetStore.MODE_TOTAL;
        private String gainScheme = "green-up";

        HoldingsRemoteViewsFactory(Context context, int appWidgetId) {
            this.context = context;
            this.appWidgetId = appWidgetId;
        }

        @Override
        public void onCreate() {
            loadFromCache();
        }

        @Override
        public void onDataSetChanged() {
            loadFromCache();
        }

        private void loadFromCache() {
            items.clear();
            changeMode = WidgetStore.getChangeMode(context, appWidgetId);
            String sortMode = WidgetStore.getSortMode(context, appWidgetId);
            gainScheme = WidgetStore.getGainScheme(context);

            String rawSnapshot = WidgetStore.getSnapshotJson(context, appWidgetId);
            if (rawSnapshot == null || rawSnapshot.isEmpty()) {
                return;
            }

            try {
                JSONObject root = new JSONObject(rawSnapshot);
                JSONArray arr = root.optJSONArray("holdings");
                if (arr == null) {
                    return;
                }
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject obj = arr.optJSONObject(i);
                    if (obj != null) {
                        items.add(new RowItem(i, obj));
                    }
                }

                if (!WidgetStore.SORT_DEFAULT.equals(sortMode) && items.size() > 1) {
                    applyColumnSort(items, sortMode);
                }
            } catch (Exception ignored) {
                // Keep empty list if JSON corrupted
            }
        }

        private static void applyColumnSort(List<RowItem> rows, String sortMode) {
            final boolean isValue =
                WidgetStore.SORT_VALUE_ASC.equals(sortMode)
                    || WidgetStore.SORT_VALUE_DESC.equals(sortMode);
            final boolean ascending =
                WidgetStore.SORT_VALUE_ASC.equals(sortMode)
                    || WidgetStore.SORT_SHARES_ASC.equals(sortMode);

            Collections.sort(rows, (a, b) -> {
                if (isValue) {
                    // Keep unpriced positions anchored at the bottom regardless of direction
                    if (a.hasValueSort != b.hasValueSort) {
                        return a.hasValueSort ? -1 : 1;
                    }
                    int cmp = Double.compare(a.valueSort, b.valueSort);
                    if (cmp != 0) {
                        return ascending ? cmp : -cmp;
                    }
                    return Integer.compare(a.originalIndex, b.originalIndex);
                }

                int cmp = Double.compare(a.sharesSort, b.sharesSort);
                if (cmp != 0) {
                    return ascending ? cmp : -cmp;
                }
                return Integer.compare(a.originalIndex, b.originalIndex);
            });
        }

        @Override
        public void onDestroy() {
            items.clear();
        }

        @Override
        public int getCount() {
            return items.size();
        }

        @Override
        public RemoteViews getViewAt(int position) {
            if (position < 0 || position >= items.size()) {
                return null;
            }

            RowItem row = items.get(position);
            RemoteViews rv = new RemoteViews(
                context.getPackageName(),
                R.layout.widget_holding_row
            );

            rv.setTextViewText(R.id.row_symbol, row.symbol);
            rv.setTextViewText(R.id.row_name, row.name);
            rv.setTextViewText(R.id.row_value, row.valueFormatted);
            rv.setTextViewText(R.id.row_cost, row.costFormatted);
            rv.setTextViewText(R.id.row_shares, row.sharesFormatted);
            rv.setTextViewText(R.id.row_price, row.priceFormatted);

            boolean showDaily = WidgetStore.MODE_DAILY.equals(changeMode);
            String pct = showDaily ? row.dailyPctFormatted : row.totalPctFormatted;
            String abs = showDaily ? row.dailyAbsFormatted : row.totalAbsFormatted;
            String dir = showDaily ? row.dailyDirection : row.totalDirection;

            WidgetStore.GainStyle style = WidgetStore.resolveGainStyle(gainScheme, dir);
            rv.setTextViewText(R.id.row_change_pct, style.arrowPrefix + pct);
            rv.setTextColor(R.id.row_change_pct, style.textColor);
            rv.setTextViewText(R.id.row_change_abs, abs);
            rv.setTextColor(R.id.row_change_abs, style.textColor);

            Intent fillInIntent = new Intent();
            fillInIntent.putExtra(
                MainActivity.EXTRA_TARGET_PATH,
                "/holdings/" + Uri.encode(row.symbol)
            );
            rv.setOnClickFillInIntent(R.id.widget_row_root, fillInIntent);

            return rv;
        }

        @Override
        public RemoteViews getLoadingView() {
            return null;
        }

        @Override
        public int getViewTypeCount() {
            return 1;
        }

        @Override
        public long getItemId(int position) {
            if (position >= 0 && position < items.size()) {
                return items.get(position).symbol.hashCode();
            }
            return position;
        }

        @Override
        public boolean hasStableIds() {
            return true;
        }
    }
}
