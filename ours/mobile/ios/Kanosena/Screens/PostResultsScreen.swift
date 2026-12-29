import SwiftUI

/// How each post did, the best first, for all channels or one.
struct PostResultsScreen: View {
    @Environment(AppModel.self) private var model
    @Environment(\.scenePhase) private var phase
    @Environment(\.dynamicTypeSize) private var size
    @State private var feed = ResultsFeed()
    @State private var well = Loader<Performance>()
    /// The channel's own numbers, such as its followers, day by day.
    @State private var lines = Loader<[Metric]>()
    @State private var below: Below?
    @State private var again = 0

    private static let periods = [7, 30, 90]
    private struct Key: Equatable { let choice: ResultsChoice, again: Int, isOpen: Bool }
    private struct Below: Equatable { let channel: String?, days: Int, changes: Int }

    private var ask: ResultsFeed.Ask {
        let api = model.api
        return { try await api.get("ours/post-results", $0.query(offset: $1, limit: $2)) }
    }

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 20) {
                if let data = feed.data {
                    choices(data)
                    if feed.isCurrent {
                        if let problem = feed.problem { ProblemBar(problem: problem, updated: feed.updated) { again += 1 } }
                        content(data)
                    } else if let problem = feed.problem {
                        // what is on screen belongs to another choice
                        ProblemScreen(problem: problem) { again += 1 }
                    } else { content(data).opacity(0.5).disabled(true) }
                } else if let problem = feed.problem {
                    ProblemScreen(problem: problem) { again += 1 }
                } else { Loading() }
            }
            .padding(Look.edge)
        }
        .background(.cloud)
        .refreshable { await feed.look(ask); await loadLines() }
        .task(id: Key(choice: feed.choice, again: again, isOpen: phase != .background)) {
            if phase != .background { await feed.watch(ask) }
        }
        .task(id: Below(channel: feed.choice.channel, days: feed.choice.days, changes: model.changes)) {
            let choice = Below(channel: feed.choice.channel, days: feed.choice.days, changes: 0)
            // asked again for the same choice, what is there stays until the answer
            if below != choice { lines.forget() }
            below = choice
            await loadLines()
        }
        .task(id: model.changes) { await well.read(Source(api: model.api, cache: model.cache), "ours/performance") }
    }

    private func choices(_ data: PostResults) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            if data.channels.count > 1 {
                ScrollView(.horizontal) {
                    HStack(spacing: 8) {
                        chip(nil, title: String(localized: "All channels"), said: String(localized: "All channels"))
                        ForEach(data.channels) { channel in
                            let same = data.channels.filter { $0.identifier == channel.identifier }.count > 1
                            chip(channel, title: same ? channel.name : model.kindTitle(channel.identifier), said: "\(model.kindTitle(channel.identifier)), \(channel.name)")
                        }
                    }
                    .padding(.horizontal, Look.edge)
                }
                .scrollIndicators(.hidden)
                .padding(.horizontal, -Look.edge)
            }
            Picker("How far back", selection: $feed.choice.days) {
                ForEach(Self.periods, id: \.self) { Text("\($0) days").tag($0) }
            }
            .pickerStyle(.segmented)
        }
    }

    private func chip(_ channel: PostResults.Channel?, title: String, said: String) -> some View {
        ChoiceChip(title: title, said: said, kind: channel?.identifier, isOn: feed.choice.channel == channel?.id) { feed.choice.channel = channel?.id }
    }

    @ViewBuilder private func content(_ data: PostResults) -> some View {
        let channel = data.channels.first { $0.id == data.channel }
        if data.simulated { Label("Made-up results from your test channel", systemImage: "testtube.2").font(.ui(.footnote, .medium)).foregroundStyle(.muted) }
        if data.checking.left > 0 {
            Label("We’re still getting some of your numbers. They’ll appear here by themselves.", systemImage: "clock").font(.ui(.footnote, .medium)).foregroundStyle(.muted)
        }
        if let why = channel?.noNumbers {
            Label(why, systemImage: "chart.bar").font(.ui(.callout)).frame(maxWidth: .infinity, alignment: .leading).card()
        } else if channel?.reconnect == true, let own = model.channel(channel?.id ?? "") { ReconnectCard(channel: own) }

        if data.channels.isEmpty {
            Nothing(title: "Nothing to show yet", text: "Connect a channel on the website first. Its numbers show up here once your posts are out.", symbol: "chart.bar") {
                Link("Open the website", destination: Site.website).buttonStyle(.quiet)
            }
        } else if data.posts.value == 0 {
            Nothing(title: "Nothing went out in the last \(data.days) days", text: "Once a post has gone out, you’ll see here how many people saw it, liked it and commented.", symbol: "chart.bar") {
                if let longer = Self.periods.first(where: { $0 > data.days }) { Button("Look at \(longer) days") { feed.choice.days = longer }.buttonStyle(.quiet) }
            }
        } else {
            if channel?.noNumbers == nil { inShort(data) }
            if channel == nil, let found = well.value, !found.findings.isEmpty { Findings(found: found) }
            heading(data)
            ForEach(data.list) { post in
                let channel = data.channels.first { $0.id == post.channelId }
                NavigationLink(value: PostRef(group: post.group, postId: post.id)) { PostResultCard(post: post, channel: channel) }.buttonStyle(.plain)
            }
            if data.more > 0 {
                if let problem = feed.problemBelow { ProblemBar(problem: problem) { await feed.more(ask) } } else {
                    Button("Show more") { Task { await feed.more(ask) } }.buttonStyle(.quiet(wide: true)).disabled(feed.isLoadingMore)
                }
            }
        }
        if channel != nil, let value = lines.value, !value.isEmpty {
            Text("The channel over time").font(.ui(.title3, .semibold)).accessibilityAddTraits(.isHeader)
            MetricGrid(metrics: value, days: data.days)
        }
    }

    private func inShort(_ data: PostResults) -> some View {
        let columns = size.isAccessibilitySize ? [GridItem(.flexible())] : [GridItem(.flexible(), spacing: Look.gap), GridItem(.flexible())]
        let posts = data.posts
        return VStack(alignment: .leading, spacing: 12) {
            LazyVGrid(columns: columns, spacing: Look.gap) {
                TotalCard(name: posts.value == 1 ? String(localized: "Post") : String(localized: "Posts"), value: ResultWords.number(posts.value), said: ResultWords.posts(posts.value), below: [posts.earlier.map { ResultWords.compared(posts.value, $0) }])
                if let totals = data.totals {
                    ForEach(Count.allCases, id: \.self) { count in
                        if let total = totals[count] {
                            TotalCard(name: count.name, value: ResultWords.number(total.value), said: count.said(total.value), isKnown: total.value != nil, below: [total.earlier.map { ResultWords.compared(total.value ?? 0, $0) }, ResultWords.outOf(total, posts.counted)])
                        } else if count == .views {
                            // the server leaves out what can't be added up
                            TotalCard(name: count.name, value: nil, said: count.name, below: [String(localized: "Each platform counts these its own way, so see them for each channel.")])
                        } else { TotalCard(name: count.name, value: ResultWords.unknown, said: count.said(nil), isKnown: false, below: []) }
                    }
                }
            }
            if let words = ResultWords.comparison(posts, data.days) { Text(words).font(.ui(.footnote)).foregroundStyle(.muted) }
        }
    }

    private func heading(_ data: PostResults) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text("Your posts").font(.ui(.title3, .semibold)).accessibilityAddTraits(.isHeader)
            // nothing to sort by without numbers
            if data.posts.counted > 0 {
                Menu {
                    Picker("Sort by", selection: $feed.choice.sort) { ForEach(ResultsSort.allCases, id: \.self) { Text($0.name).tag($0) } }
                } label: {
                    Label("Sorted by: \(feed.choice.sort.name)", systemImage: "arrow.up.arrow.down").font(.ui(.subheadline, .semibold)).foregroundStyle(.violetText).frame(minHeight: 44)
                }
                if feed.choice.sort == .best { Text("Best is the most likes, comments and shares together.").font(.ui(.footnote)).foregroundStyle(.muted) }
            }
        }
    }

    private func loadLines() async {
        let days = feed.choice.days
        guard let id = feed.choice.channel, let own = model.channel(id), !own.needsConnecting, own.analyticsDays.contains(days) else { return }
        await lines.read(Source(api: model.api, cache: model.cache), "analytics/\(id)", ["date": "\(days)"], keep: "numbers/\(id)/\(days)") { $0.filter { $0.value != nil } }
    }
}

/// One choice in a row of them.
struct ChoiceChip: View {
    let title: String
    let said: String
    var kind: String?
    let isOn: Bool
    let choose: () -> Void

    var body: some View {
        Button(action: choose) {
            HStack(spacing: 8) {
                if let kind { ChannelBadge(kind: kind, size: 24) }
                Text(title).font(.ui(.subheadline, .semibold))
            }
            .padding(.horizontal, 12).frame(minHeight: 44)
            .foregroundStyle(isOn ? .white : .ink)
            .background(isOn ? Color.violet : .card, in: .capsule)
            .overlay { Capsule().strokeBorder(isOn ? Color.violet : .line) }
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(said)
        .accessibilityAddTraits(isOn ? [.isButton, .isSelected] : .isButton)
    }
}

private struct TotalCard: View {
    let name: String
    let value: String?
    let said: String
    var isKnown = true
    let below: [String?]

    var body: some View {
        let lines = below.compactMap(\.self)
        VStack(alignment: .leading, spacing: 4) {
            Text(name).font(.ui(.footnote, .medium)).foregroundStyle(.muted)
            if let value { Text(value).font(.ui(isKnown ? .title : .callout, isKnown ? .bold : .semibold)).minimumScaleFactor(0.6).lineLimit(isKnown ? 1 : 2) }
            ForEach(lines, id: \.self) { Text($0).font(.ui(.caption, .medium)) }
            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .card(padding: 14)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(([said] + lines).joined(separator: ". "))
    }
}

private struct PostResultCard: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dynamicTypeSize) private var size
    let post: PostResults.Post
    let channel: PostResults.Channel?

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .top, spacing: 12) {
                if let picture = post.picture.flatMap(URL.init(string:)) {
                    Color.line.frame(width: 56, height: 56)
                        .overlay { RemoteImage(url: picture, size: 180) { _ in Color.line } }
                        .clipShape(.rect(cornerRadius: Look.small)).accessibilityHidden(true)
                }
                VStack(alignment: .leading, spacing: 4) {
                    Text(words).font(.ui(.callout)).lineLimit(size.isAccessibilitySize ? 4 : 2).multilineTextAlignment(.leading)
                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                        if let channel { KindMark(kind: channel.identifier, name: channel.name, size: 16) }
                        Text(place).font(.ui(.footnote)).foregroundStyle(.muted)
                    }
                    if post.repeats { Text("Repeats, latest time only").font(.ui(.footnote)).foregroundStyle(.muted) }
                }
                Spacer(minLength: 0)
            }
            if let channel, model.isPractice(channel.identifier) { PracticeLabel() }
            if channel?.noNumbers == nil { counts }
        }
        .card()
        .contentShape(.rect)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(said)
    }

    private var words: String { post.text.isBlank ? String(localized: "No words") : post.text }
    private var place: String { [channel.map { model.kindTitle($0.identifier) }, When().exact(post.at)].compactMap(\.self).joined(separator: " · ") }
    /// Each number with its name.
    private var said: String {
        var parts = [words, place]
        if post.repeats { parts.append(String(localized: "Repeats, latest time only")) }
        if let channel, model.isPractice(channel.identifier) { parts.append(String(localized: "Test channel, not a real post")) }
        if channel?.noNumbers == nil { parts += post.hasNumbers ? Count.allCases.map { $0.said(post[$0]) } : [String(localized: "We don’t know its numbers yet.")] }
        return parts.joined(separator: ". ")
    }

    @ViewBuilder private var counts: some View {
        if !post.hasNumbers {
            Text("We don’t know its numbers yet.").font(.ui(.footnote)).foregroundStyle(.muted)
        } else if size.isAccessibilitySize {
            VStack(spacing: 6) {
                ForEach(Count.allCases, id: \.self) { count in
                    ViewThatFits(in: .horizontal) {
                        HStack { name(count); Spacer(minLength: 12); amount(count) }
                        VStack(alignment: .leading) { name(count); amount(count) }.frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
            }
        } else {
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8, alignment: .topLeading), count: 3), alignment: .leading, spacing: 8) {
                ForEach(Count.allCases, id: \.self) { count in
                    VStack(alignment: .leading, spacing: 1) { name(count); amount(count) }
                }
            }
        }
    }

    private func name(_ count: Count) -> some View { Text(count.name).font(.ui(.caption, .medium)).foregroundStyle(.muted) }
    private func amount(_ count: Count) -> some View {
        let value = post[count]
        return Text(ResultWords.number(value)).font(.ui(value == nil ? .footnote : .callout, value == nil ? .regular : .semibold)).foregroundStyle(value == nil ? .muted : .ink)
    }
}
