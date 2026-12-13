package pl.helio62.notes;

import android.content.Intent;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "NotesShortcuts")
public class NotesShortcutsPlugin extends Plugin {
    private static final String PREFIX = "pl.helio62.notes.shortcut.";

    private static String actionFor(Intent intent) {
        if (intent == null || intent.getAction() == null) return null;
        switch (intent.getAction()) {
            case PREFIX + "NEW": return "new";
            case PREFIX + "TASK": return "task";
            case PREFIX + "SEARCH": return "search";
            case PREFIX + "TODAY": return "today";
            default: return null;
        }
    }

    static void discardShortcut(Intent intent) {
        if (actionFor(intent) != null) intent.setAction(Intent.ACTION_MAIN);
    }

    @Override
    public void load() {
        handleOnNewIntent(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        String action = actionFor(intent);
        if (action == null) return;
        // BridgeActivity also forwards its launch intent after loading plugins.
        intent.setAction(Intent.ACTION_MAIN);
        if ((intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;

        JSObject payload = new JSObject();
        payload.put("action", action);
        notifyListeners("open", payload, true);
    }
}
