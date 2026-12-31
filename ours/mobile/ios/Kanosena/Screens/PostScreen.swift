import AVKit
import SwiftUI

/// A way to a post when there is no list entry for it.
struct PostRef: Hashable { let group: String; var postId: String? }

struct PostScreen: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var group: String
    /// The list says why a post failed in plain words; the post itself doesn't.
    @State private var reason: String?
    @State private var post = Loader<PostGroup>()
    @State private var moving = false
    @State private var deleting = false
    @State private var busy = false
    @State private var problem: String?
    @State private var asksNow = false
    /// Saved or moved a moment ago: the server takes a change only to the post as it is now.
    @State private var isOld = false

    /// Which post this is, whatever group its last save gave it.
    @State private var postId: String?

    init(group: String, postId: String? = nil, reason: String? = nil) {
        _postId = State(initialValue: postId)
        _group = State(initialValue: group)
        _reason = State(initialValue: reason)
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if isGone {
                    Nothing(title: "This post isn’t here any more", text: "It was changed or deleted since you opened the list.", symbol: "questionmark.folder") {
                        Button("Go back") { model.changed(); dismiss() }.buttonStyle(.quiet)
                    }
                } else if let shown = post.value {
                    if let problem = post.problem { ProblemBar(problem: problem, updated: post.updated, retry: load) }
                    content(shown)
                } else if let problem = post.problem {
                    ProblemScreen(problem: problem, retry: load)
                } else {
                    Loading(cards: 1)
                }
            }
            .padding(Look.edge)
        }
        .background(.cloud)
        .safeAreaInset(edge: .bottom, spacing: 0) { if let shown = post.value, !isGone, shown.first.state != .sent { bar(shown) } }
        .navigationTitle("Post")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.hidden, for: .tabBar)
        .refreshable { await load() }
        .task(id: Key(group: group, changes: model.changes)) { await load() }
        .onChange(of: model.settled) { old, new in for news in new.dropFirst(old.count) where news.id == post.value?.first.id {
            isOld = true
            post.change { $0.settle(news) }
        } }
    }

    private struct Key: Equatable { let group: String, changes: Int }

    private func load() async {
        let api = model.api, group = group
        let seen = post.value?.moveable
        let id = seen?.id ?? postId
        await post.load {
            do { return try await api.get("posts/group/\(group)") } catch Problem.refused(let words, 404) {
                if let seen, let now = try await api.newGroup(of: seen) { return try await api.get("posts/group/\(now)") }
                guard let id, let now = try await Source(api: api, cache: nil).group(ofPost: id), now != group else { throw Problem.refused(words, status: 404) }
                return try await api.get("posts/group/\(now)")
            }
        }
        if !Task.isCancelled, post.problem == nil { isOld = false }
    }

    private var isGone: Bool { if case .refused(_, 404)? = post.problem { true } else { false } }

    private func kind(_ post: PostGroup) -> String { post.settings["__type"]?.string ?? model.channel(post.channelId)?.kind ?? "" }

    @ViewBuilder private func content(_ post: PostGroup) -> some View {
        let kind = kind(post)
        let channel = model.channel(post.channelId)
        StateBanner(post: post, reason: reason.map { ServerWords.named($0, model.overview?.names ?? [:]) })

        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 10) {
                ChannelBadge(kind: kind, picture: channel?.picture, size: 40)
                VStack(alignment: .leading, spacing: 1) {
                    Text(channel?.name ?? model.kindTitle(kind)).font(.ui(.callout, .semibold))
                    Text(model.kindTitle(kind)).font(.ui(.footnote)).foregroundStyle(.muted)
                }
            }
            .accessibilityElement(children: .combine)
            ForEach(Array(post.posts.enumerated()), id: \.element.id) { index, part in
                if index > 0 {
                    Divider().overlay(.line)
                    Text("Then, as a reply").font(.ui(.footnote, .semibold)).foregroundStyle(.muted)
                }
                PostBody(text: PostText.reading(part.content), media: part.image)
            }
            if model.isPractice(kind) { PracticeLabel() }
        }
        .card()

        if let link = post.first.link.flatMap(URL.init), post.first.state == .sent, !model.isPractice(kind), ["http", "https"].contains(link.scheme) {
            Link(destination: link) { Label("View on \(model.kindName(kind))", systemImage: "arrow.up.right") }.buttonStyle(.quiet(wide: true))
        }

        if !post.siblings.isEmpty { siblings(post) }
        if let problem { Label(problem, systemImage: "exclamationmark.circle").font(.ui(.callout, .medium)).foregroundStyle(.problem) }
        actions(post, kind)
    }

    private func siblings(_ post: PostGroup) -> some View {
        Part(title: "Also written for") {
            VStack(spacing: 0) {
                ForEach(post.siblings) { other in
                    let kind = other.settings["__type"]?.string ?? ""
                    Button {
                        reason = nil
                        postId = other.first.id
                        group = other.group
                        self.post.forget()
                    } label: {
                        HStack(spacing: 10) {
                            ChannelBadge(kind: kind, picture: model.channel(other.channelId)?.picture, size: 28)
                            Text(model.kindTitle(kind)).font(.ui(.callout, .medium))
                            Spacer()
                            Label(other.first.state.word, systemImage: other.first.state.symbol).font(.ui(.footnote, .medium)).foregroundStyle(other.first.state.tint)
                        }
                        .frame(minHeight: 48).contentShape(.rect)
                    }
                    .buttonStyle(.plain)
                    .accessibilityElement(children: .combine)
                    .accessibilityHint("Opens that post")
                }
            }
            .card(padding: 12)
        }
    }

    /// What they most likely came for, always within reach of a thumb: the photo
    /// above it can be taller than the screen.
    @ViewBuilder private func bar(_ post: PostGroup) -> some View {
        let kind = kind(post)
        Group {
            if connectsFirst(post) {
                Link("Connect \(model.kindName(kind)) on the website", destination: Site.channels).buttonStyle(.main)
            } else if post.first.state == .failed {
                Button("Try again") { asksNow = true }.buttonStyle(.main(busy: busy))
                    .modifier(AskNow(isAsked: $asksNow, name: model.kindName(kind), again: Again.words(reason.map { ServerWords.named($0, model.overview?.names ?? [:]) }, model.kindName(kind))) { await send(post) })
            } else if post.first.state == .draft, post.byAssistant {
                NavigationLink("Read and approve", value: ApproveRef(postId: post.first.id)).buttonStyle(.main)
            } else {
                // under each other where they don't fit
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 10) { changes(post) }
                    VStack(spacing: 10) { changes(post) }
                }
            }
        }
        .disabled(busy)
        .padding(.horizontal, Look.edge).padding(.vertical, 12)
        .frame(maxWidth: .infinity)
        .background(.cloud)
        .overlay(alignment: .top) { Divider().overlay(.line) }
    }

    /// The bar has something of its own to press, and these come after the post.
    private func hasMain(_ post: PostGroup) -> Bool { post.first.state == .failed || post.first.state == .draft && post.byAssistant }

    /// Any time they choose would fail again until its channel is connected.
    private func connectsFirst(_ post: PostGroup) -> Bool { post.first.state == .failed && model.channel(post.channelId)?.needsConnecting == true }

    @ViewBuilder private func changes(_ post: PostGroup) -> some View {
        if Draft(editing: post, business: "") != nil {
            Button("Edit", systemImage: "pencil") { model.edit(post) }.buttonStyle(.quiet(wide: true)).disabled(isOld)
        } else {
            Link(destination: Site.website) { Label("Edit on the website", systemImage: "arrow.up.right") }.buttonStyle(.quiet(wide: true))
        }
        if !post.byAssistant, post.first.repeatsEveryDays == nil, !connectsFirst(post) {
            Button(post.first.state == .failed ? "Choose a new time" : "Move", systemImage: "calendar") { moving = true }.buttonStyle(.quiet(wide: true))
        }
    }

    private func actions(_ post: PostGroup, _ kind: String) -> some View {
        VStack(spacing: 10) {
            if hasMain(post) { changes(post) }
            if post.first.state == .scheduled, post.first.repeatsEveryDays == nil {
                Button("Post now", systemImage: "paperplane") { asksNow = true }.buttonStyle(.quiet(wide: true)).disabled(isOld).modifier(AskNow(isAsked: $asksNow, name: model.kindName(kind)) { await send(post) })
            }
            Button("Delete", systemImage: "trash") { deleting = true }.buttonStyle(.words(.problem))
                .alert("Delete this post?", isPresented: $deleting) {
                    Button("Delete", role: .destructive) { Task { await delete(post) } }
                    Button("Keep it", role: .cancel) {}
                } message: { Text(warning(post, model.kindName(kind))) }
        }
        .frame(maxWidth: .infinity)
        .disabled(busy)
        .sheet(isPresented: $moving) { MoveSheet(post: post.moveable) }
    }

    private struct AskNow: ViewModifier {
        @Binding var isAsked: Bool
        let name: String
        /// For one that didn't go out: what to look at first.
        var again: String?
        let send: () async -> Void
        func body(content: Content) -> some View {
            content.alert(again == nil ? "Post now?" : "Post it again now?", isPresented: $isAsked) {
                Button("Post now") { Task { await send() } }
                Button("Cancel", role: .cancel) {}
            } message: { if let again { Text(again) } else { Text("It goes out straight away on \(name).") } }
        }
    }

    private func warning(_ post: PostGroup, _ name: String) -> String {
        if let days = post.first.repeatsEveryDays {
            return post.first.state == .sent
                ? String(localized: "It repeats every \(days) days. This stops every later one. What has gone out stays on \(name).")
                : String(localized: "It repeats every \(days) days. This stops all of them on \(name).")
        }
        if post.first.state == .sent { return String(localized: "This only removes it from Kanosena. It stays on \(name).") }
        return String(localized: "It won’t go out on \(name).")
    }

    private func send(_ post: PostGroup) async {
        busy = true
        problem = await model.send(post, as: .now).first
        busy = false
    }

    private func delete(_ post: PostGroup) async {
        busy = true
        problem = nil
        do {
            try await model.api.delete(post.moveable)
            model.say(String(localized: "Deleted"))
            dismiss()
            model.deleted(post)
        } catch {
            let found = Problem(error)
            problem = found == .offline ? String(localized: "We couldn’t confirm it was deleted. Check your connection, then try again.") : found.words
            // the newer one, to read before it is deleted
            if found == .changed { model.changed() }
        }
        busy = false
    }
}

extension PostState {
    var word: String {
        switch self {
        case .scheduled: String(localized: "Scheduled")
        case .sent: String(localized: "Sent")
        case .failed: String(localized: "Didn’t go out")
        case .draft: String(localized: "Draft")
        case .unknown: ""
        }
    }
}

/// Where the post is now, in one sentence.
struct StateBanner: View {
    let post: PostGroup
    let reason: String?
    var body: some View {
        // one that repeats has a next time, whatever became of the last
        let next = post.nextDate()
        let state = next == nil ? post.first.state : .scheduled, time = When().near(next ?? post.first.publishDate)
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            Image(systemName: state.symbol).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 4) {
                Text(title(state, time)).font(.ui(.callout, .semibold))
                if state == .failed {
                    Text(reason ?? String(localized: "No reason was given.")).font(.ui(.callout))
                }
                if let days = post.first.repeatsEveryDays { Text("Repeats every \(days) days").font(.ui(.footnote)) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(14)
        .foregroundStyle(state == .failed ? .problem : state == .sent ? .success : .ink)
        .background(state == .failed ? .problemSoft : state == .sent ? .successSoft : Color.violetSoft, in: .rect(cornerRadius: Look.small))
        .accessibilityElement(children: .combine)
    }

    private func title(_ state: PostState, _ time: String) -> String {
        switch state {
        case .scheduled: String(localized: "Goes out \(time)")
        case .sent: String(localized: "Went out \(time)")
        case .failed: String(localized: "Your post didn’t go out \(time)")
        case .draft: post.byAssistant ? String(localized: "Waiting for your yes, for \(time)") : String(localized: "A draft for \(time). It won’t go out until you schedule it.")
        case .unknown: time
        }
    }
}

/// The words and pictures, as they read.
struct PostBody: View {
    let text: String
    let media: [PostMedia]

    var body: some View {
        if !text.isEmpty { Text(text).font(.ui()).textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading) }
        if media.count == 1 { MediaView(item: media[0], place: nil).id(media[0].path) }
        else if !media.isEmpty {
            ScrollView(.horizontal) {
                HStack(spacing: 8) {
                    ForEach(Array(media.enumerated()), id: \.offset) { index, item in
                        MediaView(item: item, place: (index + 1, media.count)).id(item.path).containerRelativeFrame(.horizontal) { width, _ in width * 0.78 }
                    }
                }
                .scrollTargetLayout()
            }
            .scrollTargetBehavior(.viewAligned)
            .scrollIndicators(.hidden)
        }
    }
}

struct MediaView: View {
    let item: PostMedia
    let place: (Int, Int)?
    static let pixels: CGFloat = 1200
    @State private var player: AVPlayer?

    var body: some View {
        Group {
            if item.isVideo {
                VideoPlayer(player: player)
                    .aspectRatio(4 / 5, contentMode: .fit)
                    .onAppear { if player == nil, let url = Site.address(of: item.path) { player = AVPlayer(url: url) } }
                    .onDisappear { player?.pause() }
                    .accessibilityLabel(name("Video"))
            } else {
                Color.cloud.aspectRatio(1, contentMode: .fit).overlay {
                    RemoteImage(url: Site.address(of: item.path), size: Self.pixels) { failed in
                        if failed { Label("This picture couldn’t be loaded", systemImage: "photo").font(.ui(.footnote)).foregroundStyle(.muted) }
                    }
                }
                .clipped()
                .accessibilityElement(children: .ignore)
                .accessibilityAddTraits(.isImage)
                .accessibilityLabel(name("Picture"))
            }
        }
        .clipShape(.rect(cornerRadius: Look.small))
    }

    private func name(_ what: String.LocalizationValue) -> String {
        let what = item.alt.isEmpty ? String(localized: what) : item.alt
        guard let place else { return what }
        return String(localized: "\(what), \(place.0) of \(place.1)")
    }
}
