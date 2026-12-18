package pl.helio62.notes;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(EditorKeyboardPlugin.class);
        registerPlugin(WebLinksPlugin.class);
        registerPlugin(AndroidUpdatesPlugin.class);
        registerPlugin(NotesAppearancePlugin.class);
        registerPlugin(NotesLanguagePlugin.class);
        registerPlugin(QuickCapturePlugin.class);
        registerPlugin(NotesShortcutsPlugin.class);
        if (savedInstanceState != null) NotesShortcutsPlugin.discardShortcut(getIntent());
        registerPlugin(NotebookFilesPlugin.class);
        registerPlugin(MarkdownFolderPlugin.class);
        super.onCreate(savedInstanceState);
        getBridge().getWebView().setBackgroundColor(getColor(R.color.app_window_background));
    }
}
