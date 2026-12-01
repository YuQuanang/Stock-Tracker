package app.kestrel.folio.widget;

import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.os.Bundle;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.BaseAdapter;
import android.widget.ListView;
import android.widget.TextView;
import androidx.annotation.Nullable;
import androidx.appcompat.app.AppCompatActivity;
import app.kestrel.folio.R;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Kestrel bottom-sheet configuration screen shown when placing or reconfiguring
 * a Home Screen Portfolio Widget (`All Portfolios`, `Main Portfolio`, etc.).
 */
public class PortfolioWidgetConfigureActivity extends AppCompatActivity {
    private int appWidgetId = AppWidgetManager.INVALID_APPWIDGET_ID;
    private final List<WidgetStore.PortfolioChoice> choices = new ArrayList<>();
    private ChoiceAdapter adapter;
    private TextView statusText;
    private final ExecutorService ioExecutor = Executors.newSingleThreadExecutor();

    @Override
    protected void onCreate(@Nullable Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        overridePendingTransition(R.anim.sheet_enter, 0);
        setResult(RESULT_CANCELED);
        setContentView(R.layout.activity_widget_configure);

        Intent intent = getIntent();
        Bundle extras = intent != null ? intent.getExtras() : null;
        if (extras != null) {
            appWidgetId = extras.getInt(
                AppWidgetManager.EXTRA_APPWIDGET_ID,
                AppWidgetManager.INVALID_APPWIDGET_ID
            );
        }
        if (appWidgetId == AppWidgetManager.INVALID_APPWIDGET_ID) {
            finishWithSheetExit();
            return;
        }

        statusText = findViewById(R.id.config_status_text);
        View backdrop = findViewById(R.id.config_backdrop);
        View cancelBtn = findViewById(R.id.config_cancel_btn);
        ListView listView = findViewById(R.id.config_portfolio_list);

        backdrop.setOnClickListener((v) -> finishWithSheetExit());
        cancelBtn.setOnClickListener((v) -> finishWithSheetExit());

        String currentId = WidgetStore.getPortfolioId(this, appWidgetId);
        choices.addAll(WidgetStore.getCachedPortfolios(this));
        adapter = new ChoiceAdapter(currentId);
        listView.setAdapter(adapter);

        listView.setOnItemClickListener((parent, view, position, id) -> {
            if (position >= 0 && position < choices.size()) {
                selectPortfolioAndFinish(choices.get(position));
            }
        });

        // Refresh live portfolio list from server in background
        ioExecutor.execute(() -> {
            try {
                JSONObject snapshot = WidgetHttpClient.fetchPortfolioSnapshot(
                    getApplicationContext(),
                    currentId
                );
                if (snapshot == null) {
                    runOnUiThread(() ->
                        statusText.setText(
                            "Sign in once inside the Kestrel app to load all portfolios, or tap All Portfolios below."
                        )
                    );
                    return;
                }

                WidgetStore.saveMultiPortfolioBundle(
                    getApplicationContext(),
                    snapshot
                );
                JSONArray portfoliosArr = snapshot.optJSONArray("portfolios");
                if (portfoliosArr != null && portfoliosArr.length() > 0) {
                    List<WidgetStore.PortfolioChoice> fresh =
                        WidgetStore.getCachedPortfolios(getApplicationContext());
                    runOnUiThread(() -> {
                        choices.clear();
                        choices.addAll(fresh);
                        adapter.notifyDataSetChanged();
                    });
                }
            } catch (Exception ignored) {
                // Keep cached choices if offline
            }
        });
    }

    private void selectPortfolioAndFinish(WidgetStore.PortfolioChoice chosen) {
        boolean hadCachedSnapshot = WidgetStore.setWidgetPortfolio(
            this,
            appWidgetId,
            chosen.id,
            chosen.name
        );
        WidgetStore.setSyncing(this, appWidgetId, !hadCachedSnapshot);

        AppWidgetManager mgr = AppWidgetManager.getInstance(this);
        PortfolioWidgetProvider.renderWidget(this, mgr, appWidgetId);
        PortfolioWidgetProvider.notifyLegacyListChangedIfNeeded(mgr, appWidgetId);
        WidgetRefreshWorker.ensureHourlySchedule(this);

        // Refresh quotes quietly in background so live prices stay current
        final android.content.Context appCtx = getApplicationContext();
        final int targetId = appWidgetId;
        Executors.newSingleThreadExecutor().execute(() ->
            WidgetRefreshWorker.syncWidgetsNow(appCtx, targetId, !hadCachedSnapshot)
        );

        Intent resultValue = new Intent();
        resultValue.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId);
        setResult(RESULT_OK, resultValue);
        finishWithSheetExit();
    }

    private void finishWithSheetExit() {
        finish();
        overridePendingTransition(0, R.anim.sheet_exit);
    }

    @Override
    protected void onDestroy() {
        ioExecutor.shutdownNow();
        super.onDestroy();
    }

    private final class ChoiceAdapter extends BaseAdapter {
        private final String currentPortfolioId;

        ChoiceAdapter(String currentPortfolioId) {
            this.currentPortfolioId =
                currentPortfolioId == null ? "" : currentPortfolioId;
        }

        @Override
        public int getCount() {
            return choices.size();
        }

        @Override
        public Object getItem(int position) {
            return choices.get(position);
        }

        @Override
        public long getItemId(int position) {
            return position;
        }

        @Override
        public View getView(int position, View convertView, ViewGroup parent) {
            View row = convertView != null
                ? convertView
                : LayoutInflater.from(PortfolioWidgetConfigureActivity.this)
                    .inflate(R.layout.item_widget_portfolio_choice, parent, false);

            WidgetStore.PortfolioChoice item = choices.get(position);
            TextView nameView = row.findViewById(R.id.choice_name);
            TextView badgeView = row.findViewById(R.id.choice_badge);

            nameView.setText(item.name);
            boolean isSelected = item.id.equals(currentPortfolioId);
            badgeView.setVisibility(isSelected ? View.VISIBLE : View.GONE);
            return row;
        }
    }
}
