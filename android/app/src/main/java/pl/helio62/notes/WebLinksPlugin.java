package pl.helio62.notes;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@CapacitorPlugin(name = "WebLinks")
public class WebLinksPlugin extends Plugin {
    private static final int PAGE_LIMIT = 256 * 1024;
    private static final int ICON_LIMIT = 96 * 1024;
    private static final Pattern CHARSET = Pattern.compile("charset\\s*=\\s*[\"']?([^;\\s\"']+)", Pattern.CASE_INSENSITIVE);
    private final ExecutorService requests = Executors.newFixedThreadPool(2);

    @PluginMethod
    public void preview(PluginCall call) {
        final boolean icon = call.getBoolean("icon", false);
        requests.execute(() -> {
            try {
                call.resolve(fetch(call.getString("url", ""), icon));
            } catch (IOException | IllegalArgumentException error) {
                call.reject(NotesLanguagePlugin.message(getContext(), R.string.preview_unavailable));
            }
        });
    }

    @PluginMethod
    public void open(PluginCall call) {
        try {
            URL url = webUrl(call.getString("url", ""));
            getActivity().runOnUiThread(() -> {
                Intent intent = browserIntent(Uri.parse(url.toExternalForm()));
                Intent probe = browserIntent(Uri.parse("https://example.com/"));
                ResolveInfo browser = getContext().getPackageManager().resolveActivity(probe, 0);
                if (browser != null && !browser.activityInfo.packageName.equals("android")) {
                    intent.setPackage(browser.activityInfo.packageName);
                }
                try {
                    getActivity().startActivity(intent);
                    call.resolve();
                } catch (ActivityNotFoundException error) {
                    call.reject(NotesLanguagePlugin.message(getContext(), R.string.browser_unavailable));
                }
            });
        } catch (IOException error) {
            call.reject(NotesLanguagePlugin.message(getContext(), R.string.link_invalid));
        }
    }

    private static Intent browserIntent(Uri uri) {
        return new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE);
    }

    private static URL webUrl(String value) throws IOException {
        URL url = new URL(value);
        if ((!url.getProtocol().equals("http") && !url.getProtocol().equals("https")) ||
            url.getHost().isEmpty() || url.getUserInfo() != null) {
            throw new IOException("Invalid web URL");
        }
        return url;
    }

    private static JSObject fetch(String value, boolean icon) throws IOException {
        URL url = webUrl(value);
        for (int attempt = 0; attempt < 4; attempt++) {
            HttpURLConnection connection = (HttpURLConnection) url.openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(3500);
            connection.setReadTimeout(3500);
            connection.setRequestProperty("Accept", icon ? "image/*" : "text/html,application/xhtml+xml");
            try {
                int status = connection.getResponseCode();
                if (status >= 300 && status < 400) {
                    String location = connection.getHeaderField("Location");
                    if (location == null) break;
                    url = webUrl(new URL(url, location).toExternalForm());
                    continue;
                }
                if (status < 200 || status >= 300) break;
                String contentType = connection.getContentType();
                String mime = contentType == null ? "" : contentType.split(";", 2)[0].trim().toLowerCase(Locale.ROOT);
                if (icon ? !isImage(mime) : !mime.equals("text/html") && !mime.equals("application/xhtml+xml")) break;
                byte[] bytes = readPrefix(connection, icon ? ICON_LIMIT + 1 : PAGE_LIMIT);
                if (icon && bytes.length > ICON_LIMIT) break;
                JSObject result = new JSObject();
                result.put("url", url.toExternalForm());
                result.put("content", icon ? "data:" + mime + ";base64," + Base64.encodeToString(bytes, Base64.NO_WRAP)
                    : new String(bytes, charset(contentType)));
                return result;
            } finally {
                connection.disconnect();
            }
        }
        throw new IOException("Unsupported web response");
    }

    private static boolean isImage(String mime) {
        return switch (mime) {
            case "image/png", "image/jpeg", "image/gif", "image/webp", "image/svg+xml", "image/x-icon", "image/vnd.microsoft.icon", "image/ico" -> true;
            default -> false;
        };
    }

    private static Charset charset(String contentType) {
        if (contentType != null) {
            Matcher match = CHARSET.matcher(contentType);
            if (match.find()) {
                try { return Charset.forName(match.group(1)); }
                catch (IllegalArgumentException ignored) { }
            }
        }
        return StandardCharsets.UTF_8;
    }

    private static byte[] readPrefix(HttpURLConnection connection, int limit) throws IOException {
        try (InputStream input = connection.getInputStream(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[4096];
            while (output.size() < limit) {
                int count = input.read(buffer, 0, Math.min(buffer.length, limit - output.size()));
                if (count < 0) break;
                output.write(buffer, 0, count);
            }
            return output.toByteArray();
        }
    }

    @Override
    protected void handleOnDestroy() {
        requests.shutdownNow();
        super.handleOnDestroy();
    }
}
