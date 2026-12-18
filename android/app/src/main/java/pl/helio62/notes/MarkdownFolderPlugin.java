package pl.helio62.notes;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

@CapacitorPlugin(name = "MarkdownFolder")
public class MarkdownFolderPlugin extends Plugin {
    private static final int ACCESS = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
    private static final String[] COLUMNS = { Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME,
        Document.COLUMN_MIME_TYPE, Document.COLUMN_SIZE, Document.COLUMN_LAST_MODIFIED };
    private final Map<String, Uri> directories = new HashMap<>();
    private final Map<String, Map<String, Uri>> files = new HashMap<>();

    private SharedPreferences settings() {
        return getContext().getSharedPreferences("notes-markdown", Context.MODE_PRIVATE);
    }

    private ContentResolver resolver() { return getContext().getContentResolver(); }

    @PluginMethod
    public void choose(PluginCall call) {
        Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
            .addFlags(ACCESS | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
        startActivityForResult(call, picker, "selected");
    }

    @ActivityCallback
    private void selected(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Uri uri = result.getData() == null ? null : result.getData().getData();
        if (result.getResultCode() != Activity.RESULT_OK || uri == null) {
            call.resolve(new JSObject().put("connected", false));
            return;
        }
        try {
            resolver().takePersistableUriPermission(uri, ACCESS);
            String previous = settings().getString("tree", null);
            settings().edit().putString("tree", uri.toString()).apply();
            if (previous != null && !previous.equals(uri.toString())) release(previous);
            call.resolve(new JSObject().put("connected", true));
        } catch (SecurityException error) { call.reject("Folder permission required"); }
    }

    @PluginMethod
    public void status(PluginCall call) {
        String tree = settings().getString("tree", null);
        if (tree != null && resolver().getPersistedUriPermissions().stream().noneMatch(p ->
            p.getUri().toString().equals(tree) && p.isReadPermission() && p.isWritePermission())) {
            call.reject("Folder permission required");
            return;
        }
        call.resolve(new JSObject().put("connected", tree != null));
    }

    private void release(String tree) {
        try { resolver().releasePersistableUriPermission(Uri.parse(tree), ACCESS); }
        catch (SecurityException ignored) { /* Already revoked. */ }
    }

    @PluginMethod
    public void forget(PluginCall call) {
        String tree = settings().getString("tree", null);
        settings().edit().remove("tree").apply();
        if (tree != null) release(tree);
        directories.clear();
        files.clear();
        call.resolve();
    }

    @PluginMethod public void list(PluginCall call) { execute(() -> run(call)); }
    @PluginMethod public void read(PluginCall call) { execute(() -> run(call)); }
    @PluginMethod public void replace(PluginCall call) { execute(() -> run(call)); }

    private static boolean valid(String name) {
        return !name.isEmpty() && !name.equals(".") && !name.equals("..") &&
            !name.contains("/") && !name.contains("\\") && name.indexOf(0) == -1;
    }

    private void run(PluginCall call) {
        try {
            String grant = settings().getString("tree", null);
            if (grant == null) throw new IOException();
            Uri tree = Uri.parse(grant);
            Uri root = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
            String dir = call.getString("directory", "");
            if (call.getMethodName().equals("list")) {
                if (dir.isEmpty()) {
                    directories.clear();
                    files.clear();
                    directories.put("", root);
                } else if (call.getBoolean("create", false) && !directories.containsKey(dir)) {
                    int split = dir.lastIndexOf('/');
                    String name = dir.substring(split + 1);
                    Uri parent = directories.get(split < 0 ? "" : dir.substring(0, split));
                    if (!valid(name) || parent == null) throw new IOException();
                    directories.put(dir, create(parent, Document.MIME_TYPE_DIR, name));
                }
                Uri parent = directories.get(dir);
                if (parent == null) throw new IOException();
                files.put(dir, new HashMap<>());
                call.resolve(new JSObject().put("entries", children(parent, dir)));
                return;
            }
            String name = call.getString("name", "");
            Map<String, Uri> contents = files.get(dir);
            if (dir.isEmpty() || contents == null || !valid(name) ||
                !name.matches("(?i).+\\.md|\\.notes-[0-9a-f]{64}\\.json")) throw new IOException();
            Uri file = contents.get(name);
            if (call.getMethodName().equals("read")) {
                call.resolve(new JSObject().put("data", text(file)));
            } else {
                replace(directories.get(dir), contents, name, file, call.getString("expected"), call.getString("data"));
                call.resolve();
            }
        } catch (IOException | RuntimeException error) { call.reject("Cannot access Markdown folder"); }
    }

    // Only resolve document IDs discovered inside the granted tree. A single
    // directory query supplies names, sizes and times for every note.
    private JSArray children(Uri parent, String dir) throws IOException {
        JSArray result = new JSArray();
        Uri list = DocumentsContract.buildChildDocumentsUriUsingTree(parent, DocumentsContract.getDocumentId(parent));
        try (Cursor cursor = resolver().query(list, COLUMNS, null, null, null)) {
            if (cursor == null || cursor.getExtras().getBoolean(DocumentsContract.EXTRA_LOADING)) throw new IOException();
            while (cursor.moveToNext()) {
                String name = cursor.getString(1);
                boolean directory = Document.MIME_TYPE_DIR.equals(cursor.getString(2));
                Uri child = DocumentsContract.buildDocumentUriUsingTree(parent, cursor.getString(0));
                if (name == null || !valid(name)) continue;
                if (directory) directories.put(dir.isEmpty() ? name : dir + "/" + name, child);
                else if (!dir.isEmpty() && files.get(dir).put(name, child) != null) throw new IOException();
                result.put(new JSObject().put("name", name).put("directory", directory)
                    .put("size", cursor.getLong(3)).put("modified", cursor.getLong(4)));
            }
        }
        return result;
    }

    private String text(Uri file) throws IOException {
        if (file == null) throw new IOException();
        try (InputStream input = resolver().openInputStream(file)) {
            if (input == null) throw new IOException();
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            byte[] buffer = new byte[16384];
            int count;
            while ((count = input.read(buffer)) != -1) {
                if (bytes.size() + count > 16 * 1024 * 1024) throw new IOException();
                bytes.write(buffer, 0, count);
            }
            return StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes.toByteArray())).toString();
        }
    }

    private Uri create(Uri parent, String type, String name) throws IOException {
        Uri uri = DocumentsContract.createDocument(resolver(), parent, type, name);
        return named(uri, name);
    }

    private Uri named(Uri uri, String name) throws IOException {
        if (uri == null) throw new IOException();
        try (Cursor c = resolver().query(uri, new String[]{Document.COLUMN_DISPLAY_NAME}, null, null, null)) {
            if (c == null || !c.moveToFirst() || !name.equals(c.getString(0))) throw new IOException();
        }
        return uri;
    }

    private void replace(Uri parent, Map<String, Uri> contents, String name, Uri file, String expected, String data) throws IOException {
        if ((file == null) != (expected == null)) throw new IOException();
        if (data == null) {
            if (expected == null || !name.endsWith(".md") || !expected.equals(text(file)) ||
                !DocumentsContract.deleteDocument(resolver(), file)) throw new IOException();
            contents.remove(name);
            return;
        }
        // Never truncate the original. Verify the staged bytes, then swap names.
        String token = ".notes-" + UUID.randomUUID();
        Uri staged = create(parent, "application/octet-stream", token + ".tmp");
        Uri backup = null;
        try {
            try (OutputStream out = resolver().openOutputStream(staged, "wt")) {
                if (out == null) throw new IOException();
                out.write(data.getBytes(StandardCharsets.UTF_8));
            }
            if (!data.equals(text(staged))) throw new IOException();
            if (file != null) {
                if (!expected.equals(text(file))) throw new IOException();
                backup = DocumentsContract.renameDocument(resolver(), file, token + ".bak");
                if (backup == null) throw new IOException();
            }
            Uri saved = named(DocumentsContract.renameDocument(resolver(), staged, name), name);
            staged = null;
            contents.put(name, saved);
        } finally {
            if (staged != null) {
                if (backup != null) DocumentsContract.renameDocument(resolver(), backup, name);
                DocumentsContract.deleteDocument(resolver(), staged);
            } else if (backup != null) DocumentsContract.deleteDocument(resolver(), backup);
        }
    }
}
