import SwiftUI

struct CalendarScreen: View {
    private enum Shape: Hashable { case week, month }

    @Environment(AppModel.self) private var model
    @Environment(\.dynamicTypeSize) private var size
    @AppStorage("calendarMonth") private var showsMonth = false
    @State private var months: [Date: Loader<[PostSummary]>] = [:]
    @State private var only: String?

    private var when: When { When() }
    private var month: Date { when.calendar.dateInterval(of: .month, for: model.calendarDay)?.start ?? model.calendarDay }
    private var loaded: Loader<[PostSummary]>? { months[month] }
    private var posts: [PostSummary] { (loaded?.value ?? []).filter { only == nil || $0.channel.id == only } }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Picker("Show", selection: $showsMonth) {
                    Text("Week").tag(false)
                    Text("Month").tag(true)
                }
                .pickerStyle(.segmented)
                strip
                AbroadLine()
                if let problem = loaded?.problem, loaded?.value != nil { ProblemBar(problem: problem, updated: loaded?.updated, retry: load) }
                day
            }
            .padding(Look.edge)
        }
        .background(.cloud)
        .navigationTitle("Calendar")
        .refreshable { await load() }
        .task(id: Key(month: month, changes: model.changes)) { await load() }
        .onChange(of: model.settled) { old, new in
            for (month, loader) in months {
                let days = Set(when.monthGrid(of: month))
                for news in new.dropFirst(old.count) { loader.change { $0.settle(news) { days.contains(when.startOfDay($0.date)) } } }
            }
        }
        .toolbar {
            if !when.calendar.isDateInToday(model.calendarDay) {
                ToolbarItem(placement: .topBarTrailing) { Button("Today") { model.calendarDay = .now } }
            }
            if let channels = model.channels.value, channels.count > 1 {
                ToolbarItem(placement: .topBarTrailing) { filter(channels) }
            }
        }
    }

    private struct Key: Equatable { let month: Date, changes: Int }

    private func load() async {
        let month = month
        let loader = months[month] ?? Loader()
        months[month] = loader
        let grid = when.monthGrid(of: month)
        guard let first = grid.first, let last = grid.last else { return }
        let end = when.adding(days: 1, to: last), name = "calendar/\(ServerDate.wire(month))"
        let source = Source(api: model.api, cache: model.cache)
        if loader.value == nil, let kept = try? await source.offline.calendar(from: first, to: end, keep: name), let date = model.cache?.load(name)?.date {
            loader.show(kept, from: date)
        }
        await loader.load { try await source.calendar(from: first, to: end, keep: name) }
    }

    private func filter(_ channels: [Channel]) -> some View {
        Menu {
            Picker("Channel", selection: $only) {
                Text("All channels").tag(String?.none)
                ForEach(channels) { Text("\(model.kindTitle($0.kind)), \($0.name)").tag(String?.some($0.id)) }
            }
        } label: {
            Image(systemName: only == nil ? "line.3.horizontal.decrease" : "line.3.horizontal.decrease.circle.fill")
        }
        .accessibilityLabel("Filter by channel")
        .accessibilityValue(only.flatMap(model.channel).map { model.kindTitle($0.kind) } ?? String(localized: "All channels"))
    }

    // MARK: Days

    private var strip: some View {
        VStack(spacing: 8) {
            HStack {
                Text(when.month(model.calendarDay)).font(.ui(.headline, .semibold))
                    .lineLimit(1).minimumScaleFactor(0.5).accessibilityAddTraits(.isHeader)
                Spacer()
                arrow("chevron.left", showsMonth ? "Previous month" : "Previous week", -1)
                arrow("chevron.right", showsMonth ? "Next month" : "Next week", 1)
            }
            HStack(spacing: 0) {
                ForEach(when.week(of: model.calendarDay), id: \.self) { day in
                    Text(when.weekday(day)).font(.ui(.caption, .medium)).foregroundStyle(.muted)
                        .lineLimit(1).minimumScaleFactor(0.6).frame(maxWidth: .infinity)
                }
            }
            .dynamicTypeSize(...DynamicTypeSize.accessibility1).accessibilityHidden(true)
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 0), count: 7), spacing: 4) {
                ForEach(showsMonth ? when.monthGrid(of: month) : when.week(of: model.calendarDay), id: \.self) { cell($0) }
            }
        }
        .card(padding: 12)
        .gesture(DragGesture(minimumDistance: 30).onEnded { drag in
            if abs(drag.translation.width) > abs(drag.translation.height) * 1.5 { step(drag.translation.width < 0 ? 1 : -1) }
        })
    }

    private func arrow(_ symbol: String, _ name: LocalizedStringKey, _ by: Int) -> some View {
        Button { step(by) } label: { Image(systemName: symbol).font(.body.weight(.semibold)).frame(width: 44, height: 44) }
            .foregroundStyle(.violetText).accessibilityLabel(name)
    }

    private func step(_ by: Int) {
        model.calendarDay = showsMonth
            ? when.calendar.date(byAdding: .month, value: by, to: month) ?? month
            : when.adding(days: 7 * by, to: model.calendarDay)
    }

    private func cell(_ day: Date) -> some View {
        let calendar = when.calendar
        let chosen = calendar.isDate(day, inSameDayAs: model.calendarDay)
        let today = calendar.isDateInToday(day)
        let outside = showsMonth && !calendar.isDate(day, equalTo: month, toGranularity: .month)
        let mine = posts.filter { calendar.isDate($0.date, inSameDayAs: day) }
        var kinds: [String] = []
        for post in mine where !kinds.contains(post.channel.kind) { kinds.append(post.channel.kind) }
        let failed = mine.contains { $0.state == .failed }
        return Button { model.calendarDay = day } label: {
            VStack(spacing: 4) {
                Text(when.dayNumber(day))
                    .font(.ui(.callout, today || chosen ? .bold : .regular))
                    .lineLimit(1).minimumScaleFactor(0.6)
                    .foregroundStyle(chosen ? .white : today ? .violetText : outside ? .muted : .ink)
                    .frame(width: 34, height: 34)
                    .background { if chosen { Circle().fill(.violet) } }
                HStack(spacing: 2) {
                    if failed { Image(systemName: "exclamationmark.circle.fill").font(.system(size: 12)).foregroundStyle(.problem) }
                    ForEach(kinds.prefix(failed ? 2 : 3), id: \.self) { ChannelBadge(kind: $0, size: 12) }
                }
                .frame(height: 14)
                .opacity(outside ? 0.4 : 1)
            }
            .frame(maxWidth: .infinity, minHeight: 58)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .dynamicTypeSize(...DynamicTypeSize.accessibility1)
        .accessibilityLabel(when.heading(day))
        .accessibilityValue(loaded?.value == nil ? "" : mine.isEmpty ? String(localized: "Nothing planned") : failed ? String(localized: "\(mine.count) posts, one or more didn’t go out") : String(localized: "\(mine.count) posts"))
        .accessibilityAddTraits(chosen ? .isSelected : [])
    }

    @ViewBuilder private var day: some View {
        let mine = posts.filter { when.calendar.isDate($0.date, inSameDayAs: model.calendarDay) }
        Text(when.heading(model.calendarDay)).font(.ui(.title3, .bold)).accessibilityAddTraits(.isHeader)
        if !mine.isEmpty {
            ForEach(mine) { PostLink(post: $0, timeOnly: true) }
        } else if loaded?.value != nil {
            Nothing(title: "Nothing planned", symbol: "calendar") {
                if model.calendarDay >= when.startOfDay(.now) { Button("Write a post") { model.write(on: model.calendarDay) }.buttonStyle(.quiet) }
            }
                .card(padding: 0)
        } else if let problem = loaded?.problem {
            ProblemScreen(problem: problem, retry: load)
        } else {
            Loading(cards: 2)
        }
    }
}
