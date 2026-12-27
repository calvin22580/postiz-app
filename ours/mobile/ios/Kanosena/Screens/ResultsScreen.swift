import Charts
import SwiftUI

/// What one channel says about itself. Numbers come straight from the
/// server, and nothing here is worked out that it didn't give.
struct ChannelResults: Sendable {
    let metrics: [Metric]
    let posts: [MeasuredPost]

    static func load(_ api: API, channel: String, days: Int) async throws -> ChannelResults {
        async let metrics: [Metric] = api.get("analytics/\(channel)", ["date": "\(days)"])
        // the best post is a bonus: the numbers show without it
        async let posts: [MeasuredPost]? = try? api.get("analytics/\(channel)/posts", ["date": "\(days)"])
        return try await ChannelResults(metrics: metrics.filter { $0.value != nil }, posts: posts ?? [])
    }
}

struct ResultsScreen: View {
    @Environment(AppModel.self) private var model
    @State private var results = Loader<ChannelResults>()
    @State private var well = Loader<Performance>()
    @AppStorage("results.channel") private var chosen: String?
    @State private var days = 30

    private var channels: [Channel] { model.channels.value ?? [] }
    private var channel: Channel? {
        channels.first { $0.id == chosen } ?? channels.first { !$0.analyticsDays.isEmpty && !$0.needsConnecting } ?? channels.first
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                if let found = well.value, !found.findings.isEmpty { findings(found) }
                if channels.isEmpty, model.channels.value != nil {
                    Nothing(title: "Nothing to show yet", text: "Connect a channel on the website first. Its numbers show up here once your posts are out.", symbol: "chart.bar") {
                        Link("Open the website", destination: AppModel.website).buttonStyle(.quiet)
                    }
                } else if let channel {
                    picker(channel)
                    content(channel)
                } else if let problem = model.channels.problem {
                    ProblemScreen(problem: problem) { await model.loadChannels() }
                } else { Loading() }
            }
            .padding(Look.edge)
        }
        .background(.cloud)
        .navigationTitle("Results")
        .refreshable { await load() }
        .task(id: Key(channel: channel?.id, days: days)) {
            results.forget()
            await load()
        }
        .task { let api = model.api; await well.load { try await api.get("ours/performance") } }
    }

    private struct Key: Equatable { let channel: String?, days: Int }

    private func load() async {
        guard let channel, let first = channel.analyticsDays.first, !channel.needsConnecting else { return }
        guard channel.analyticsDays.contains(days) else { days = channel.analyticsDays.contains(30) ? 30 : first; return }
        let api = model.api, id = channel.id, days = days
        await results.load { try await ChannelResults.load(api, channel: id, days: days) }
    }

    private func findings(_ found: Performance) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("What does well").font(.ui(.headline, .semibold)).accessibilityAddTraits(.isHeader)
            ForEach(found.findings, id: \.self) { Text($0).font(.ui(.callout)) }
            if found.isSimulated {
                Label("Made-up results from your test channel", systemImage: "testtube.2").font(.ui(.footnote, .medium)).foregroundStyle(.muted)
            }
        }
        .card()
    }

    private func picker(_ channel: Channel) -> some View {
        ScrollViewReader { row in
        ScrollView(.horizontal) {
            HStack(spacing: 8) {
                ForEach(channels) { other in
                    let isOn = other.id == channel.id
                    let same = channels.filter { $0.kind == other.kind }.count > 1
                    Button { chosen = other.id } label: {
                        HStack(spacing: 8) {
                            ChannelBadge(kind: other.kind, size: 24)
                            Text(same ? other.name : model.kindTitle(other.kind)).font(.ui(.subheadline, .semibold))
                        }
                        .padding(.horizontal, 12).frame(minHeight: 44)
                        .foregroundStyle(isOn ? .white : .ink)
                        .background(isOn ? Color.violet : .card, in: .capsule)
                        .overlay { Capsule().strokeBorder(isOn ? Color.violet : .line) }
                    }
                    .buttonStyle(.plain)
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel("\(model.kindTitle(other.kind)), \(other.name)")
                    .accessibilityAddTraits(isOn ? [.isButton, .isSelected] : .isButton)
                }
            }
            .padding(.horizontal, Look.edge)
        }
        .scrollIndicators(.hidden)
        .padding(.horizontal, -Look.edge)
        .onAppear { row.scrollTo(channel.id) }
        .onChange(of: channel.id) { _, id in withAnimation { row.scrollTo(id) } }
        }
    }

    @ViewBuilder private func content(_ channel: Channel) -> some View {
        if channel.needsConnecting {
            ReconnectCard(channel: channel)
        } else if channel.analyticsDays.isEmpty {
            if model.isPractice(channel.kind) {
                Nothing(title: "No numbers for a test channel", text: "Its posts never leave Kanosena, so nobody sees them.", symbol: "testtube.2")
            } else {
                Nothing(title: "No numbers for this channel", text: "It doesn’t share them with other apps. You can see them in its own app.", symbol: "chart.bar")
            }
        } else {
            Picker("How far back", selection: $days) {
                ForEach(channel.analyticsDays, id: \.self) { Text("\($0) days").tag($0) }
            }
            .pickerStyle(.segmented)
            if let problem = results.problem, results.value != nil { ProblemBar(problem: problem, updated: results.updated, retry: load) }
            if let value = results.value {
                if value.metrics.isEmpty {
                    Nothing(title: "Nothing to show yet", text: "Numbers show up a day or two after a post goes out.", symbol: "chart.bar")
                } else {
                    if let best = MeasuredPost.best(value.posts) { BestPost(post: best.post, metric: best.metric) }
                    MetricGrid(metrics: value.metrics, days: days)
                }
            } else if let problem = results.problem {
                ProblemScreen(problem: problem, retry: load)
            } else { Loading(cards: 2) }
        }
    }
}

private struct BestPost: View {
    let post: MeasuredPost
    let metric: Metric
    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            VStack(alignment: .leading, spacing: 6) {
                Text("Your post from \(When().dayAndMonth(post.publishDate)) did best").font(.ui(.headline, .semibold))
                Text(post.content).font(.ui(.callout)).lineLimit(3)
                Text("\(metric.label): \(metric.words)").font(.ui(.subheadline, .semibold)).foregroundStyle(.violetText)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if let image = post.image, !image.isEmpty, let url = AppModel.address(of: image) {
                RemoteImage(url: url, size: 240) { _ in Rectangle().fill(.line) }
                    .frame(width: 72, height: 72).clipShape(.rect(cornerRadius: Look.small)).accessibilityHidden(true)
            }
        }
        .card()
        .accessibilityElement(children: .combine)
    }
}

/// Two numbers side by side, or one under the other when the text is large.
struct MetricGrid: View {
    @Environment(\.dynamicTypeSize) private var size
    let metrics: [Metric]
    var days: Int?

    var body: some View {
        let columns = size.isAccessibilitySize ? [GridItem(.flexible())] : [GridItem(.flexible(), spacing: Look.gap), GridItem(.flexible())]
        LazyVGrid(columns: columns, spacing: Look.gap) {
            ForEach(metrics) { MetricCard(metric: $0, days: days) }
        }
    }
}

private struct MetricCard: View {
    let metric: Metric
    let days: Int?

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(metric.label).font(.ui(.footnote, .medium)).foregroundStyle(.muted).lineLimit(2, reservesSpace: false)
            Text(metric.words).font(.ui(.title, .bold)).minimumScaleFactor(0.6).lineLimit(1)
            if let change = metric.change, let days {
                Label(words(change, days), systemImage: symbol(change)).font(.ui(.caption, .medium)).foregroundStyle(change == .same ? .muted : .ink)
            }
            Spacer(minLength: 0)
            if metric.hasLine {
                Chart(Array(metric.days.enumerated()), id: \.offset) { day, value in
                    LineMark(x: .value("Day", day), y: .value(metric.label, value)).foregroundStyle(.violetText).lineStyle(StrokeStyle(lineWidth: 2, lineCap: .round, lineJoin: .round))
                }
                .chartXAxis(.hidden).chartYAxis(.hidden)
                .chartXScale(domain: 0...(metric.days.count - 1))
                .frame(height: 40).padding(.top, 6)
                .accessibilityHidden(true)
            }
        }
        .frame(maxHeight: .infinity, alignment: .top)
        .card(padding: 14)
        .accessibilityElement(children: .combine)
    }

    private func words(_ change: Metric.Change, _ days: Int) -> String {
        switch change {
        case .up(let percent): String(localized: "Up \(percent)% on the \(days) days before")
        case .down(let percent): String(localized: "Down \(percent)% on the \(days) days before")
        case .same: String(localized: "Same as the \(days) days before")
        }
    }
    private func symbol(_ change: Metric.Change) -> String {
        switch change { case .up: "arrow.up.right"; case .down: "arrow.down.right"; case .same: "equal" }
    }
}

/// A sent post's own numbers. Nothing at all when there are none.
struct PostNumbers: View {
    @Environment(AppModel.self) private var model
    let postId: String
    @State private var metrics: [Metric] = []

    var body: some View {
        VStack(alignment: .leading) {
            if !metrics.isEmpty { Part(title: "How it did") { MetricGrid(metrics: metrics) } }
        }
        .task(id: postId) {
            let found: [Metric]? = try? await model.api.get("analytics/post/\(postId)", ["date": "30"])
            metrics = found?.filter { $0.value != nil } ?? []
        }
    }
}
