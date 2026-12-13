package pl.helio62.notes;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.content.res.Resources;
import android.os.LocaleList;
import androidx.annotation.StringRes;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Locale;

@CapacitorPlugin(name = "NotesLanguage")
public class NotesLanguagePlugin extends Plugin {
    private static String preference(Context context) {
        String saved = context.getSharedPreferences("notes-language", Context.MODE_PRIVATE).getString("preference", null);
        if (saved != null) return saved;
        try {
            PackageInfo app = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
            return app.firstInstallTime == app.lastUpdateTime ? "system" : "pl";
        } catch (PackageManager.NameNotFoundException ignored) {
            return "pl";
        }
    }

    @PluginMethod
    public void getPreference(PluginCall call) {
        call.resolve(new JSObject().put("preference", preference(getContext())));
    }

    @PluginMethod
    public void setPreference(PluginCall call) {
        String selected = call.getString("preference", "system");
        if (!"system".equals(selected) && !"pl".equals(selected) && !"en".equals(selected)) {
            call.reject("Invalid language preference");
            return;
        }
        getContext().getSharedPreferences("notes-language", Context.MODE_PRIVATE)
            .edit().putString("preference", selected).apply();
        call.resolve();
    }

    private static Locale systemLocale() {
        LocaleList system = Resources.getSystem().getConfiguration().getLocales();
        for (int i = 0; i < system.size(); i++) {
            String language = system.get(i).getLanguage();
            if ("pl".equals(language) || "en".equals(language)) return system.get(i);
        }
        return Locale.UK;
    }

    static String message(Context context, @StringRes int id, Object... args) {
        String selected = preference(context);
        Locale locale = "system".equals(selected) ? systemLocale()
            : "pl".equals(selected) ? Locale.forLanguageTag("pl-PL") : Locale.UK;
        Configuration configuration = new Configuration(context.getResources().getConfiguration());
        configuration.setLocale(locale);
        return context.createConfigurationContext(configuration).getString(id, args);
    }
}
