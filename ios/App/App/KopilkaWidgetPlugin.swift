import Capacitor
import WidgetKit

/// Мост «приложение → виджет»: веб-часть присылает числа, плагин кладёт их в общую
/// с виджетом группу (App Group) и просит iOS перерисовать виджет.
@objc(KopilkaWidgetPlugin)
public class KopilkaWidgetPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "KopilkaWidgetPlugin"
    public let jsName = "KopilkaWidget"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "update", returnType: CAPPluginReturnPromise)
    ]

    static let group = "group.app.kopilka.budget"
    static let key = "widget"

    @objc func update(_ call: CAPPluginCall) {
        guard let defaults = UserDefaults(suiteName: Self.group) else {
            call.reject("App Group недоступна")
            return
        }
        let data = try? JSONSerialization.data(withJSONObject: call.options ?? [:])
        defaults.set(data, forKey: Self.key)
        WidgetCenter.shared.reloadAllTimelines()
        call.resolve()
    }
}
