import SwiftUI

/// Before a post that didn't go out is sent once more. It is also marked so
/// when the platform's answer was lost, and nothing on the way stops a second one.
enum Again {
    static func check(_ name: String) -> String { String(localized: "Check it isn’t on \(name) already. If it is, this posts it twice.") }
    static func words(_ reason: String?, _ name: String) -> String {
        [reason.flatMap { $0.isBlank ? nil : $0 }, check(name)].compactMap(\.self).joined(separator: "\n\n")
    }
}

struct MoveSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let post: Moveable
    @State private var date: Date
    @State private var busy = false
    @State private var problem: String?
    /// Someone else changed it: what is behind this sheet is newer than what they chose a time for.
    @State private var isChanged = false
    /// The calendar loses its month when this changes under it.
    @State private var start = Date.now

    init(post: Moveable) {
        self.post = post
        _date = State(initialValue: post.date > .now ? post.date : Self.nextHour)
    }

    static var nextHour: Date { Date(timeIntervalSinceReferenceDate: (Date.now.timeIntervalSinceReferenceDate / 3600).rounded(.down) * 3600 + 3600) }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 16) {
                    DatePicker("Day and time", selection: $date, in: start..., displayedComponents: [.date, .hourAndMinute])
                        .datePickerStyle(.graphical).tint(.violet)
                        .environment(\.calendar, When().calendar).environment(\.timeZone, When().zone)
                        .card(padding: 8)
                    AbroadLine()
                    if post.state == .failed {
                        VStack(alignment: .leading, spacing: 6) {
                            Text("It will go out at the new time.")
                            Text(Again.check(model.kindName(post.kind)))
                        }
                        .font(.ui(.callout)).foregroundStyle(.ink).frame(maxWidth: .infinity, alignment: .leading)
                    }
                    if let problem {
                        Label(problem, systemImage: "exclamationmark.circle").font(.ui(.callout, .medium)).foregroundStyle(.problem)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
                .padding(Look.edge)
            }
            .background(.cloud)
            .safeAreaInset(edge: .bottom) {
                Group {
                    if isChanged {
                        Button("Look at it first") { dismiss() }.buttonStyle(.main)
                    } else {
                        Button { Task { await move() } } label: { date == post.date ? Text("Choose another day or time") : Text("Move to \(When().exact(date))") }
                            .buttonStyle(.main(busy: busy)).disabled(busy || date == post.date)
                    }
                }
                .padding(Look.edge).background(.cloud)
            }
            .navigationTitle(post.state == .failed ? "Choose a new time" : "Move post")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
        }
        .interactiveDismissDisabled(busy)
    }

    private func move() async {
        // a time that has passed would send it at once
        guard date > .now else { problem = String(localized: "That time has passed. Choose a later one."); return }
        busy = true
        problem = nil
        let api = model.api
        do {
            try await api.move(post, to: date)
            model.say(String(localized: "Moved to \(When().exact(date))"))
            var now = PostSummary(
                post.id, group: post.group, content: post.content, date: date, state: post.state == .draft ? .draft : .scheduled,
                writtenBy: nil, channel: model.summary(ofChannel: post.channelId, kind: post.kind)
            )
            var whole = post.whole
            whole?.date = now.date
            whole?.state = now.state
            now.whole = whole
            model.changed(Settled(id: post.id, post: now), for: api.business)
            dismiss()
        } catch {
            let found = Problem(error)
            if case .refused(_, 409) = found { isChanged = true }
            problem = switch found {
            case .refused(let words, _): words
            case .offline: String(localized: "We couldn’t confirm it moved. Check your connection, then look at the calendar before you try again.")
            case let other: other.words
            }
            // someone else may have changed it: show what's there now behind this sheet
            model.changed()
        }
        busy = false
    }
}
