import SwiftUI

extension QueueList {
    var title: LocalizedStringKey {
        switch self {
        case .scheduled: "Scheduled"
        case .attention: "Needs attention"
        case .drafts: "Drafts"
        case .sent: "Sent"
        }
    }
    var empty: (LocalizedStringKey, LocalizedStringKey, String) {
        switch self {
        case .scheduled: ("Nothing is scheduled", "Posts you schedule wait here until they go out.", "clock")
        case .attention: ("All good", "If a post doesn’t go out, you’ll see it here with the reason.", "checkmark.circle")
        case .drafts: ("No drafts", "Posts you haven’t finished are kept here.", "pencil.line")
        case .sent: ("Nothing has gone out yet", "Posts show up here once they’re out.", "paperplane")
        }
    }
    /// The posts a move or a save can bring here.
    var holds: PostState? {
        switch self {
        case .scheduled: .scheduled
        case .drafts: .draft
        case .attention, .sent: nil
        }
    }
    /// What the server calls the list. The failed ones are picked out of all.
    var state: String? {
        switch self {
        case .scheduled: "scheduled"
        case .attention: nil
        case .drafts: "draft"
        case .sent: "published"
        }
    }
}

struct QueuePosts: Sendable {
    var posts: [PostSummary]
    var next: Int?

    static func load(_ list: QueueList, _ source: Source, page: Int = 0) async throws -> QueuePosts {
        guard let state = list.state else { return QueuePosts(posts: try await source.failed()) }
        let answer = try await source.list(state, page: page)
        return QueuePosts(posts: answer.posts, next: answer.hasMore ? page + 1 : nil)
    }

    /// A post can slip onto the next page while the first is being read.
    mutating func add(_ more: QueuePosts) {
        let known = Set(posts.map(\.id))
        posts += more.posts.filter { !known.contains($0.id) }
        next = more.next
    }

    /// What comes after the last post isn't known until the next page is there.
    mutating func settle(_ news: Settled, in list: QueueList) {
        let last = next == nil ? .distantFuture : posts.last { $0.postId != news.id }?.date ?? .distantPast
        posts.settle(news) { $0.state == list.holds && $0.date <= last }
    }

    func days(_ when: When) -> [(day: Date, posts: [PostSummary])] {
        var days: [(day: Date, posts: [PostSummary])] = []
        for post in posts {
            let day = when.startOfDay(post.date)
            if days.last?.day == day { days[days.count - 1].posts.append(post) } else { days.append((day, [post])) }
        }
        return days
    }
}

struct QueueScreen: View {
    @Environment(AppModel.self) private var model
    @State private var lists = Dictionary(uniqueKeysWithValues: QueueList.allCases.map { ($0, Loader<QueuePosts>()) })
    @State private var loadingMore = false
    @State private var moreProblem: Problem?

    private var list: QueueList { model.queueList }
    private var loader: Loader<QueuePosts> { lists[list]! }

    var body: some View {
        @Bindable var model = model
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 16) {
                QueuePicker(choice: $model.queueList)
                AbroadLine()
                if let problem = loader.problem, loader.value != nil { ProblemBar(problem: problem, updated: loader.updated, retry: load) }
                if let value = loader.value {
                    if value.posts.isEmpty {
                        Nothing(title: list.empty.0, text: list.empty.1, symbol: list.empty.2) {
                            if list == .scheduled || list == .drafts { Button("Write a post") { model.write() }.buttonStyle(.quiet) }
                        }
                    }
                    ForEach(value.days(When()), id: \.day) { day, posts in
                        Text(When().heading(day)).font(.ui(.headline, .semibold)).padding(.top, 8).accessibilityAddTraits(.isHeader)
                        ForEach(posts) { PostLink(post: $0, timeOnly: true) }
                    }
                    if value.next != nil { more }
                } else if let problem = loader.problem {
                    ProblemScreen(problem: problem, retry: load)
                } else {
                    Loading()
                }
            }
            .padding(Look.edge)
        }
        .background(.cloud)
        .navigationTitle("Queue")
        .refreshable { await load() }
        .task(id: Key(list: list, changes: model.changes)) { await load() }
        .onChange(of: model.settled) { old, new in
            for (list, loader) in lists { for news in new.dropFirst(old.count) { loader.change { $0.settle(news, in: list) } } }
        }
    }

    private struct Key: Equatable { let list: QueueList, changes: Int }

    private func load() async {
        let list = list, loader = loader, source = Source(api: model.api, cache: model.cache)
        moreProblem = nil
        if loader.value == nil, let kept = try? await QueuePosts.load(list, source.offline), let date = model.cache?.load(list.state.map { "list/\($0)/0" } ?? "failed")?.date {
            loader.show(QueuePosts(posts: kept.posts), from: date)
        }
        await loader.load { try await QueuePosts.load(list, source) }
    }

    @ViewBuilder private var more: some View {
        if let moreProblem {
            ProblemBar(problem: moreProblem) { await loadMore() }
        } else {
            ProgressView().frame(maxWidth: .infinity, minHeight: 44).task { await loadMore() }.accessibilityLabel("Loading more")
        }
    }

    private func loadMore() async {
        let list = list, loader = loader
        guard !loadingMore, let page = loader.value?.next else { return }
        loadingMore = true
        moreProblem = nil
        do {
            let added = try await QueuePosts.load(list, Source(api: model.api, cache: nil), page: page)
            if loader.value?.next == page { loader.change { $0.add(added) } }
        } catch { if !Task.isCancelled { moreProblem = Problem(error) } }
        loadingMore = false
    }
}

/// Four choices in a row that can be scrolled, so none is ever cut short.
struct QueuePicker: View {
    @Binding var choice: QueueList

    var body: some View {
        ScrollViewReader { row in
            ScrollView(.horizontal) {
                HStack(spacing: 8) {
                    ForEach(QueueList.allCases, id: \.self) { list in
                        Button(list.title) { choice = list }
                            .font(.ui(.subheadline, .semibold))
                            .padding(.horizontal, 14).frame(minHeight: 44)
                            .foregroundStyle(choice == list ? .white : .ink)
                            .background(choice == list ? Color.violet : .card, in: .capsule)
                            .overlay { Capsule().strokeBorder(choice == list ? Color.violet : .line) }
                            .contentShape(.capsule)
                            .buttonStyle(.plain)
                            .accessibilityAddTraits(choice == list ? .isSelected : [])
                            .id(list)
                    }
                }
                .padding(.horizontal, Look.edge)
            }
            .scrollIndicators(.hidden)
            .padding(.horizontal, -Look.edge)
            .onAppear { row.scrollTo(choice, anchor: .center) }
            .onChange(of: choice) { row.scrollTo(choice, anchor: .center) }
        }
    }
}
