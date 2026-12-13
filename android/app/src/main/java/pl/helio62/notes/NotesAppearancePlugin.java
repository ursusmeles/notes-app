package pl.helio62.notes;

import android.os.Build;
import android.view.Window;
import androidx.core.content.ContextCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "NotesAppearance")
public class NotesAppearancePlugin extends Plugin {
    @PluginMethod
    @SuppressWarnings("deprecation") // Older Android versions use opaque system bars.
    public void setBackground(PluginCall call) {
        boolean light = Boolean.TRUE.equals(call.getBoolean("light"));
        getBridge().executeOnMainThread(() -> {
            int background = ContextCompat.getColor(getContext(), light ? R.color.notes_paper : R.color.note_background);
            getActivity().getTheme().applyStyle(light ? R.style.NotesWindowLight : R.style.NotesWindowDark, true);
            Window window = getActivity().getWindow();
            window.getDecorView().setBackgroundColor(background);
            if (Build.VERSION.SDK_INT < 35) {
                window.setStatusBarColor(background);
                window.setNavigationBarColor(background);
            }
            getBridge().getWebView().setBackgroundColor(background);
            call.resolve();
        });
    }
}
