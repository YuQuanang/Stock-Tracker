package app.kestrel.folio.widget;

import android.content.Context;
import android.net.Uri;
import android.webkit.CookieManager;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.zip.GZIPInputStream;
import org.json.JSONObject;

/**
 * Battery-conscious HTTPS client for `/api/widget/portfolio`.
 * Uses gzip compression and short 7-8s timeouts without booting WebView.
 */
public final class WidgetHttpClient {
    private static final int CONNECT_TIMEOUT_MS = 7_000;
    private static final int READ_TIMEOUT_MS = 8_000;

    private WidgetHttpClient() {}

    public static JSONObject fetchPortfolioSnapshot(
        Context context,
        String portfolioId
    ) throws Exception {
        String serverUrl = WidgetStore.getServerUrl(context);
        String widgetToken = WidgetStore.getWidgetToken(context);

        Uri.Builder uriBuilder = Uri.parse(serverUrl + "/api/widget/portfolio")
            .buildUpon();
        if (portfolioId != null && !portfolioId.trim().isEmpty()) {
            uriBuilder.appendQueryParameter("portfolioId", portfolioId.trim());
        }

        URL url = new URL(uriBuilder.build().toString());
        HttpURLConnection conn = (HttpURLConnection) url.openConnection();
        try {
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(READ_TIMEOUT_MS);
            conn.setUseCaches(false);
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestProperty("Accept-Encoding", "gzip");

            if (widgetToken != null && !widgetToken.isEmpty()) {
                conn.setRequestProperty("Authorization", "Bearer " + widgetToken);
            } else {
                // Fallback to persisted WebView cookie if user already signed in
                // before `NativeBridge` minted a widget token.
                try {
                    String cookie = CookieManager.getInstance().getCookie(serverUrl);
                    if (cookie != null && !cookie.isEmpty()) {
                        conn.setRequestProperty("Cookie", cookie);
                    }
                } catch (Throwable ignored) {
                    // Safe no-op if WebView cookie store is unavailable in background
                }
            }

            int status = conn.getResponseCode();
            if (status == HttpURLConnection.HTTP_UNAUTHORIZED) {
                return null;
            }
            if (status < 200 || status >= 300) {
                throw new IllegalStateException("Widget HTTP status " + status);
            }

            InputStream rawStream = conn.getInputStream();
            String encoding = conn.getContentEncoding();
            InputStream decodedStream =
                encoding != null && encoding.toLowerCase().contains("gzip")
                    ? new GZIPInputStream(rawStream)
                    : rawStream;

            ByteArrayOutputStream buffer = new ByteArrayOutputStream();
            byte[] chunk = new byte[2048];
            int read;
            while ((read = decodedStream.read(chunk)) != -1) {
                buffer.write(chunk, 0, read);
            }
            decodedStream.close();

            String body = new String(buffer.toByteArray(), StandardCharsets.UTF_8);
            return new JSONObject(body);
        } finally {
            conn.disconnect();
        }
    }
}
