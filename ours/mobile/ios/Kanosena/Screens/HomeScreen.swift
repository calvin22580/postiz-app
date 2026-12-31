import SwiftUI

struct HomeData: Sendable {
    var failed: [PostSummary]
    /// The posts of an AI assistant: the server sends only the first ones, and how many there are.
    var assistant: Waiting?
    let captions: [CaptionAnswer.Caption]
    var scheduled: [PostSummary]
    var week: [PostSummary]

    var waiting: [Waiting.Post] { assistant?.waiting ?? [] }
    var next: [PostSummary] { Self.next(scheduled, week, now: .now) }
    var waitingCount: Int { (assistant?.total ?? 0) + captions.count }

    mutating func settle(_ news: Settled, now: Date = .now) {
        let when = When(now: now), today = when.startOfDay(now), end = when.adding(days: 7, to: today)
        failed.settle(news)
        assistant?.settle(news)
        scheduled.settle(news) { $0.state == .scheduled }
        week.settle(news) { $0.date >= today && $0.date < end }
    }

    /// `before` is what is on the screen, and `settled` what the owner has done since the app was opened.
    static func load(_ source: Source, before: HomeData? = nil, settled: [Settled] = [], now: Date = .now) async throws -> HomeData {
        let when = When(now: now)
        let today = when.startOfDay(now)
        var known = before?.assistant
        for news in settled { known?.settle(news) }
        let assistant = known
        async let week = source.calendar(from: today, to: when.adding(days: 7, to: today), keep: "home/week")
        async let scheduled = source.list("scheduled")
        async let failed = source.failed(now: now)
        async let waiting: Waiting? = source.optional("ours/connector", before: assistant)
        async let captions: CaptionAnswer? = source.optional("ours/captions")
        return try await HomeData(
            failed: failed,
            assistant: waiting,
            captions: captions?.waiting ?? [],
            scheduled: scheduled.posts,
            week: week
        )
    }

    /// The first three to go out, with the later dates of posts that repeat:
    /// those are only in the calendar.
    static func next(_ scheduled: [PostSummary], _ week: [PostSummary], now: Date) -> [PostSummary] {
        let known = Set(scheduled.map(\.id))
        let again = week.filter { $0.state(at: now) == .scheduled && !known.contains($0.id) }
        return Array((scheduled + again).filter { $0.date > now }.sorted { $0.date < $1.date }.prefix(3))
    }
}

struct HomeScreen: View {
    @Environment(AppModel.self) private var model
    @State private var home = Loader<HomeData>()

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 28) {
                VStack(alignment: .leading, spacing: 6) {
                    if let name = model.business?.name { Text(name).font(.ui(.callout, .medium)).foregroundStyle(.muted) }
                    AbroadLine()
                }
                .padding(.top, -8)
                if let problem = home.problem, home.value != nil { ProblemBar(problem: problem, updated: home.updated, retry: load) }
                if model.photos.setup?.on == true || !model.photos.unsent.isEmpty { VStack(spacing: Look.gap) { PhotoCards() } }
                kept
                if let channels = model.channels.value, channels.isEmpty {
                    FirstChannel()
                } else if let data = home.value {
                    attention(data)
                    waiting(data)
                    next(data)
                    week(data)
                } else if let problem = home.problem {
                    ProblemScreen(problem: problem, retry: load)
                } else {
                    Loading()
                }
            }
            .padding(Look.edge)
        }
        .background(.cloud)
        .navigationTitle(greeting)
        .refreshable { await load(); await model.loadChannels() }
        .task(id: model.changes) { await load() }
        .onChange(of: model.settled) { old, new in for news in new.dropFirst(old.count) { home.change { $0.settle(news) } } }
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button { model.sheet = .notices } label: {
                    Image(systemName: model.unread > 0 ? "bell.badge" : "bell")
                }
                .accessibilityLabel("Notifications")
                .accessibilityValue(model.unread > 0 ? "\(model.unread) new" : "")
            }
            ToolbarItem(placement: .topBarLeading) {
                Button { model.sheet = .account } label: {
                    Text(initials).font(.ui(.footnote, .bold)).foregroundStyle(.onButter)
                        .dynamicTypeSize(...DynamicTypeSize.large)
                        .frame(width: 34, height: 34).background(.butter, in: .circle)
                        .frame(minWidth: 44, minHeight: 44).contentShape(.rect)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Account, \(model.business?.name ?? "")")
            }
        }
    }

    private var greeting: LocalizedStringKey {
        // where they are, not where the business is
        switch Calendar.autoupdatingCurrent.component(.hour, from: .now) {
        case 5..<12: "Good morning"
        case 12..<18: "Good afternoon"
        default: "Good evening"
        }
    }

    private var initials: String { (model.business?.name ?? "K").split(separator: " ").prefix(2).compactMap(\.first).map(String.init).joined() }

    private func load() async {
        let source = Source(api: model.api, cache: model.cache)
        if home.value == nil, let kept = try? await HomeData.load(source.offline), let date = model.cache?.load("home/week")?.date { home.show(kept, from: date) }
        let before = home.value, settled = model.settled
        await home.load { try await HomeData.load(source, before: before, settled: settled) }
        await model.countNotices()
        await model.photos.refresh()
        if home.problem == nil { await model.catchUp() }
    }

    // MARK: The parts, in order

    /// What is still only on this phone.
    @ViewBuilder private var kept: some View {
        let drafts = model.myDrafts
        if model.writing == nil, !drafts.isEmpty {
            VStack(spacing: Look.gap) {
                ForEach(drafts) { draft in
                    Button { model.open(draft) } label: {
                        VStack(alignment: .leading, spacing: 6) {
                            Text(draft.unsure == nil ? "Finish your post" : "We couldn’t confirm this saved").font(.ui(.callout, .semibold))
                            Text(draft.text.isBlank ? draft.unwritten : draft.text).font(.ui(.callout)).lineLimit(2).multilineTextAlignment(.leading)
                            Text(draft.unsure == nil ? "Only on this phone" : "Open it to try again. It can’t be posted twice.").font(.ui(.footnote)).foregroundStyle(.muted)
                        }
                        .card(fill: .violetSoft)
                    }
                    .buttonStyle(.plain)
                    .accessibilityElement(children: .combine)
                }
            }
        }
    }

    @ViewBuilder private func attention(_ data: HomeData) -> some View {
        let broken = model.channels.value?.filter(\.needsConnecting) ?? []
        if !data.failed.isEmpty || !broken.isEmpty {
            Part(title: "Needs attention") {
                ForEach(data.failed.prefix(3)) { PostLink(post: $0) }
                if data.failed.count > 3 { SeeAll(count: data.failed.count) { open(.attention) } }
                ForEach(broken) { ReconnectCard(channel: $0) }
            }
        }
    }

    @ViewBuilder private func waiting(_ data: HomeData) -> some View {
        if data.waitingCount > 0 {
            Part(title: "Waiting for your yes", count: data.waitingCount) {
                if !data.waiting.isEmpty { VStack(alignment: .leading, spacing: 0) {
                    ForEach(data.waiting.prefix(3)) { post in
                        NavigationLink(value: ApproveRef(postId: post.id)) {
                            WaitingRow(kind: post.channel.identifier, picture: post.channel.picture, text: post.text, date: post.publishDate, image: post.image)
                        }
                        if post.id != data.waiting.prefix(3).last?.id { Divider().overlay(.line).padding(.vertical, 12) }
                    }
                }
                .buttonStyle(.plain)
                .card() }
                if let first = data.waiting.first { NavigationLink("Read and approve", value: ApproveRef(postId: first.id)).buttonStyle(.main) }
                if !data.captions.isEmpty {
                    VStack(alignment: .leading, spacing: 10) {
                        Text("\(data.captions.count) posts Kanosena wrote for your week").font(.ui(.callout, .semibold))
                        Text("Read them and choose their pictures on the website.").font(.ui(.callout)).foregroundStyle(.muted)
                        Link("Open them", destination: Site.website).buttonStyle(.quiet)
                    }
                    .card()
                }
            }
        }
    }

    @ViewBuilder private func next(_ data: HomeData) -> some View {
        Part(title: "Next to go out") {
            if data.next.isEmpty {
                Text("Nothing is scheduled yet.").font(.ui(.callout)).foregroundStyle(.muted).card()
            } else {
                ForEach(data.next) { PostLink(post: $0) }
                SeeAll { open(.scheduled) }
            }
        }
    }

    private func week(_ data: HomeData) -> some View {
        Part(title: "This week") {
            WeekGlance(posts: data.week) { day in
                model.calendarDay = day
                model.tab = .calendar
            } add: { model.write(on: $0) }
        }
    }

    private func open(_ list: QueueList) {
        model.queueList = list
        model.tab = .queue
    }
}

/// Somebody new: before anything else, somewhere for their posts to go.
struct FirstChannel: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        Nothing(title: "Connect your first channel", text: "It takes a minute on the website. Then you can plan everything from here.", symbol: "link") {
            Link("Connect a channel", destination: Site.channels).buttonStyle(.main)
            Button("I’ve connected one") { Task { await model.loadChannels() } }.buttonStyle(.words)
        }
        .card(padding: 0)
    }
}

/// A heading and what belongs under it.
struct Part<Content: View>: View {
    let title: LocalizedStringKey
    var count: Int?
    @ViewBuilder let content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: Look.gap) {
            HStack(spacing: 8) {
                Text(title).font(.ui(.title3, .bold))
                if let count {
                    Text(count, format: .number).font(.ui(.subheadline, .bold)).foregroundStyle(.onButter)
                        .padding(.horizontal, 9).padding(.vertical, 2).background(.butter, in: .capsule)
                }
            }
            .accessibilityElement(children: .combine).accessibilityAddTraits(.isHeader)
            content
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct SeeAll: View {
    var count: Int?
    let action: () -> Void
    var body: some View {
        Button(action: action) { if let count { Text("See all \(count)") } else { Text("See all") } }.buttonStyle(.words)
    }
}

struct ReconnectCard: View {
    @Environment(AppModel.self) private var model
    let channel: Channel
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 10) {
                ChannelBadge(kind: channel.kind, picture: channel.picture)
                VStack(alignment: .leading, spacing: 1) {
                    Text(model.kindTitle(channel.kind)).font(.ui(.subheadline, .semibold))
                    Label("Needs connecting again", systemImage: "link").font(.ui(.footnote, .medium)).foregroundStyle(.problem)
                }
            }
            Text("Posts for \(channel.name) can’t go out until you do.").font(.ui(.callout))
            Link("Connect on the website", destination: Site.channels).buttonStyle(.quiet)
        }
        .card()
    }
}

struct WaitingRow: View {
    @Environment(AppModel.self) private var model
    let kind: String, picture: String?, text: String, date: Date, image: String?

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            ChannelBadge(kind: kind, picture: picture)
            VStack(alignment: .leading, spacing: 4) {
                Text(text).font(.ui(.callout)).lineLimit(2).multilineTextAlignment(.leading)
                Text("\(model.kindTitle(kind)), \(When().near(date))").font(.ui(.footnote)).foregroundStyle(.muted)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if let image, let url = Site.address(of: image) {
                RemoteImage(url: url, size: 200) { _ in Rectangle().fill(.line) }
                    .frame(width: 56, height: 56).clipShape(.rect(cornerRadius: Look.small)).accessibilityHidden(true)
            }
        }
        .contentShape(.rect)
        .accessibilityElement(children: .combine)
    }
}

/// Seven days from today, each with how many posts go out.
struct WeekGlance: View {
    @Environment(\.dynamicTypeSize) private var size
    let posts: [PostSummary]
    let open: (Date) -> Void
    let add: (Date) -> Void

    var body: some View {
        let when = When()
        let days = (0..<7).map { when.adding(days: $0, to: when.startOfDay(.now)) }
        let layout = size.isAccessibilitySize ? AnyLayout(VStackLayout(spacing: 0)) : AnyLayout(HStackLayout(spacing: 0))
        layout {
            ForEach(days, id: \.self) { day in
                let count = posts.count { when.calendar.isDate($0.date, inSameDayAs: day) && ($0.state == .scheduled || $0.state == .sent) }
                Button { count == 0 ? add(day) : open(day) } label: { tile(day, count, when) }
                    .buttonStyle(.plain)
                    .accessibilityLabel(when.heading(day))
                    .accessibilityHint(count == 0 ? "Writes a post for this day" : "Opens this day")
                    .accessibilityValue(count == 0 ? String(localized: "Nothing planned") : String(localized: "\(count) posts"))
            }
        }
        .card(padding: 10)
    }

    private func tile(_ day: Date, _ count: Int, _ when: When) -> some View {
        let inner = size.isAccessibilitySize ? AnyLayout(HStackLayout(spacing: 12)) : AnyLayout(VStackLayout(spacing: 6))
        return inner {
            Text(when.weekday(day)).font(.ui(.footnote, .medium)).foregroundStyle(.muted)
            Text(when.dayNumber(day)).font(.ui(.callout, .semibold))
            if size.isAccessibilitySize { Spacer() }
            Group {
                if count == 0 { Text("Add").font(.ui(.footnote, .medium)).foregroundStyle(.muted) }
                else { Text(count, format: .number).font(.ui(.subheadline, .bold)).foregroundStyle(.violetText) }
            }
            .frame(minWidth: 30, minHeight: 30)
            .background { if count > 0 { Capsule().fill(.violetSoft) } }
        }
        .frame(maxWidth: .infinity, minHeight: 44)
        .padding(.vertical, 6)
        .contentShape(.rect)
    }
}

extension Draft {
    /// An unfinished post without any words: what there is of it.
    var unwritten: String {
        if media.isEmpty || media.contains(where: \.isVideo) { return String(localized: "No words yet") }
        return media.count == 1 ? String(localized: "1 photo, no words yet") : String(localized: "\(media.count) photos, no words yet")
    }
}
