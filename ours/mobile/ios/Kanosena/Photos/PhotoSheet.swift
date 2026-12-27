import SwiftUI

/// The photos, a word from the owner if they like, and one button. The app
/// and the share sheet show the same one.
struct PhotoSheet: View {
    let desk: PhotoDesk
    let id: UUID
    /// Said above the photos.
    var remark: String?
    /// Said where it isn't on the screen already.
    var business: String?
    let close: () -> Void
    @State private var changing = false
    @State private var leaving = false
    @FocusState private var writing: Bool
    @Environment(\.dynamicTypeSize) private var textSize

    var body: some View {
        if let batch = desk[id] {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    if let words = batch.refusal ?? trouble { Trouble(words: words) }
                    if trouble != nil { Button("Try again") { desk.tryAgain(id) }.buttonStyle(.quiet) }
                    if let question = batch.question {
                        Text(question).font(.ui(.callout, .semibold)).card(fill: .violetSoft)
                    }
                    if let business { Text("For \(business)").font(.ui(.callout, .semibold)) }
                    photos(batch)
                    if desk.slow[id] != nil {
                        VStack(alignment: .leading, spacing: 4) {
                            Text("One photo is taking a while to reach this phone.").font(.ui(.callout))
                            Button("Go on without it") { desk.goOnWithoutSlow(id) }.buttonStyle(.words)
                        }
                        .card()
                    }
                    if desk.setup?.demo == true { ExampleLabel() }
                    if let ask = desk.setup?.about {
                        Field(title: "\(ask.question)", example: "We fit kitchens and bathrooms around Hove", text: Binding { desk.about(of: batch) ?? "" } set: { text in desk.change(id) { $0.about = String(text.prefix(ask.max)) } })
                    }
                    note(batch)
                    if desk.setup != nil { choices(batch) } else if let problem = desk.setupProblem {
                        ProblemBar(problem: problem) { await desk.loadSetup() }
                    } else { Loading(cards: 1) }
                    if textSize.isAccessibilitySize { undoable }
                }
                .padding(Look.edge)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(.cloud)
            .safeAreaInset(edge: .bottom) { if !writing { button(batch) } }
            .navigationTitle(PhotoWords.photos(batch.photos.count))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close", systemImage: "xmark") { if batch.isTyped { leaving = true } else { leave() } }
                }
                ToolbarItemGroup(placement: .keyboard) { Spacer(); Button("Hide the keyboard", systemImage: "keyboard.chevron.compact.down") { writing = false } }
            }
            .confirmationDialog("Throw this away?", isPresented: $leaving, titleVisibility: .visible) {
                Button("Throw away", role: .destructive, action: leave)
                Button("Keep writing", role: .cancel) {}
            } message: { if batch.question == nil { Text("Your photos stay in your photo library.") } else { Text("The post keeps waiting for you.") } }
            .sheet(isPresented: $changing) { PhotoChoices(desk: desk, id: id) }
            .interactiveDismissDisabled()
            // the last photo couldn't be opened, or was taken out
            .onChange(of: batch.photos.isEmpty) { _, empty in if empty, desk.leftOut[id] == nil { leave() } }
        }
    }

    private func leave() {
        desk.throwAway(id)
        close()
    }

    private var trouble: String? {
        // without a connection they simply go later
        guard let problem = desk.troubles[id], problem != .offline else { return nil }
        return problem.words
    }

    private func photos(_ batch: PhotoBatch) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            ScrollView(.horizontal) {
                HStack(spacing: 10) {
                    ForEach(Array(batch.photos.enumerated()), id: \.element.id) { place, photo in
                        PhotoTile(desk: desk, batch: batch, photo: photo)
                            .overlay(alignment: .topTrailing) {
                                if batch.question == nil {
                                    Button { desk.remove(photo.id, from: id) } label: {
                                        Image(systemName: "xmark").font(.system(size: 11, weight: .bold)).foregroundStyle(.white)
                                            .frame(width: 24, height: 24).background(.black.opacity(0.6), in: .circle)
                                            .frame(width: 44, height: 44, alignment: .topTrailing).padding(4).contentShape(.rect)
                                    }
                                    .buttonStyle(.plain)
                                    .accessibilityLabel("Take out photo \(place + 1) of \(batch.photos.count)")
                                }
                            }
                    }
                }
                .padding(.horizontal, Look.edge)
            }
            .scrollIndicators(.hidden)
            .padding(.horizontal, -Look.edge)
            if let remark { Text(remark).font(.ui(.footnote)).foregroundStyle(.muted) }
            if let count = desk.leftOut[id] { Text(PhotoWords.leftOut(count)).font(.ui(.footnote)).foregroundStyle(.problem) }
        }
    }

    private func note(_ batch: PhotoBatch) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Field(title: batch.question == nil ? "Anything to add? You can leave this empty." : "A few words about it", example: "Finished this one on Friday", text: Binding { batch.note } set: { text in desk.change(id) { $0.note = String(text.prefix(desk.setup?.noteMax ?? 500)) } })
                .focused($writing)
        }
    }

    private func choices(_ batch: PhotoBatch) -> some View {
        let chosen = desk.channels(of: batch), channels = desk.setup?.channels.filter { chosen.contains($0.id) } ?? []
        let isAsBefore = batch.replaces != nil && !batch.isChanged
        return VStack(alignment: .leading, spacing: 12) {
            if isAsBefore {
                Text("It goes where your other posts from these photos go.").font(.ui(.callout))
                Button("Change") { changing = true }.buttonStyle(.words).accessibilityHint("Changes the channels and how often")
            } else {
                if channels.isEmpty {
                    Text(desk.setup?.channels.contains { $0.why == nil } == true ? "Choose at least one channel." : "None of your channels can be used for this yet.").font(.ui(.callout, .semibold))
                } else {
                    HStack(spacing: 6) { ForEach(channels.prefix(6)) { KindMark(kind: $0.identifier, name: $0.name, size: 28) } }
                        .accessibilityElement().accessibilityLabel(channels.map { desk.owner?.names[$0.identifier] ?? $0.name }.formatted(.list(type: .and).locale(When.locale)))
                }
                HStack {
                    Text(PhotoWords.often(desk.everyDays(of: batch))).font(.ui(.callout))
                    Spacer(minLength: 8)
                    Button("Change") { changing = true }.buttonStyle(.words).accessibilityHint("Changes the channels and how often")
                }
                if channels.contains(where: { desk.owner?.practice.contains($0.identifier) == true }) { PracticeLabel() }
            }
        }
        .card()
    }

    private var undoable: some View { Text("Nothing goes out before tomorrow, and you can undo it before then.").font(.ui(.footnote)).foregroundStyle(.muted).multilineTextAlignment(.center) }

    private func button(_ batch: PhotoBatch) -> some View {
        let missing = desk.missing(batch)
        return VStack(spacing: 8) {
            Button { desk.press(id) } label: {
                if missing == .photos { Text("Getting your photos ready, \(batch.readied) of \(batch.photos.count)") } else { Text("Create and schedule") }
            }
            .buttonStyle(.main).disabled(missing != nil)
            // the largest text leaves no room for it here
            if !textSize.isAccessibilitySize { undoable }
        }
        .padding(.horizontal, Look.edge).padding(.vertical, 12)
        .frame(maxWidth: .infinity)
        .background(.cloud)
        .overlay(alignment: .top) { Divider().overlay(.line) }
    }
}

/// A server without AI writes examples, and says so.
struct ExampleLabel: View {
    var body: some View {
        Text("Example posts. No AI looked at these photos, and nothing is published.").font(.ui(.footnote, .semibold)).foregroundStyle(.onButter).card(fill: .butter)
    }
}

/// Something went wrong, in the owner's words.
struct Trouble: View {
    let words: String
    var body: some View {
        Label { Text(words).font(.ui(.callout)) } icon: { Image(systemName: "exclamationmark.circle") }
            .foregroundStyle(.problem).card(fill: .problemSoft)
    }
}

private struct Field: View {
    let title: LocalizedStringKey, example: LocalizedStringKey
    @Binding var text: String
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title).font(.ui(.callout, .semibold)).accessibilityHidden(true)
            TextField(example, text: $text, axis: .vertical).font(.ui()).lineLimit(2...6).accessibilityLabel(title)
        }
        .card()
    }
}

/// One photo, from this phone while it is here.
struct PhotoTile: View {
    let desk: PhotoDesk
    let batch: PhotoBatch
    let photo: PhotoBatch.Photo
    var size: CGFloat = 96

    var body: some View {
        RemoteImage(url: address, size: size * 3) { _ in Rectangle().fill(.line).overlay { if photo.file == nil, photo.uploaded == nil { ProgressView() } } }
            .frame(width: size, height: size).clipShape(.rect(cornerRadius: Look.small)).accessibilityHidden(true)
    }

    private var address: URL? {
        // not the original: opening that twice can be too much for the share sheet
        if let file = photo.file { return desk.store.file(file, of: batch.id) }
        return photo.uploaded.flatMap { Site.address(of: $0.path) }
    }
}

/// Where to, how often, and what to do with photos of people.
private struct PhotoChoices: View {
    @Environment(\.dismiss) private var dismiss
    let desk: PhotoDesk
    let id: UUID

    var body: some View {
        NavigationStack {
            ScrollView {
                if let batch = desk[id], let setup = desk.setup {
                    let chosen = desk.channels(of: batch)
                    VStack(alignment: .leading, spacing: 24) {
                        Section("Where") {
                            ForEach(setup.channels) { channel in
                                Toggle(isOn: Binding { chosen.contains(channel.id) } set: { on in desk.change(id) { $0.channels = on ? chosen + [channel.id] : chosen.filter { $0 != channel.id } } }) {
                                    HStack(spacing: 10) {
                                        KindMark(kind: channel.identifier, name: channel.name, size: 28)
                                        VStack(alignment: .leading, spacing: 2) {
                                            Text(channel.name).font(.ui(.callout, .medium))
                                            if let why = channel.why { Text(why).font(.ui(.footnote)).foregroundStyle(.muted) }
                                            if desk.owner?.practice.contains(channel.identifier) == true { PracticeLabel() }
                                        }
                                    }
                                }
                                .disabled(channel.why != nil)
                                .accessibilityLabel([desk.owner?.names[channel.identifier], channel.name].compactMap(\.self).formatted(.list(type: .and, width: .narrow).locale(When.locale)))
                                .accessibilityHint(channel.why ?? "")
                                if channel.id != setup.channels.last?.id { Divider().overlay(.line) }
                            }
                        }
                        Section("How often") {
                            ForEach([1, 2, 7], id: \.self) { days in
                                let isOn = desk.everyDays(of: batch) == days
                                Button { desk.change(id) { $0.everyDays = days } } label: {
                                    HStack {
                                        Text(PhotoWords.often(days)).font(.ui(.callout))
                                        Spacer()
                                        if isOn { Image(systemName: "checkmark").foregroundStyle(.violetText) }
                                    }
                                    .frame(minHeight: 44).contentShape(.rect)
                                }
                                .buttonStyle(.plain).accessibilityAddTraits(isOn ? .isSelected : [])
                                if days != 7 { Divider().overlay(.line) }
                            }
                        }
                        Section("People") {
                            Toggle(isOn: Binding { desk.askPeople(of: batch) } set: { on in desk.change(id) { $0.askPeople = on } }) {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("Ask me first when someone’s face can be seen").font(.ui(.callout, .medium))
                                    Text("We always ask about children.").font(.ui(.footnote)).foregroundStyle(.muted)
                                }
                            }
                        }
                    }
                    .tint(.violet)
                    .padding(Look.edge)
                }
            }
            .background(.cloud)
            .navigationTitle("Change").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
        .font(.ui()).foregroundStyle(.ink)
    }

    private struct Section<Content: View>: View {
        let title: LocalizedStringKey
        @ViewBuilder let content: Content
        init(_ title: LocalizedStringKey, @ViewBuilder content: () -> Content) { self.title = title; self.content = content() }
        var body: some View {
            VStack(alignment: .leading, spacing: 10) {
                Text(title).font(.ui(.headline, .semibold)).accessibilityAddTraits(.isHeader)
                VStack(alignment: .leading, spacing: 10) { content }.card()
            }
        }
    }
}

/// After the button: first the photos go, then the posts are written.
struct PhotoWait<Offer: View>: View {
    /// Nothing once the server has them.
    let batch: PhotoBatch?
    let trouble: Problem?
    let willHear: Bool
    let retry: () -> Void
    var isStopping = false
    /// Takes back what is being written.
    var stop: (() -> Void)?
    @ViewBuilder let offer: Offer

    var body: some View {
        ScrollView {
            VStack(spacing: 16) {
                Image(systemName: symbol).font(.system(size: 40)).foregroundStyle(.violetText).accessibilityHidden(true)
                if let batch {
                    Text("Sending your photos").font(.display(24)).multilineTextAlignment(.center).accessibilityAddTraits(.isHeader)
                    ProgressView(value: Double(batch.sent), total: Double(max(batch.photos.count, 1))) { EmptyView() } currentValueLabel: {
                        Text(PhotoWords.sent(batch)).font(.ui(.callout, .semibold)).foregroundStyle(.ink)
                    }
                    .tint(.violet).frame(maxWidth: 260)
                    .accessibilityElement().accessibilityLabel(PhotoWords.sent(batch))
                    Text(PhotoWords.waiting(trouble)).font(.ui(.callout)).foregroundStyle(.muted).multilineTextAlignment(.center)
                    if let trouble, trouble != .offline { Button("Try again", action: retry).buttonStyle(.quiet) }
                } else {
                    Text("Writing your posts").font(.display(24)).multilineTextAlignment(.center).accessibilityAddTraits(.isHeader)
                    Text(willHear ? "Back to work. We’ll tell you when they’re scheduled." : "Back to work. You’ll find them on Home when they’re ready.")
                        .font(.ui(.callout)).foregroundStyle(.muted).multilineTextAlignment(.center)
                    offer
                    if let stop { Button(isStopping ? "Stopping…" : "Stop, and schedule nothing", action: stop).buttonStyle(.words).disabled(isStopping).padding(.top, 8) }
                }
            }
            .frame(maxWidth: .infinity)
            .padding(.horizontal, 28).padding(.vertical, 60)
        }
        .scrollBounceBehavior(.basedOnSize)
        .background(.cloud)
    }

    private var symbol: String { batch == nil ? "pencil.and.scribble" : trouble == .offline ? "wifi.slash" : "photo.stack" }
}

/// Sentences with a number in them.
enum PhotoWords {
    static func photos(_ count: Int) -> String { count == 1 ? String(localized: "1 photo") : String(localized: "\(count) photos") }
    static func leftOut(_ count: Int) -> String { count == 1 ? String(localized: "1 photo couldn’t be opened, so it’s left out.") : String(localized: "\(count) photos couldn’t be opened, so they’re left out.") }
    static func scheduled(_ count: Int) -> String { count == 1 ? String(localized: "1 post is scheduled") : String(localized: "\(count) posts are scheduled") }
    static func title(_ result: PhotoResult) -> String {
        let scheduled = result.count(.scheduled)
        return scheduled > 0 ? self.scheduled(scheduled) : result.planned.isEmpty ? String(localized: "Nothing is scheduled yet") : String(localized: "Nothing more is scheduled")
    }
    /// The ones that aren't scheduled, each by what became of it.
    static func others(_ result: PhotoResult) -> String? {
        let parts = PhotoResult.Fate.allCases.compactMap { fate -> String? in
            let count = result.count(fate), one = count == 1
            guard count > 0 else { return nil }
            return switch fate {
            case .scheduled: nil
            case .sent: one ? String(localized: "1 went out") : String(localized: "\(count) went out")
            case .failed: one ? String(localized: "1 didn’t go out") : String(localized: "\(count) didn’t go out")
            case .refused: one ? String(localized: "1 couldn’t be scheduled") : String(localized: "\(count) couldn’t be scheduled")
            case .draft: one ? String(localized: "1 is back in drafts") : String(localized: "\(count) are back in drafts")
            case .other: one ? String(localized: "1 to look at in the calendar") : String(localized: "\(count) to look at in the calendar")
            }
        }
        return parts.isEmpty ? nil : parts.joined(separator: ", ")
    }
    static func lost(_ count: Int) -> String { count == 1 ? String(localized: "The photo you chose wasn’t kept, because Kanosena was closed too soon. Choose it again.") : String(localized: "The \(count) photos you chose weren’t kept, because Kanosena was closed too soon. Choose them again.") }
    static func needYou(_ count: Int) -> String { count == 1 ? String(localized: "1 needs you") : String(localized: "\(count) need you") }
    static func gone(_ count: Int) -> String { count == 1 ? String(localized: "1 post had already gone out.") : String(localized: "\(count) posts had already gone out.") }
    static func still(_ count: Int) -> String { count == 1 ? String(localized: "1 post is still on your calendar. Press the button to try again.") : String(localized: "\(count) posts are still on your calendar. Press the button to try again.") }
    static func outcome(_ batch: PhotoSetup.Batch, still: Int = 0) -> String {
        switch batch.state {
        case .writing: return String(localized: "Writing the posts")
        case .failed: return String(localized: "Nothing was scheduled")
        case .undone: return still > 0 ? String(localized: "Not all undone yet") : String(localized: "Undone")
        default:
            let posts = batch.posts ?? 0, needs = batch.needsYou ?? 0
            let parts = [posts == 0 ? nil : posts == 1 ? String(localized: "1 post") : String(localized: "\(posts) posts"), needs == 0 ? nil : needYou(needs)].compactMap(\.self)
            return parts.isEmpty ? String(localized: "Nothing left to schedule") : parts.joined(separator: ", ")
        }
    }
    static func sent(_ batch: PhotoBatch) -> String { String(localized: "\(batch.sent) of \(batch.photos.count)") }

    static func often(_ days: Int) -> String {
        switch days {
        case 1: String(localized: "A post a day, from your next free day")
        case 7: String(localized: "A post a week, from your next free day")
        case 2: String(localized: "A post every 2 days, from your next free day")
        default: String(localized: "A post every \(days) days, from your next free day")
        }
    }

    static func waiting(_ trouble: Problem?) -> String {
        switch trouble {
        case nil: String(localized: "Keep this open for a moment.")
        case .offline: String(localized: "There’s no connection right now. Your photos are safe on this phone, and go by themselves when Kanosena is open and there’s a signal.")
        case .some(let problem): problem.words
        }
    }
}
