package app.kopilka.budget;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Мост «приложение → виджет»: сохраняет числа и перерисовывает виджеты на главном экране. */
@CapacitorPlugin(name = "KopilkaWidget")
public class KopilkaWidgetPlugin extends Plugin {
    @PluginMethod
    public void update(PluginCall call) {
        getContext()
            .getSharedPreferences(KopilkaWidget.PREFS, android.content.Context.MODE_PRIVATE)
            .edit()
            .putString(KopilkaWidget.KEY, call.getData().toString())
            .apply();
        KopilkaWidget.refreshAll(getContext());
        call.resolve();
    }
}
