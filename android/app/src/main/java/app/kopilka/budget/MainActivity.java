package app.kopilka.budget;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // свой плагин регистрируется до создания моста
        registerPlugin(KopilkaWidgetPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
