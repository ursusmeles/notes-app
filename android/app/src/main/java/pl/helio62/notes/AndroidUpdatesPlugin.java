package pl.helio62.notes;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;
import android.widget.Toast;
import androidx.appcompat.app.AlertDialog;
import androidx.core.content.FileProvider;
import androidx.core.content.pm.PackageInfoCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.math.BigInteger;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.DigestInputStream;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONObject;

@CapacitorPlugin(name = "AndroidUpdates")
public class AndroidUpdatesPlugin extends Plugin {
    private String message(int id, Object... args) {
        return NotesLanguagePlugin.message(getContext(), id, args);
    }

    private static final String UPDATE_PATH = "/api/android-update";
    private static final String APK_TYPE = "application/vnd.android.package-archive";
    private static final int APK_LIMIT = 64 * 1024 * 1024;
    private final ExecutorService requests = Executors.newSingleThreadExecutor();
    private final AtomicBoolean checking = new AtomicBoolean();
    private int offeredVersion;

    private record Release(int code, String name, String sha256, int bytes) {}

    @PluginMethod
    public void check(PluginCall call) {
        if (!checking.compareAndSet(false, true)) { call.resolve(); return; }
        requests.execute(() -> {
            try {
                URI server = URI.create(call.getString("server", ""));
                String key = call.getString("token", "");
                if (!"https".equals(server.getScheme()) || server.getHost() == null || server.getUserInfo() != null ||
                    server.getQuery() != null || server.getFragment() != null || !server.getPath().isEmpty() ||
                    !key.matches("[A-Za-z0-9_-]+")) return;
                Release release = findRelease(server, key);
                if (release != null && release.code() > PackageInfoCompat.getLongVersionCode(installedPackage())) {
                    onScreen(() -> offer(server, key, release));
                }
            } catch (Exception ignored) {
                // Checking for an update must also allow Notes to start offline.
            } finally {
                checking.set(false);
                call.resolve();
            }
        });
    }

    private static Release findRelease(URI server, String key) throws Exception {
        HttpURLConnection response = request(server.resolve(UPDATE_PATH).toURL(), key, 5000);
        try {
            if (response.getResponseCode() != 200) return null;
            ByteArrayOutputStream body = new ByteArrayOutputStream();
            try (InputStream input = response.getInputStream()) { copy(input, body, 4096); }
            JSONObject data = new JSONObject(new String(body.toByteArray(), StandardCharsets.UTF_8));
            Release release = new Release(data.getInt("versionCode"), data.getString("versionName"),
                data.getString("sha256"), data.getInt("bytes"));
            return release.code() > 0 && release.name().matches("\\d+\\.\\d+\\.\\d+") &&
                release.sha256().matches("[a-f0-9]{64}") && release.bytes() > 0 && release.bytes() <= APK_LIMIT
                ? release : null;
        } finally { response.disconnect(); }
    }

    private void offer(URI server, String key, Release release) {
        if (release.code() <= offeredVersion) return;
        offeredVersion = release.code();
        new AlertDialog.Builder(getActivity()).setTitle(message(R.string.update_available))
            .setMessage(message(R.string.update_version, release.name()))
            .setNegativeButton(message(R.string.update_later), null)
            .setPositiveButton(message(R.string.update_install), (dialog, button) -> download(server, key, release)).show();
    }

    private void download(URI server, String key, Release release) {
        Toast.makeText(getActivity(), message(R.string.update_downloading), Toast.LENGTH_SHORT).show();
        requests.execute(() -> {
            try {
                File apk = downloadPackage(server, key, release);
                onScreen(() -> openInstaller(apk));
            } catch (Exception error) {
                onScreen(() -> new AlertDialog.Builder(getActivity()).setTitle(message(R.string.update_download_failed))
                    .setNegativeButton(message(R.string.app_close), null)
                    .setPositiveButton(message(R.string.app_retry), (dialog, button) -> download(server, key, release)).show());
            }
        });
    }

    private File downloadPackage(URI server, String key, Release release) throws Exception {
        File directory = new File(getContext().getCacheDir(), "updates");
        if (!directory.isDirectory() && !directory.mkdirs()) throw new IOException("Cannot create update cache");
        File temporary = File.createTempFile("notes-", ".apk", directory);
        HttpURLConnection response = null;
        try {
            String path = UPDATE_PATH + "/" + release.code() + "/" + release.sha256() + ".apk";
            response = request(server.resolve(path).toURL(), key, 20000);
            if (response.getResponseCode() != 200 || !APK_TYPE.equals(response.getContentType())) {
                throw new IOException("The update is unavailable");
            }
            MessageDigest hash = MessageDigest.getInstance("SHA-256");
            try (DigestInputStream input = new DigestInputStream(response.getInputStream(), hash);
                 FileOutputStream output = new FileOutputStream(temporary)) {
                if (copy(input, output, release.bytes()) != release.bytes()) throw new IOException("Incomplete APK");
            }
            String digest = String.format(Locale.ROOT, "%064x", new BigInteger(1, hash.digest()));
            PackageInfo installed = installedPackage();
            PackageInfo archive = getContext().getPackageManager().getPackageArchiveInfo(temporary.getAbsolutePath(), signatureFlags());
            if (!digest.equals(release.sha256()) || archive == null || !installed.packageName.equals(archive.packageName) ||
                PackageInfoCompat.getLongVersionCode(archive) != release.code() ||
                release.code() <= PackageInfoCompat.getLongVersionCode(installed) ||
                !Arrays.equals(signatures(installed), signatures(archive))) throw new IOException("APK verification failed");
            File apk = new File(directory, "notes.apk");
            if (!temporary.renameTo(apk)) throw new IOException("Cannot save update");
            return apk;
        } finally {
            if (response != null) response.disconnect();
            temporary.delete();
        }
    }

    private void openInstaller(File apk) {
        try {
            Intent installer = new Intent(Intent.ACTION_VIEW).setDataAndType(
                FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk), APK_TYPE)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(installer);
        } catch (RuntimeException error) {
            Toast.makeText(getActivity(), message(R.string.update_install_failed), Toast.LENGTH_LONG).show();
        }
    }

    private PackageInfo installedPackage() throws PackageManager.NameNotFoundException {
        return getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), signatureFlags());
    }

    @SuppressWarnings("deprecation")
    private static int signatureFlags() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.P ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
    }

    @SuppressWarnings("deprecation")
    private static Signature[] signatures(PackageInfo info) {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.P ? info.signingInfo.getApkContentsSigners() : info.signatures;
    }

    private static HttpURLConnection request(URL url, String key, int timeout) throws IOException {
        HttpURLConnection response = (HttpURLConnection) url.openConnection();
        response.setInstanceFollowRedirects(false);
        response.setConnectTimeout(timeout);
        response.setReadTimeout(timeout);
        response.setRequestProperty("Authorization", "Bearer " + key);
        return response;
    }

    private static int copy(InputStream input, OutputStream output, int limit) throws IOException {
        byte[] buffer = new byte[16384];
        int bytes = 0;
        for (int count; (count = input.read(buffer)) != -1;) {
            bytes += count;
            if (bytes > limit) throw new IOException("Update response is too large");
            output.write(buffer, 0, count);
        }
        return bytes;
    }

    private void onScreen(Runnable action) {
        Activity activity = getActivity();
        if (activity != null) activity.runOnUiThread(() -> {
            if (!activity.isFinishing() && !activity.isDestroyed()) action.run();
        });
    }

    @Override
    protected void handleOnDestroy() {
        requests.shutdownNow();
        super.handleOnDestroy();
    }
}
