import SwiftUI

extension Notice {
    /// Where it leads: photos the app can show itself, a post that went out,
    /// or the website, to connect a channel there. Never the page about plans.
    enum Lead: Equatable { case photos(String), post(URL), website }

    /// The words without the web address in them, which becomes a button.
    /// `names` are what the channels are called: the server has `linkedin-page`.
    func text(_ names: [String: String]) -> String {
        // the owner's own words come last, and stay as they are
        let (said, post) = ServerWords.parts(content)
        // words that only led to the address go with it
        let only = said.replacing(/(?i)(^|[.!?:]\s+)(?:see(?: them:)?|[^.!?:]*\bhere:)\s*https?:\/\/[^\s<"]+/) { $0.1 }
        let bare = only.replacing(/(?i)\s*(?:\bat\s+)?https?:\/\/[^\s<"]+/, with: "").replacing(/\s+at (?:undefined|null)$/, with: "")
        let text = ServerWords.shown(PostText.reading(bare).split(whereSeparator: \.isWhitespace).joined(separator: " "))
        // the colon was for the address
        let ours = ServerWords.named(text.hasSuffix(":") ? text.dropLast() + "." : text, names)
        return post.isEmpty ? ours : "\(ours) \(PostText.reading(post))".trimmingCharacters(in: .whitespacesAndNewlines)
    }

    func isPractice(_ practice: [String]) -> Bool {
        content.firstMatch(of: /^Your post has been published on (\S+)/).map { practice.contains($0.1.lowercased()) } ?? false
    }

    func lead(_ practice: [String]) -> Lead? {
        if let photos = content.firstMatch(of: /\/photo-posts\?batch=([A-Za-z0-9-]+)/) { return .photos(String(photos.1)) }
        if content.contains(/needs connecting again\..*\/launches\s*$/) { return .website }
        guard !isPractice(practice), let link = content.firstMatch(of: /^Your post has been published on .* at (https?:\/\/[^\s<"]+)/) else { return nil }
        return URL(string: String(link.1)).map(Lead.post)
    }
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
        let practice = model.overview?.practice ?? []
        return VStack(alignment: .leading, spacing: 6) {
            Text(notice.text(model.overview?.names ?? [:])).font(.ui(.callout, isNew ? .semibold : .regular))
            if notice.isPractice(practice) { PracticeLabel() }
            HStack {
                Text(isNew ? "New, \(When().near(notice.createdAt))" : When().near(notice.createdAt).capitalisedFirst).font(.ui(.footnote)).foregroundStyle(.muted)
                Spacer()
                switch notice.lead(practice) {
                case .photos(let id): Button("Look at them") { model.show(photos: id) }.buttonStyle(.words)
                case .post(let link): Link("See the post", destination: link).buttonStyle(.words)
                case .website: Link("Connect on the website", destination: Site.website).buttonStyle(.words)
                case nil: EmptyView()
                }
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
