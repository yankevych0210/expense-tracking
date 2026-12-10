import Capacitor

/// Главный экран приложения: веб-часть Копилки + свой плагин для виджета.
class MainViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(KopilkaWidgetPlugin())
    }
}
