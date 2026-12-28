import SwiftUI

extension Notice {
    /// The words without the web address in them, which becomes a button.
    var reading: (text: String, link: URL?) {
        let address = /(?i)\s*(?:\bat\s+)?(https?:\/\/[^\s<"]+)/
        let link = content.firstMatch(of: address).flatMap { URL(string: String($0.1)) }
        let text = PostText.reading(content.replacing(address, with: "")).split(whereSeparator: \.isWhitespace).joined(separator: " ")
        // the colon was for the address
        return (text.hasSuffix(":") ? text.dropLast() + "." : text, link)
    }

    /// The photos that this is about, which the app can show itself.
    var photos: String? { content.firstMatch(of: /\/photo-posts\?batch=([\w-]+)/).map { String($0.1) } }
}

struct NoticesScreen: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var notices = Loader<NoticeList>()

    var body: some View {
        NavigationStack {
            ScrollView {
                LazyVStack(alignment: .leading, spacing: Look.gap) {
                    if let problem = notices.problem, notices.value != nil { ProblemBar(problem: problem, updated: notices.updated, retry: load) }
                    if let list = notices.value {
                        if list.notifications.isEmpty { Nothing(title: "Nothing new", text: "You’ll see here when posts go out, or don’t.", symbol: "bell") }
                        ForEach(Array(list.notifications.enumerated()), id: \.offset) { _, notice in
                            row(notice, isNew: list.lastReadNotifications.map { notice.createdAt > $0 } ?? false)
                        }
                    } else if let problem = notices.problem {
                        ProblemScreen(problem: problem, retry: load)
                    } else { Loading() }
                }
                .padding(Look.edge)
            }
            .background(.cloud)
            .refreshable { await load() }
            .task { await load() }
            .navigationTitle("Notifications").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
    }

    private func row(_ notice: Notice, isNew: Bool) -> some View {
        let (text, link) = notice.reading
        return VStack(alignment: .leading, spacing: 6) {
            Text(text).font(.ui(.callout, isNew ? .semibold : .regular))
            HStack {
                Text(isNew ? "New, \(When().near(notice.createdAt))" : When().near(notice.createdAt).capitalisedFirst).font(.ui(.footnote)).foregroundStyle(.muted)
                Spacer()
                if let photos = notice.photos { Button("Look at them") { model.show(photos: photos) }.buttonStyle(.words) } else if let link { Link("See the post", destination: link).buttonStyle(.words) }
            }
        }
        .card(fill: isNew ? .violetSoft : .card)
    }

    private func load() async {
        let api = model.api
        await notices.load { try await api.get("notifications/list") }
        await model.countNotices()
    }
}

/// Asked in our own words first, once, after the first post is scheduled.
struct AskNoticesSheet: View {
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        ScrollView {
            VStack(spacing: 14) {
                Image(systemName: "bell").font(.system(size: 34)).foregroundStyle(.violetText).accessibilityHidden(true)
                Text("Shall we tell you when it’s out?").font(.ui(.title3, .bold)).multilineTextAlignment(.center)
                Text("You’ll hear when a post goes out, and straight away if one doesn’t.").font(.ui(.callout)).foregroundStyle(.muted).multilineTextAlignment(.center)
                Button("Yes, tell me") { dismiss(); Task { await Notifier.shared.ask() } }.buttonStyle(.main).padding(.top, 8)
                Button("Not now") { dismiss() }.buttonStyle(.words)
            }
            .padding(24)
        }
        .scrollBounceBehavior(.basedOnSize)
        .background(.cloud)
        .presentationDetents([.medium])
    }
}
