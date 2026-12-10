package app.kestrel.folio.widget;

import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Legacy `< API 31` `RemoteViewsService` fallback adapter for the Kestrel Home
 * Screen Portfolio Widget. On Android 12+ (`API 31+`), `PortfolioWidgetProvider`
 * delivers `RemoteCollectionItems` atomically in `< 16ms` via `WidgetRowBinder`.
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

    private static final class HoldingsRemoteViewsFactory implements RemoteViewsFactory {
        private final Context context;
        private final int appWidgetId;
        private final List<WidgetRowBinder.RowItem> items = new ArrayList<>();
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
            if (WidgetStore.MODE_EXTENDED.equals(changeMode)
                && !PortfolioWidgetProvider.snapshotHasExtendedData(rawSnapshot)) {
                changeMode = WidgetStore.MODE_DAILY;
            }

            try {
                JSONObject root = new JSONObject(rawSnapshot);
                JSONArray arr = root.optJSONArray("holdings");
                items.addAll(WidgetRowBinder.loadAndSortRows(arr, sortMode, changeMode));
            } catch (Exception ignored) {
                // Keep empty list if JSON corrupted
            }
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
            return WidgetRowBinder.bindRowRemoteViews(
                context.getPackageName(),
                items.get(position),
                changeMode,
                gainScheme
            );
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
                WidgetRowBinder.RowItem row = items.get(position);
                return ((long) row.symbol.hashCode() << 16) | (row.originalIndex & 0xFFFFL);
            }
            return position;
        }

        @Override
        public boolean hasStableIds() {
            return true;
        }
    }
}
