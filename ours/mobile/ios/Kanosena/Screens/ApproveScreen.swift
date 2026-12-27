import SwiftUI

/// A way to the waiting posts, starting with one of them.
struct ApproveRef: Hashable { let postId: String }

/// The waiting posts, one at a time, with every word and picture on screen
/// before there is anything to say yes to.
struct ApproveScreen: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var list = Loader<[Waiting.Post]>()
    @State private var post = Loader<PostGroup>()
    @State private var current: String
    @State private var place = 0
    @State private var busy = false
    @State private var refusing = false
    @State private var problems: [String] = []

    init(_ ref: ApproveRef) { _current = State(initialValue: ref.postId) }

    private var waiting: [Waiting.Post] { list.value ?? [] }
    private var shown: Waiting.Post? { waiting.first { $0.id == current } }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if let problem = list.problem, list.value != nil { ProblemBar(problem: problem, updated: list.updated, retry: load) }
                if list.value != nil, waiting.isEmpty {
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
        .navigationTitle(waiting.count > 1 ? "\(place + 1) of \(waiting.count) waiting" : "Waiting for your yes")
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
        .confirmationDialog("Delete this draft?", isPresented: $refusing, titleVisibility: .visible) {
            Button("Delete", role: .destructive) { Task { await refuse() } }
        } message: { Text("It won’t go out, and it’s removed from your drafts.") }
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
        await list.load { (try await api.get("ours/connector") as Waiting).waiting ?? [] }
        guard !waiting.isEmpty else { return }
        // when one is done, the next one takes its place
        if let same = waiting.firstIndex(where: { $0.id == current }) { place = same } else {
            place = min(place, waiting.count - 1)
            current = waiting[place].id
            post.forget()
        }
        await loadPost()
    }

    private func loadPost() async {
        guard let group = shown?.group else { return }
        let api = model.api
        await post.load { try await api.get("posts/group/\(group)") }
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
                PostBody(text: PostText.reading(part.content), media: part.image)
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
            Text(isPast ? "Its time has passed. Choose a new one." : "If you approve, it goes out \(When().near(post.first.publishDate)).")
                .font(.ui(.subheadline)).multilineTextAlignment(.center)
            HStack(spacing: 10) {
                if Draft(editing: post, business: "") != nil {
                    Button(isPast ? "Choose a time" : "Edit") { model.edit(post) }.buttonStyle(.quiet(wide: true))
                } else {
                    Link("Edit on the website", destination: AppModel.website).buttonStyle(.quiet(wide: true))
                }
                if !isPast { Button("Approve") { Task { await approve(post) } }.buttonStyle(.main(busy: busy)) }
            }
            Button("Not this one") { refusing = true }.buttonStyle(.words(.muted))
        }
        .disabled(busy)
        // always over the post, so it stays small enough to read what it's about
        .dynamicTypeSize(...DynamicTypeSize.accessibility1)
        .padding(.horizontal, Look.edge).padding(.top, 12)
        .background(Color.cloud, ignoresSafeAreaEdges: .bottom)
        .overlay(alignment: .top) { Divider().overlay(.line) }
    }

    private func approve(_ post: PostGroup) async {
        busy = true
        problems = await model.send(post, as: .schedule)
        busy = false
        if let first = problems.first { AccessibilityNotification.Announcement(first).post() }
    }

    private func refuse() async {
        guard let group = shown?.group else { return }
        busy = true
        problems = []
        do {
            try await model.api.delete(group: group)
            model.say(String(localized: "Deleted"))
            model.changed()
        } catch { problems = [Problem(error).words] }
        busy = false
    }
}
