package pl.helio62.notes;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.widget.Toast;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

@CapacitorPlugin(name = "QuickCapture")
public class QuickCapturePlugin extends Plugin {
    static final String ACTION_PENDING = "pl.helio62.notes.CAPTURE_PENDING";
    private static final String ITEMS = "items";

    private static SharedPreferences queue(Context context) {
        return context.getSharedPreferences("quick-capture", Context.MODE_PRIVATE);
    }

    private static JSONArray read(Context context) throws JSONException {
        return new JSONArray(queue(context).getString(ITEMS, "[]"));
    }

    private static void write(Context context, JSONArray items) {
        if (!queue(context).edit().putString(ITEMS, items.toString()).commit()) {
            throw new IllegalStateException("Could not save capture queue");
        }
    }

    static synchronized void enqueue(Context context, String text, String subject) {
        try {
            JSONArray items = read(context);
            JSONObject item = new JSONObject()
                .put("id", UUID.randomUUID().toString())
                .put("text", text)
                .put("subject", subject);
            write(context, items.put(item));
        } catch (JSONException error) {
            throw new IllegalStateException("Could not queue capture", error);
        }
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        if (ACTION_PENDING.equals(intent.getAction())) notifyListeners("capturePending", new JSObject());
    }

    @PluginMethod
    public void pending(PluginCall call) {
        try {
            JSONObject item;
            synchronized (QuickCapturePlugin.class) {
                item = read(getContext()).optJSONObject(0);
            }
            JSObject result = new JSObject();
            if (item != null) result.put("item", JSObject.fromJSONObject(item));
            call.resolve(result);
        } catch (JSONException | RuntimeException error) {
            call.reject("Could not read capture queue", error);
        }
    }

    @PluginMethod
    public void choose(PluginCall call) {
        String id = call.getString("id");
        String notebookId = call.getString("notebookId");
        try {
            synchronized (QuickCapturePlugin.class) {
                JSONArray items = read(getContext());
                JSONObject item = items.optJSONObject(0);
                if (item == null || !item.getString("id").equals(id) || notebookId == null || notebookId.isEmpty()) {
                    call.reject("Capture is no longer pending");
                    return;
                }
                // Record the choice before writing a note so retries keep the same destination.
                write(getContext(), items.put(0, item.put("notebookId", notebookId)));
            }
            call.resolve();
        } catch (JSONException | RuntimeException error) {
            call.reject("Could not save capture destination", error);
        }
    }

    @PluginMethod
    public void finish(PluginCall call) {
        try {
            synchronized (QuickCapturePlugin.class) {
                JSONArray items = read(getContext());
                JSONObject item = items.optJSONObject(0);
                if (item != null && item.getString("id").equals(call.getString("id"))) {
                    items.remove(0);
                    write(getContext(), items);
                }
            }
            String notebook = call.getString("notebookName");
            if (notebook != null) {
                getActivity().runOnUiThread(() -> Toast.makeText(getContext(),
                    NotesLanguagePlugin.message(getContext(), R.string.capture_saved, notebook), Toast.LENGTH_SHORT).show());
            }
            call.resolve();
        } catch (JSONException | RuntimeException error) {
            call.reject("Could not finish capture", error);
        }
    }
}
