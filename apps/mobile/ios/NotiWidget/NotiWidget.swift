import SwiftUI
import WidgetKit

private struct ShortcutsEntry: TimelineEntry {
    let date: Date
}

private struct ShortcutsProvider: TimelineProvider {
    func placeholder(in context: Context) -> ShortcutsEntry {
        ShortcutsEntry(date: .now)
    }

    func getSnapshot(in context: Context, completion: @escaping (ShortcutsEntry) -> Void) {
        completion(placeholder(in: context))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<ShortcutsEntry>) -> Void) {
        completion(Timeline(entries: [placeholder(in: context)], policy: .never))
    }
}

private struct ShortcutsView: View {
    private let createLink = URL(string: "noti://widget/create-link")!
    private let marketplace = URL(string: "noti://widget/marketplace")!
    private let background = Color(red: 0.92, green: 0.96, blue: 0.95)

    var body: some View {
        if #available(iOS 17.0, *) {
            links.containerBackground(for: .widget) { background }
        } else {
            links.padding(16).background(background)
        }
    }

    private var links: some View {
        HStack(spacing: 12) {
            Link(destination: createLink) {
                shortcut("Tạo link", icon: "link")
            }
            Link(destination: marketplace) {
                shortcut("Mở sàn mẫu", icon: "bag")
            }
        }
    }

    private func shortcut(_ title: String, icon: String) -> some View {
        VStack(spacing: 8) {
            Image(systemName: icon)
                .font(.title2)
            Text(title)
                .font(.subheadline.weight(.semibold))
                .minimumScaleFactor(0.8)
        }
        .foregroundStyle(Color(red: 0.08, green: 0.31, blue: 0.26))
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color.white, in: RoundedRectangle(cornerRadius: 14))
    }
}

@main
struct NotiWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "NotiShortcuts", provider: ShortcutsProvider()) { _ in
            ShortcutsView()
        }
        .configurationDisplayName("Lối tắt Noti")
        .description("Tạo link hoặc mở sàn mẫu.")
        .supportedFamilies([.systemMedium])
    }
}
