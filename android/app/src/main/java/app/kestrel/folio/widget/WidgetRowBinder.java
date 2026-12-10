package app.kestrel.folio.widget;

import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.widget.RemoteViews;
import androidx.annotation.RequiresApi;
import app.kestrel.folio.MainActivity;
import app.kestrel.folio.R;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Shared synchronous row parser, sorter, and `RemoteViews` builder for the
 * Kestrel Home Screen Portfolio Widget.
 *
 * Sorting specification:
 *  - `SORT_DEFAULT`:
 *      - When `changeMode` is `MODE_TOTAL`: sorts descending (`highest -> lowest`)
 *        by `totalAbsSort` (Total Unrealized P&L amount in base currency SGD).
 *      - When `changeMode` is `MODE_DAILY`: sorts descending (`highest -> lowest`)
 *        by `dailyAbsSort` (Daily Change amount in base currency SGD).
 *      - Unpriced positions remain cleanly anchored at the bottom.
 *  - `SORT_VALUE_ASC` / `SORT_VALUE_DESC`: sorts by `valueSort` (SGD market value).
 *  - `SORT_SHARES_ASC` / `SORT_SHARES_DESC`: sorts by `sharesSort` (share count).
 */
public final class WidgetRowBinder {

    private WidgetRowBinder() {}

    public static final class RowItem {
        public final int originalIndex;
        public final String symbol;
        public final String name;
        public final boolean hasValueSort;
        public final double valueSort;
        public final double sharesSort;
        public final boolean hasTotalAbsSort;
        public final double totalAbsSort;
        public final boolean hasDailyAbsSort;
        public final double dailyAbsSort;
        public final boolean hasExtendedAbsSort;
        public final double extendedAbsSort;
        public final boolean hasExtendedData;
        public final String valueFormatted;
        public final String costFormatted;
        public final String sharesFormatted;
        public final String priceFormatted;
        public final String totalPctFormatted;
        public final String totalAbsFormatted;
        public final String totalDirection;
        public final String dailyPctFormatted;
        public final String dailyAbsFormatted;
        public final String dailyDirection;
        public final String extendedPriceFormatted;
        public final String extendedPctFormatted;
        public final String extendedAbsFormatted;
        public final String extendedDirection;

        public RowItem(int originalIndex, JSONObject obj) {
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

            String extPrice = obj.isNull("extendedPriceFormatted")
                ? null
                : obj.optString("extendedPriceFormatted", "");
            String extPct = obj.isNull("extendedPctFormatted")
                ? null
                : obj.optString("extendedPctFormatted", "");
            String extAbs = obj.isNull("extendedAbsFormatted")
                ? null
                : obj.optString("extendedAbsFormatted", "");
            String extDir = obj.isNull("extendedDirection")
                ? "flat"
                : obj.optString("extendedDirection", "flat");

            boolean hasExt =
                extPrice != null && !extPrice.isEmpty() && !"—".equals(extPrice);
            this.hasExtendedData = hasExt;
            this.extendedPriceFormatted = hasExt ? extPrice : null;
            this.extendedPctFormatted =
                hasExt && extPct != null && !extPct.isEmpty() ? extPct : "—";
            this.extendedAbsFormatted =
                hasExt && extAbs != null && !extAbs.isEmpty() ? extAbs : "—";
            this.extendedDirection = hasExt ? extDir : "flat";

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

            if (obj.has("totalAbsSort") && !obj.isNull("totalAbsSort")) {
                double t = obj.optDouble("totalAbsSort", Double.NaN);
                this.hasTotalAbsSort = !Double.isNaN(t);
                this.totalAbsSort = this.hasTotalAbsSort ? t : 0.0;
            } else {
                double fallbackTotal = parseFormattedNumericFallback(this.totalAbsFormatted);
                this.hasTotalAbsSort = !Double.isNaN(fallbackTotal);
                this.totalAbsSort = this.hasTotalAbsSort ? fallbackTotal : 0.0;
            }

            if (obj.has("dailyAbsSort") && !obj.isNull("dailyAbsSort")) {
                double d = obj.optDouble("dailyAbsSort", Double.NaN);
                this.hasDailyAbsSort = !Double.isNaN(d);
                this.dailyAbsSort = this.hasDailyAbsSort ? d : 0.0;
            } else {
                double fallbackDaily = parseFormattedNumericFallback(this.dailyAbsFormatted);
                this.hasDailyAbsSort = !Double.isNaN(fallbackDaily);
                this.dailyAbsSort = this.hasDailyAbsSort ? fallbackDaily : 0.0;
            }

            if (hasExt && obj.has("extendedAbsSort") && !obj.isNull("extendedAbsSort")) {
                double e = obj.optDouble("extendedAbsSort", Double.NaN);
                this.hasExtendedAbsSort = !Double.isNaN(e);
                this.extendedAbsSort = this.hasExtendedAbsSort ? e : 0.0;
            } else if (hasExt) {
                double fallbackExt = parseFormattedNumericFallback(this.extendedAbsFormatted);
                this.hasExtendedAbsSort = !Double.isNaN(fallbackExt);
                this.extendedAbsSort = this.hasExtendedAbsSort ? fallbackExt : 0.0;
            } else {
                this.hasExtendedAbsSort = false;
                this.extendedAbsSort = 0.0;
            }
        }
    }

    public static double parseFormattedNumericFallback(String formatted) {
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

    public static List<RowItem> loadAndSortRows(
        JSONArray holdingsArr,
        String sortMode,
        String changeMode
    ) {
        List<RowItem> rows = new ArrayList<>();
        if (holdingsArr == null) {
            return rows;
        }
        for (int i = 0; i < holdingsArr.length(); i++) {
            JSONObject obj = holdingsArr.optJSONObject(i);
            if (obj != null) {
                rows.add(new RowItem(i, obj));
            }
        }
        if (rows.size() > 1) {
            sortRowsInPlace(rows, sortMode, changeMode);
        }
        return rows;
    }

    public static void sortRowsInPlace(
        List<RowItem> rows,
        String sortMode,
        String changeMode
    ) {
        if (sortMode == null || WidgetStore.SORT_DEFAULT.equals(sortMode)) {
            final boolean showExtended = WidgetStore.MODE_EXTENDED.equals(changeMode);
            final boolean showDaily = WidgetStore.MODE_DAILY.equals(changeMode);
            Collections.sort(rows, (a, b) -> {
                boolean aHas = showExtended
                    ? a.hasExtendedAbsSort
                    : (showDaily ? a.hasDailyAbsSort : a.hasTotalAbsSort);
                boolean bHas = showExtended
                    ? b.hasExtendedAbsSort
                    : (showDaily ? b.hasDailyAbsSort : b.hasTotalAbsSort);
                if (aHas != bHas) {
                    return aHas ? -1 : 1;
                }
                double aAmt = showExtended
                    ? a.extendedAbsSort
                    : (showDaily ? a.dailyAbsSort : a.totalAbsSort);
                double bAmt = showExtended
                    ? b.extendedAbsSort
                    : (showDaily ? b.dailyAbsSort : b.totalAbsSort);
                // Descending order: highest positive amount at top -> largest loss at bottom
                int cmp = Double.compare(bAmt, aAmt);
                if (cmp != 0) {
                    return cmp;
                }
                int symCmp = a.symbol.compareTo(b.symbol);
                return symCmp != 0 ? symCmp : Integer.compare(a.originalIndex, b.originalIndex);
            });
            return;
        }

        final boolean isValue =
            WidgetStore.SORT_VALUE_ASC.equals(sortMode)
                || WidgetStore.SORT_VALUE_DESC.equals(sortMode);
        final boolean ascending =
            WidgetStore.SORT_VALUE_ASC.equals(sortMode)
                || WidgetStore.SORT_SHARES_ASC.equals(sortMode);

        Collections.sort(rows, (a, b) -> {
            if (isValue) {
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

    public static RemoteViews bindRowRemoteViews(
        String packageName,
        RowItem row,
        String changeMode,
        String gainScheme
    ) {
        RemoteViews rv = new RemoteViews(packageName, R.layout.widget_holding_row);

        rv.setTextViewText(R.id.row_symbol, row.symbol);
        rv.setTextViewText(R.id.row_name, row.name);
        rv.setTextViewText(R.id.row_value, row.valueFormatted);
        rv.setTextViewText(R.id.row_cost, row.costFormatted);
        rv.setTextViewText(R.id.row_shares, row.sharesFormatted);

        boolean showExtended = WidgetStore.MODE_EXTENDED.equals(changeMode);
        boolean showDaily = WidgetStore.MODE_DAILY.equals(changeMode);

        if (showExtended && row.hasExtendedData && row.extendedPriceFormatted != null) {
            rv.setTextViewText(R.id.row_price, row.extendedPriceFormatted);
            rv.setTextColor(R.id.row_price, Color.parseColor("#FBBF24"));
        } else {
            rv.setTextViewText(R.id.row_price, row.priceFormatted);
            rv.setTextColor(R.id.row_price, Color.parseColor("#9AA4B2"));
        }

        if (showExtended) {
            if (row.hasExtendedData) {
                WidgetStore.GainStyle style = WidgetStore.resolveGainStyle(
                    gainScheme,
                    row.extendedDirection
                );
                rv.setTextViewText(R.id.row_change_pct, style.arrowPrefix + row.extendedPctFormatted);
                rv.setTextColor(R.id.row_change_pct, style.textColor);
                rv.setTextViewText(R.id.row_change_abs, row.extendedAbsFormatted);
                rv.setTextColor(R.id.row_change_abs, style.textColor);
            } else {
                int muted = Color.parseColor("#6B7686");
                rv.setTextViewText(R.id.row_change_pct, "—");
                rv.setTextColor(R.id.row_change_pct, muted);
                rv.setTextViewText(R.id.row_change_abs, "Closed");
                rv.setTextColor(R.id.row_change_abs, muted);
            }
        } else {
            String pct = showDaily ? row.dailyPctFormatted : row.totalPctFormatted;
            String abs = showDaily ? row.dailyAbsFormatted : row.totalAbsFormatted;
            String dir = showDaily ? row.dailyDirection : row.totalDirection;

            WidgetStore.GainStyle style = WidgetStore.resolveGainStyle(gainScheme, dir);
            rv.setTextViewText(R.id.row_change_pct, style.arrowPrefix + pct);
            rv.setTextColor(R.id.row_change_pct, style.textColor);
            rv.setTextViewText(R.id.row_change_abs, abs);
            rv.setTextColor(R.id.row_change_abs, style.textColor);
        }

        Intent fillInIntent = new Intent();
        fillInIntent.putExtra(
            MainActivity.EXTRA_TARGET_PATH,
            "/holdings/" + Uri.encode(row.symbol)
        );
        rv.setOnClickFillInIntent(R.id.widget_row_root, fillInIntent);

        return rv;
    }

    @RequiresApi(api = Build.VERSION_CODES.S)
    public static RemoteViews.RemoteCollectionItems buildRemoteCollectionItems(
        String packageName,
        JSONArray holdingsArr,
        String sortMode,
        String changeMode,
        String gainScheme
    ) {
        List<RowItem> rows = loadAndSortRows(holdingsArr, sortMode, changeMode);
        RemoteViews.RemoteCollectionItems.Builder builder =
            new RemoteViews.RemoteCollectionItems.Builder()
                .setHasStableIds(true)
                .setViewTypeCount(1);

        for (int i = 0; i < rows.size(); i++) {
            RowItem row = rows.get(i);
            long stableId = ((long) row.symbol.hashCode() << 16) | (row.originalIndex & 0xFFFFL);
            builder.addItem(
                stableId,
                bindRowRemoteViews(packageName, row, changeMode, gainScheme)
            );
        }
        return builder.build();
    }
}
