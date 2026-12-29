import AVFoundation
import SwiftUI

/// A way to the waiting posts, starting with one of them.
struct ApproveRef: Hashable { let postId: String }

/// What is on screen, and whether it may be said yes to yet.
struct Reading: Equatable {
    enum Pictures: Equatable { case loading, shown, missing }

    private(set) var post = "", version = ""
    /// It changed while it was on screen, and the owner hasn't said they saw.
    private(set) var isChanged = false
    var pictures = Pictures.loading
    /// It has been there long enough that a tap was meant for it, and not for
    /// what was there before.
    var hasSettled = false

    var canApprove: Bool { !isChanged && hasSettled && pictures == .shown }

    mutating func shows(_ new: String, version newest: String) {
        guard new != post || newest != version else { return }
        self = Reading(post: new, version: newest, isChanged: new == post)
    }
    mutating func sawTheChange() {
        isChanged = false
        hasSettled = false
    }
}

/// The waiting posts, one at a time, with every word and picture on screen
/// before there is anything to say yes to.
struct ApproveScreen: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var list = Loader<Waiting>()
    @State private var post = Loader<PostGroup>()
    @State private var current: String
    @State private var place = 0
    @State private var busy = false
    @State private var refusing: PostGroup?
    @State private var reading = Reading()
    @State private var turn = 0
    @State private var problems: [String] = []

    init(_ ref: ApproveRef) { _current = State(initialValue: ref.postId) }

    private var waiting: [Waiting.Post] { list.value?.waiting ?? [] }
    private var shown: Waiting.Post? { waiting.first { $0.id == current } }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if let problem = list.problem, !waiting.isEmpty { ProblemBar(problem: problem, updated: list.updated, retry: load) }
                // the server sends only the first ones, so more may be on their way
                if list.value?.total == 0 {
                    Nothing(title: "All done", text: "Nothing is waiting for your yes.", symbol: "checkmark.circle") {
                        Button("Go back") { dismiss() }.buttonStyle(.quiet)
                    }
                } else if let value = post.value, let shown {
                    whole(value, shown)
                } else if let problem = list.problem ?? post.problem {
                    ProblemScreen(problem: problem, retry: load)
                } else { Loading(cards: 1) }
            }
            .padding(Look.edge)
        }
        .id(current)
        .background(.cloud)
        .safeAreaInset(edge: .bottom) { if let value = post.value, shown != nil { answer(value) } }
        .navigationTitle(waiting.count > 1 ? "\(place + 1) of \(list.value?.total ?? 0) waiting" : "Waiting for your yes")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.hidden, for: .tabBar)
        .toolbar {
            if waiting.count > 1 {
                ToolbarItemGroup(placement: .primaryAction) {
                    Button("The one before", systemImage: "chevron.up") { go(to: place - 1) }.disabled(place == 0)
                    Button("The next one", systemImage: "chevron.down") { go(to: place + 1) }.disabled(place >= waiting.count - 1)
                }
            }
        }
        .task(id: model.changes) { await load() }
        .task(id: showing) { await look() }
        .onChange(of: model.settled) { old, new in
            for news in new.dropFirst(old.count) { list.change { $0.settle(news) } }
            if follow() { Task { await loadPost() } }
        }
        .alert("Delete this draft?", isPresented: Binding { refusing != nil } set: { if !$0 { refusing = nil } }, presenting: refusing) { post in
            Button("Delete", role: .destructive) { Task { await refuse(post) } }
            Button("Keep it", role: .cancel) {}
        } message: { _ in Text("It won’t go out, and it’s removed from your drafts.") }
    }

    private func go(to new: Int) {
        guard waiting.indices.contains(new) else { return }
        place = new
        current = waiting[new].id
        problems = []
        post.forget()
        Task { await loadPost() }
    }

    private func load() async {
        let api = model.api
        await list.load { try await api.get("ours/connector") }
        follow()
        await loadPost()
    }

    /// When one is done, the next one takes its place.
    @discardableResult private func follow() -> Bool {
        guard !waiting.isEmpty else { return false }
        if let same = waiting.firstIndex(where: { $0.id == current }) {
            place = same
            return false
        }
        place = min(place, waiting.count - 1)
        current = waiting[place].id
        post.forget()
        return true
    }

    private func loadPost() async {
        guard let group = shown?.group else { return }
        let api = model.api
        await post.load { try await api.get("posts/group/\(group)") }
        if let new = post.value { reading.shows(new.first.id, version: new.version) }
    }

    private struct Showing: Equatable { let post: String, version: String, isChanged: Bool, turn: Int }
    private var showing: Showing { Showing(post: reading.post, version: reading.version, isChanged: reading.isChanged, turn: turn) }

    /// Gets every picture on screen, and gives the owner a moment.
    private func look() async {
        guard let post = post.value else { return }
        let was = showing
        reading.pictures = .loading
        async let moment: Void? = try? Task.sleep(for: .seconds(1))
        var all = true
        for item in post.posts.flatMap(\.image) where all { all = await Pictures.shared.canShow(item) }
        _ = await moment
        guard !Task.isCancelled, was == showing else { return }
        reading.pictures = all ? .shown : .missing
        reading.hasSettled = true
    }

    @ViewBuilder private func whole(_ post: PostGroup, _ entry: Waiting.Post) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 10) {
                ChannelBadge(kind: entry.channel.identifier, picture: entry.channel.picture, size: 40)
                VStack(alignment: .leading, spacing: 1) {
                    Text(entry.channel.name).font(.ui(.callout, .semibold))
                    Text(model.kindTitle(entry.channel.identifier)).font(.ui(.footnote)).foregroundStyle(.muted)
                }
            }
            .accessibilityElement(children: .combine)
            ForEach(Array(post.posts.enumerated()), id: \.element.id) { index, part in
                if index > 0 {
                    Divider().overlay(.line)
                    Text("Then, as a reply").font(.ui(.footnote, .semibold)).foregroundStyle(.muted)
                }
                PostBody(text: PostText.reading(part.content), media: part.image).id(turn)
            }
            if model.isPractice(entry.channel.identifier) { PracticeLabel() }
        }
        .card()
        Text("Written by your AI assistant. Check that everything in it is true.").font(.ui(.footnote)).foregroundStyle(.muted)
    }

    private func answer(_ post: PostGroup) -> some View {
        let isPast = post.first.publishDate <= .now
        return VStack(spacing: 8) {
            ForEach(problems, id: \.self) { problem in
                Label(problem, systemImage: "exclamationmark.circle").font(.ui(.subheadline, .medium)).foregroundStyle(.problem).frame(maxWidth: .infinity, alignment: .leading)
            }
            if reading.isChanged {
                VStack(spacing: 8) {
                    Text("This post was just changed. Read it again before you approve it.").font(.ui(.subheadline, .medium)).multilineTextAlignment(.center)
                    Button("I’ve read the new one") { reading.sawTheChange() }.buttonStyle(.quiet(wide: true))
                }
            } else if reading.pictures == .missing {
                VStack(spacing: 8) {
                    Text("Not every picture could be loaded, so you can’t approve it yet.").font(.ui(.subheadline, .medium)).multilineTextAlignment(.center)
                    Button("Load them again") { turn += 1 }.buttonStyle(.quiet(wide: true))
                }
            }
            Text(isPast ? "Its time has passed. Choose a new one." : "If you approve, it goes out \(When().near(post.first.publishDate)).")
                .font(.ui(.subheadline)).multilineTextAlignment(.center)
            HStack(spacing: 10) {
                if Draft(editing: post, business: "") != nil {
                    Button(isPast ? "Choose a time" : "Edit") { model.edit(post) }.buttonStyle(.quiet(wide: true))
                } else {
                    Link("Edit on the website", destination: Site.website).buttonStyle(.quiet(wide: true))
                }
                if !isPast { Button("Approve") { Task { await approve(post) } }.buttonStyle(.main(busy: busy)).disabled(!reading.canApprove) }
            }
            Button("Not this one") { refusing = post }.buttonStyle(.words(.muted))
        }
        .disabled(busy)
        // always over the post, so it stays small enough to read what it's about
        .dynamicTypeSize(...DynamicTypeSize.accessibility1)
        .padding(.horizontal, Look.edge).padding(.top, 12)
        .background(Color.cloud, ignoresSafeAreaEdges: .bottom)
        .overlay(alignment: .top) { Divider().overlay(.line) }
    }

    private func approve(_ post: PostGroup) async {
        guard reading.canApprove, reading.post == post.first.id, reading.version == post.version else { return }
        busy = true
        problems = await model.send(post, as: .schedule)
        busy = false
        if let first = problems.first { AccessibilityNotification.Announcement(first).post() }
    }

    private func refuse(_ post: PostGroup) async {
        busy = true
        problems = []
        do {
            try await model.api.delete(post.moveable)
            model.say(String(localized: "Deleted"))
            model.deleted(post)
        } catch {
            problems = [Problem(error).words]
            if Problem(error) == .changed { model.changed() }
        }
        busy = false
    }
}

extension Pictures {
    /// Whether the owner can see it: loaded, or a video that will play.
    func canShow(_ item: PostMedia) async -> Bool {
        guard let url = Site.address(of: item.path) else { return false }
        if item.isVideo { return (try? await AVURLAsset(url: url).load(.isPlayable)) == true }
        return (try? await load(url, size: MediaView.pixels)) != nil
    }
}
