import SwiftUI
import WidgetKit

// Виджет Копилки: «Свободно» до конца периода и «в день» — сколько можно тратить ежедневно.
// Числа присылает приложение (KopilkaWidgetPlugin); «в день» считается здесь,
// поэтому оно само пересчитывается каждую полночь, даже если приложение не открывали.

struct Snapshot: Decodable {
    let ok: Bool
    let free: Double?
    let now: Double?
    let start: String?
    let end: String?
    let updatedAt: Double?

    static let group = "group.app.kopilka.budget"

    static func load() -> Snapshot? {
        guard let data = UserDefaults(suiteName: group)?.data(forKey: "widget") else { return nil }
        return try? JSONDecoder().decode(Snapshot.self, from: data)
    }

    static let preview = Snapshot(ok: true, free: 12_400, now: 9_850, start: nil, end: nil, updatedAt: nil)
}

private let calendar: Calendar = {
    var c = Calendar(identifier: .gregorian)
    c.timeZone = .current
    return c
}()

private func parseDay(_ s: String?) -> Date? {
    guard let s else { return nil }
    let p = s.split(separator: "-").compactMap { Int($0) }
    guard p.count == 3 else { return nil }
    return calendar.date(from: DateComponents(year: p[0], month: p[1], day: p[2]))
}

struct Entry: TimelineEntry {
    let date: Date
    let snap: Snapshot?

    /// Дней до конца периода, включая сегодня
    var daysLeft: Int? {
        guard let end = parseDay(snap?.end) else { return nil }
        let today = calendar.startOfDay(for: date)
        let d = calendar.dateComponents([.day], from: today, to: end).day ?? 0
        return d >= 0 ? d + 1 : nil
    }

    var perDay: Double? {
        guard let free = snap?.free, let days = daysLeft, days > 0 else { return nil }
        return max(0, free) / Double(days)
    }

    var periodOver: Bool { snap?.ok == true && snap?.end != nil && daysLeft == nil }
}

struct Provider: TimelineProvider {
    func placeholder(in context: Context) -> Entry { Entry(date: Date(), snap: .preview) }

    func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) {
        completion(Entry(date: Date(), snap: context.isPreview ? (Snapshot.load() ?? .preview) : Snapshot.load()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
        let snap = Snapshot.load()
        let now = Date()
        // запись на сегодня и на каждую следующую полночь — «в день» меняется с датой
        var entries = [Entry(date: now, snap: snap)]
        var day = calendar.startOfDay(for: now)
        for _ in 0..<7 {
            day = calendar.date(byAdding: .day, value: 1, to: day)!
            entries.append(Entry(date: day, snap: snap))
        }
        completion(Timeline(entries: entries, policy: .atEnd))
    }
}

private let money: NumberFormatter = {
    let f = NumberFormatter()
    f.locale = Locale(identifier: "en_US_POSIX") // группировать и 4-значные: «2 926», как в приложении
    f.numberStyle = .decimal
    f.maximumFractionDigits = 0
    f.groupingSeparator = "\u{202F}"
    f.usesGroupingSeparator = true
    return f
}()

private func uah(_ v: Double) -> String {
    let s = money.string(from: NSNumber(value: v.rounded())) ?? "\(Int(v))"
    return s.replacingOccurrences(of: "-", with: "−") + "\u{00A0}₴"
}

// Цвета — как у главного блока приложения (зелёный градиент) и белый текст поверх
private let top = Color(red: 0.12, green: 0.47, blue: 0.36)
private let bottom = Color(red: 0.07, green: 0.33, blue: 0.26)
// лаймовый акцент приложения (--accent) — для «в день»
private let accent = Color(red: 0.784, green: 0.949, blue: 0.420)

struct WidgetView: View {
    @Environment(\.widgetFamily) var family
    let entry: Entry

    var body: some View {
        content
            .foregroundStyle(.white)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .widgetBackground(LinearGradient(colors: [top, bottom], startPoint: .topLeading, endPoint: .bottomTrailing))
    }

    @ViewBuilder var content: some View {
        if let snap = entry.snap, snap.ok, !entry.periodOver, let free = snap.free {
            if family == .systemMedium { medium(free: free, snap: snap) } else { small(free: free) }
        } else {
            empty
        }
    }

    func label(_ s: String) -> some View {
        Text(s).font(.system(size: 12, weight: .medium)).opacity(0.75)
    }

    func small(free: Double) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            label("Свободно")
            Text(uah(free))
                .font(.system(size: 24, weight: .bold, design: .rounded))
                .minimumScaleFactor(0.5).lineLimit(1)
            Spacer(minLength: 6)
            label("в день")
            Text(entry.perDay.map(uah) ?? "—")
                .font(.system(size: 18, weight: .semibold, design: .rounded))
                .foregroundStyle(accent)
                .minimumScaleFactor(0.5).lineLimit(1)
            if let d = entry.daysLeft {
                Text(daysText(d)).font(.system(size: 11)).opacity(0.65)
            }
        }
    }

    func medium(free: Double, snap: Snapshot) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 2) {
                    label("Свободно до конца периода")
                    Text(uah(free))
                        .font(.system(size: 28, weight: .bold, design: .rounded))
                        .minimumScaleFactor(0.5).lineLimit(1)
                }
                Spacer(minLength: 8)
                VStack(alignment: .trailing, spacing: 2) {
                    label("в день")
                    Text(entry.perDay.map(uah) ?? "—")
                        .font(.system(size: 22, weight: .semibold, design: .rounded))
                        .foregroundStyle(accent)
                        .minimumScaleFactor(0.5).lineLimit(1)
                }
            }
            Spacer(minLength: 6)
            HStack {
                if let now = snap.now {
                    Text("Прямо сейчас: \(uah(now))").font(.system(size: 12, weight: .medium)).opacity(0.85)
                }
                Spacer()
                if let d = entry.daysLeft {
                    Text(daysText(d)).font(.system(size: 12)).opacity(0.65)
                }
            }
        }
    }

    var empty: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("Копилка").font(.system(size: 15, weight: .bold))
            Spacer(minLength: 0)
            Text(entry.periodOver ? "Период закончился — откройте приложение" : "Откройте Копилку, чтобы увидеть, сколько свободно")
                .font(.system(size: 12)).opacity(0.8)
        }
    }
}

/// «осталось 5 дней»
func daysText(_ n: Int) -> String {
    let m10 = n % 10, m100 = n % 100
    let w = (m10 == 1 && m100 != 11) ? "день" : (2...4).contains(m10) && !(12...14).contains(m100) ? "дня" : "дней"
    return n == 1 ? "последний день" : "осталось \(n) \(w)"
}

extension View {
    @ViewBuilder func widgetBackground(_ bg: some View) -> some View {
        if #available(iOS 17.0, *) {
            containerBackground(for: .widget) { bg }
        } else {
            padding().background(bg)
        }
    }
}

@main
struct KopilkaWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "KopilkaWidget", provider: Provider()) { entry in
            WidgetView(entry: entry)
        }
        .configurationDisplayName("Свободно и в день")
        .description("Сколько свободно до конца периода и сколько можно тратить в день.")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}
