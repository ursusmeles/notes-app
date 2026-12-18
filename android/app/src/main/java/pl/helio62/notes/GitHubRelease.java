package pl.helio62.notes;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.math.BigInteger;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.DigestInputStream;
import java.security.MessageDigest;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

// The web view never supplies a repository, download URL, digest or credentials.
record GitHubRelease(String version, String sha256, int bytes) {
    private static final String REPO = "ursusmeles/notes-app";
    private static final String LATEST = "https://api.github.com/repos/" + REPO + "/releases/latest";
    private static final String VERSION = "([0-9]{1,9}\\.){2}[0-9]{1,9}";
    private static final int APK_LIMIT = 64 * 1024 * 1024;

    private static String assetUrl(String version) {
        return "https://github.com/" + REPO + "/releases/download/v" + version + "/Notes.apk";
    }

    static GitHubRelease latest() throws Exception {
        HttpURLConnection response = request(new URL(LATEST), 6000);
        response.setRequestProperty("Accept", "application/vnd.github+json");
        ByteArrayOutputStream body = new ByteArrayOutputStream();
        try {
            if (response.getResponseCode() != 200) throw new IOException("Release unavailable");
            try (InputStream input = response.getInputStream()) { copy(input, body, 256 * 1024); }
        } finally { response.disconnect(); }

        JSONObject release = new JSONObject(new String(body.toByteArray(), StandardCharsets.UTF_8));
        String tag = release.getString("tag_name");
        if (release.getBoolean("draft") || release.getBoolean("prerelease") || !tag.matches("v" + VERSION)) {
            throw new IOException("Invalid stable release");
        }
        String version = tag.substring(1);
        JSONArray assets = release.getJSONArray("assets");
        for (int i = 0; i < assets.length(); i++) {
            JSONObject asset = assets.getJSONObject(i);
            if (!"Notes.apk".equals(asset.getString("name"))) continue;
            String digest = asset.getString("digest");
            long bytes = asset.getLong("size");
            if (!"uploaded".equals(asset.getString("state")) || bytes < 1 || bytes > APK_LIMIT ||
                !assetUrl(version).equals(asset.getString("browser_download_url")) ||
                !digest.matches("sha256:[a-f0-9]{64}")) break;
            return new GitHubRelease(version, digest.substring(7), (int) bytes);
        }
        throw new IOException("No verified release asset");
    }

    boolean newerThan(String installed) {
        if (installed == null || !installed.matches(VERSION)) return false;
        String[] current = installed.split("\\.");
        String[] next = version.split("\\.");
        for (int i = 0; i < next.length; i++) {
            int order = Integer.compare(Integer.parseInt(next[i]), Integer.parseInt(current[i]));
            if (order != 0) return order > 0;
        }
        return false;
    }

    private static HttpURLConnection request(URL url, int timeout) throws IOException {
        HttpURLConnection response = (HttpURLConnection) url.openConnection();
        response.setInstanceFollowRedirects(false);
        response.setUseCaches(false);
        response.setConnectTimeout(timeout);
        response.setReadTimeout(timeout);
        response.setRequestProperty("User-Agent", "Notes-Android-Updater");
        return response;
    }

    void download(File temporary) throws Exception {
        URL url = new URL(assetUrl(version));
        for (int hop = 0; hop < 4; hop++) {
            HttpURLConnection response = request(url, 20000);
            try {
                int status = response.getResponseCode();
                if (status == 301 || status == 302 || status == 303 || status == 307 || status == 308) {
                    String location = response.getHeaderField("Location");
                    if (location == null) break;
                    url = new URL(url, location);
                    if (!"https".equals(url.getProtocol()) || url.getUserInfo() != null ||
                        (url.getPort() != -1 && url.getPort() != 443) ||
                        !("release-assets.githubusercontent.com".equals(url.getHost()) ||
                          "objects.githubusercontent.com".equals(url.getHost()))) break;
                    continue;
                }
                if (status != 200) break;
                MessageDigest hash = MessageDigest.getInstance("SHA-256");
                try (DigestInputStream input = new DigestInputStream(response.getInputStream(), hash);
                     FileOutputStream output = new FileOutputStream(temporary)) {
                    if (copy(input, output, bytes) != bytes) throw new IOException("Incomplete APK");
                }
                String digest = String.format(Locale.ROOT, "%064x", new BigInteger(1, hash.digest()));
                if (!sha256.equals(digest)) throw new IOException("APK checksum mismatch");
                return;
            } finally { response.disconnect(); }
        }
        throw new IOException("APK unavailable");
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
}
