import Charts
import SwiftUI

struct ResultsScreen: View {
    @Environment(AppModel.self) private var model
    /// Whether the server has numbers for each post.
    @State private var hasPosts: Bool?

    var body: some View {
        Group {
            switch hasPosts {
            case true?: PostResultsScreen()
            case false?: ChannelResultsScreen()
            case nil: ScrollView { Loading().padding(Look.edge) }.background(.cloud)
            }
        }
        .navigationTitle("Results")
        .task {
            let status: ResultsStatus? = try? await model.api.get("ours/post-results/status")
            // one that doesn't know the question hasn't got them
            if let status { hasPosts = status.on } else if hasPosts == nil, !Task.isCancelled { hasPosts = false }
        }
    }
}

struct ChannelResultsScreen: View {
    @Environment(AppModel.self) private var model
    /// Straight from the server: nothing here is worked out that it didn't give.
    @State private var results = Loader<[Metric]>()
    @Environment(\.accessibilityReduceMotion) private var still
    @State private var well = Loader<Performance>()
    @AppStorage("results.channel") private var chosen: String?
    @State private var days = 30
    @State private var shown: Key?

    private var channels: [Channel] { model.channels.value ?? [] }
    private var channel: Channel? {
        channels.first { $0.id == chosen } ?? channels.first { !$0.analyticsDays.isEmpty && !$0.needsConnecting } ?? channels.first
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                if let found = well.value, !found.findings.isEmpty { Findings(found: found) }
                if channels.isEmpty, model.channels.value != nil {
                    NoResults()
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
        .refreshable { await load() }
        .task(id: Key(channel: channel?.id, days: days, changes: model.changes)) {
            let choice = Key(channel: channel?.id, days: days, changes: 0)
            // asked again for the same choice, what is there stays until the answer
            if shown != choice { results.forget() }
            shown = choice
            await load()
        }
        .task(id: model.changes) { await well.read(Source(api: model.api, cache: model.cache), "ours/performance") }
    }

    private struct Key: Equatable { let channel: String?, days: Int, changes: Int }

    private func load() async {
        guard let channel, let first = channel.analyticsDays.first, !channel.needsConnecting else { return }
        guard channel.analyticsDays.contains(days) else { days = channel.analyticsDays.contains(30) ? 30 : first; return }
        let id = channel.id
        await results.read(Source(api: model.api, cache: model.cache), "analytics/\(id)", ["date": "\(days)"], keep: "numbers/\(id)/\(days)") { $0.filter { $0.value != nil } }
    }

    private func picker(_ channel: Channel) -> some View {
        ScrollViewReader { row in
        ScrollView(.horizontal) {
            HStack(spacing: 8) {
                ForEach(channels) { other in
                    let same = channels.filter { $0.kind == other.kind }.count > 1
                    ChoiceChip(title: same ? other.name : model.kindTitle(other.kind), said: "\(model.kindTitle(other.kind)), \(other.name)", kind: other.kind, isOn: other.id == channel.id) { chosen = other.id }
                }
            }
            .padding(.horizontal, Look.edge)
        }
        .scrollIndicators(.hidden)
        .padding(.horizontal, -Look.edge)
        .onAppear { row.scrollTo(channel.id) }
        .onChange(of: channel.id) { _, id in withAnimation(still ? nil : .default) { row.scrollTo(id) } }
        }
    }

    @ViewBuilder private func content(_ channel: Channel) -> some View {
        if channel.needsConnecting {
            ReconnectCard(channel: channel)
        } else if channel.analyticsDays.isEmpty {
            if model.isPractice(channel.kind) {
                Nothing(title: "No numbers for a test channel", text: "Its posts never leave Kanosena, so nobody sees them.", symbol: "testtube.2")
            } else {
                Nothing(title: "No numbers for this channel", text: "This platform doesn’t share them with us. You can see them in its own app.", symbol: "chart.bar")
            }
        } else {
            Picker("How far back", selection: $days) {
                ForEach(channel.analyticsDays, id: \.self) { Text("\($0) days").tag($0) }
            }
            .pickerStyle(.segmented)
            if let problem = results.problem, results.value != nil { ProblemBar(problem: problem, updated: results.updated, retry: load) }
            if let value = results.value {
                if value.isEmpty {
                    Nothing(title: "Nothing to show yet", text: "Numbers show up a day or two after a post goes out.", symbol: "chart.bar")
                } else { MetricGrid(metrics: value, days: days) }
            } else if let problem = results.problem {
                ProblemScreen(problem: problem, retry: load)
            } else { Loading(cards: 2) }
        }
    }
}

/// What did well, in words, and only from what the server measured.
struct Findings: View {
    let found: Performance
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("What does well").font(.ui(.headline, .semibold)).accessibilityAddTraits(.isHeader)
            ForEach(found.findings, id: \.self) { Text($0).font(.ui(.callout)) }
            if found.isSimulated {
                Label("Made-up numbers from your test channel", systemImage: "testtube.2").font(.ui(.footnote, .medium)).foregroundStyle(.muted)
            }
        }
        .card()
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

/// Before there is a channel to have numbers of.
struct NoResults: View {
    var body: some View {
        Nothing(title: "Nothing to show yet", text: "Connect a channel on the website first. Its numbers show up here once your posts are out.", symbol: "chart.bar") {
            Link("Connect a channel", destination: Site.channels).buttonStyle(.quiet)
        }
    }
}
