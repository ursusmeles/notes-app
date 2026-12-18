package pl.helio62.notes;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;
import androidx.core.content.FileProvider;
import androidx.core.content.pm.PackageInfoCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.IOException;
import java.util.Arrays;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "AndroidUpdates")
public class AndroidUpdatesPlugin extends Plugin {
    private static final String APK_TYPE = "application/vnd.android.package-archive";
    private final ExecutorService requests = Executors.newSingleThreadExecutor();
    private GitHubRelease latest;

    @PluginMethod
    public void check(PluginCall call) {
        requests.execute(() -> {
            try {
                latest = GitHubRelease.latest();
                String version = latest.newerThan(installedPackage().versionName) ? latest.version() : "";
                call.resolve(new JSObject().put("version", version));
            } catch (Exception error) {
                call.reject("Cannot check for updates");
            }
        });
    }

    @PluginMethod
    public void install(PluginCall call) {
        requests.execute(() -> {
            try {
                // A saved notice can outlive the process. Reacquire its trusted metadata.
                if (latest == null) latest = GitHubRelease.latest();
                PackageInfo installed = installedPackage();
                if (!latest.version().equals(call.getString("version")) || !latest.newerThan(installed.versionName)) {
                    call.reject("Release changed");
                    return;
                }
                File apk = downloadPackage(latest, installed);
                getBridge().executeOnMainThread(() -> openInstaller(apk, call));
            } catch (Exception error) {
                call.reject("Cannot download or verify update");
            }
        });
    }

    private File downloadPackage(GitHubRelease release, PackageInfo installed) throws Exception {
        File directory = new File(getContext().getCacheDir(), "updates");
        if (!directory.isDirectory() && !directory.mkdirs()) throw new IOException("Cannot create update cache");
        File temporary = File.createTempFile("notes-", ".apk", directory);
        try {
            release.download(temporary);
            PackageInfo archive = getContext().getPackageManager().getPackageArchiveInfo(temporary.getAbsolutePath(), signatureFlags());
            if (archive == null || !installed.packageName.equals(archive.packageName) ||
                !release.version().equals(archive.versionName) ||
                PackageInfoCompat.getLongVersionCode(archive) <= PackageInfoCompat.getLongVersionCode(installed) ||
                !sameSigners(installed, archive)) throw new IOException("APK verification failed");
            File apk = new File(directory, "notes.apk");
            if (!temporary.renameTo(apk)) throw new IOException("Cannot save update");
            return apk;
        } finally { temporary.delete(); }
    }

    private void openInstaller(File apk, PluginCall call) {
        Activity activity = getActivity();
        if (activity == null || activity.isFinishing() || activity.isDestroyed() || !activity.hasWindowFocus()) {
            call.reject("Installer unavailable");
            return;
        }
        try {
            Intent installer = new Intent(Intent.ACTION_VIEW).setDataAndType(
                FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk), APK_TYPE)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            activity.startActivity(installer);
            call.resolve();
        } catch (RuntimeException error) {
            call.reject("Cannot open Android installer");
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
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return info.signatures;
        return info.signingInfo == null ? null : info.signingInfo.getApkContentsSigners();
    }

    private static boolean sameSigners(PackageInfo installed, PackageInfo archive) {
        Signature[] expected = signatures(installed);
        return expected != null && expected.length > 0 && Arrays.equals(expected, signatures(archive));
    }

    @Override
    protected void handleOnDestroy() {
        requests.shutdownNow();
        super.handleOnDestroy();
    }
}
