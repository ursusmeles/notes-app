package pl.helio62.notes;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

@CapacitorPlugin(name = "NotebookFiles")
public class NotebookFilesPlugin extends Plugin {
    @PluginMethod
    public void save(PluginCall call) {
        String name = call.getString("name");
        if (name == null || !name.endsWith(".notes.json") || name.contains("/") ||
            name.contains("\\") || call.getString("data") == null) {
            call.reject(NotesLanguagePlugin.message(getContext(), R.string.notebook_invalid_file));
            return;
        }
        pickDocument(call, name, "application/json");
    }

    @PluginMethod
    public void saveAttachment(PluginCall call) {
        String name = call.getString("name");
        String data = call.getString("data");
        String mime = call.getString("mime");
        if (name == null || name.isBlank() || name.length() > 180 || name.contains("/") || name.contains("\\") ||
            data == null || data.length() > 28_000_000 || mime == null || !mime.matches("(application|text)/[a-z0-9.+-]+")) {
            call.reject(NotesLanguagePlugin.message(getContext(), R.string.notebook_invalid_file));
            return;
        }
        pickDocument(call, name, mime);
    }

    private void pickDocument(PluginCall call, String name, String mime) {
        Intent pick = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(mime)
            .putExtra(Intent.EXTRA_TITLE, name);
        startActivityForResult(call, pick, "documentSelected");
    }

    @ActivityCallback
    private void documentSelected(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Uri destination = result.getData() == null ? null : result.getData().getData();
        if (result.getResultCode() != Activity.RESULT_OK || destination == null) {
            call.resolve(new JSObject().put("saved", false));
            return;
        }
        execute(() -> {
            try (OutputStream stream = getContext().getContentResolver().openOutputStream(destination, "wt")) {
                if (stream == null) throw new IOException("Document unavailable");
                String data = call.getString("data", "");
                stream.write("saveAttachment".equals(call.getMethodName()) ? Base64.decode(data, Base64.DEFAULT) : data.getBytes(StandardCharsets.UTF_8));
            } catch (IOException | SecurityException | IllegalArgumentException error) {
                call.reject(NotesLanguagePlugin.message(getContext(), R.string.notebook_save_failed));
                return;
            }
            call.resolve(new JSObject().put("saved", true));
        });
    }
}
