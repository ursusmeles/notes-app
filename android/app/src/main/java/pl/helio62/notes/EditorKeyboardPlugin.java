package pl.helio62.notes;

import android.view.View;
import android.view.HapticFeedbackConstants;
import androidx.core.view.WindowInsetsAnimationCompat;
import java.util.List;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "EditorKeyboard")
public class EditorKeyboardPlugin extends Plugin {
    private View insetObserver;
    private String previous;
    private WindowInsetsAnimationCompat animation;

    @Override
    public void load() {
        getActivity().runOnUiThread(() -> {
            FrameLayout content = getActivity().findViewById(android.R.id.content);
            // Observe inset dispatch without replacing Capacitor's window listeners.
            insetObserver = new View(getActivity());
            insetObserver.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
            ViewCompat.setOnApplyWindowInsetsListener(insetObserver, (view, insets) -> {
                WindowInsetsCompat rootInsets = ViewCompat.getRootWindowInsets(view);
                WindowInsetsCompat state = rootInsets == null ? insets : rootInsets;
                if (animation == null) publish(state);
                return insets;
            });
            ViewCompat.setWindowInsetsAnimationCallback(insetObserver, new WindowInsetsAnimationCompat.Callback(
                    WindowInsetsAnimationCompat.Callback.DISPATCH_MODE_CONTINUE_ON_SUBTREE) {
                @Override public void onPrepare(WindowInsetsAnimationCompat next) {
                    if ((next.getTypeMask() & WindowInsetsCompat.Type.ime()) != 0) animation = next;
                }

                @Override public WindowInsetsCompat onProgress(WindowInsetsCompat insets,
                        List<WindowInsetsAnimationCompat> running) {
                    if (animation != null) publish(insets);
                    return insets;
                }

                @Override public void onEnd(WindowInsetsAnimationCompat finished) {
                    if (animation != finished) return;
                    animation = null;
                    if (insetObserver != null) publish(ViewCompat.getRootWindowInsets(insetObserver));
                }
            });
            getBridge().getWebView().addOnLayoutChangeListener(layoutListener);
            content.addView(insetObserver, new FrameLayout.LayoutParams(0, 0));
            ViewCompat.requestApplyInsets(insetObserver);
        });
    }

    @PluginMethod
    public void getVisibility(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            WindowInsetsCompat insets = ViewCompat.getRootWindowInsets(getActivity().getWindow().getDecorView());
            call.resolve(response(insets));
        });
    }

    private final View.OnLayoutChangeListener layoutListener = (view, l, t, r, b, ol, ot, or, ob) -> {
        if (animation == null) publish(ViewCompat.getRootWindowInsets(view));
    };

    private void publish(WindowInsetsCompat state) {
        if (state == null) return;
        JSObject data = response(state);
        String signature = data.toString();
        if (signature.equals(previous)) return;
        previous = signature;
        notifyListeners("visibilityChange", data);
    }

    @PluginMethod
    public void pickup(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            getBridge().getWebView().performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);
            call.resolve();
        });
    }

    private JSObject response(WindowInsetsCompat insets) {
        JSObject result = new JSObject();
        int ime = insets == null ? 0 : insets.getInsets(WindowInsetsCompat.Type.ime()).bottom;
        int bars = insets == null ? 0 : insets.getInsets(WindowInsetsCompat.Type.navigationBars()).bottom;
        boolean shown = insets != null && insets.isVisible(WindowInsetsCompat.Type.ime());
        boolean docked = ime > bars && (shown || animation != null);
        View web = getBridge().getWebView();
        int[] location = new int[2];
        web.getLocationInWindow(location);
        // adjustResize can have applied the final layout before the IME has finished travelling.
        int bottom = web.getRootView().getHeight() - location[1] - web.getHeight();
        result.put("offset", docked ? (ime - bottom) / web.getResources().getDisplayMetrics().density : 0);
        result.put("visible", docked);
        result.put("keyboardVisible", shown || animation != null);
        return result;
    }

    @Override
    protected void handleOnDestroy() {
        getBridge().getWebView().removeOnLayoutChangeListener(layoutListener);
        if (insetObserver != null) {
            ViewCompat.setWindowInsetsAnimationCallback(insetObserver, null);
            if (insetObserver.getParent() instanceof ViewGroup parent) parent.removeView(insetObserver);
            insetObserver = null;
        }
        super.handleOnDestroy();
    }
}
