import PhotosUI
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
    /// The share sheet has the photos that were shared, and no others.
    var canAdd = false
    let close: () -> Void
    @State private var adding = false
    @State private var picks: [PhotosPickerItem] = []
    @State private var changing = false
    @State private var leaving = false
    @FocusState private var writing: Part?
    private enum Part { case about, note }
    @Environment(\.dynamicTypeSize) private var textSize

    var body: some View {
        if let batch = desk[id] {
            // nothing chosen works, and only they can say where to instead
            let isNowhere = desk.missing(batch) == .channels && desk.setup?.channels.contains { $0.why == nil } == true
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    if batch.photos.isEmpty { Trouble(words: PhotoWords.noneOpened) } else { asked(batch) }
                }
                .padding(Look.edge)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(.cloud)
            .safeAreaInset(edge: .bottom, spacing: 0) { if batch.photos.isEmpty { again } else { button(batch) } }
            .navigationTitle(batch.photos.isEmpty ? "" : PhotoWords.photos(batch.photos.count))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close", systemImage: "xmark") { close(batch) }
                }
            }
            .alert("Throw this away?", isPresented: $leaving) {
                Button("Throw away", role: .destructive, action: leave)
                Button("Keep writing", role: .cancel) {}
            } message: { if batch.before != nil { Text(PhotoWords.mayStand) } else if batch.question == nil { Text("Your photos stay in your photo library.") } else { Text("The post keeps waiting for you.") } }
            .sheet(isPresented: $changing) { PhotoChoices(desk: desk, id: id) }
            .interactiveDismissDisabled()
            .onChange(of: isNowhere, initial: true) { if isNowhere { changing = true } }
            // the last photo couldn't be opened, or was taken out
            .onChange(of: batch.photos.isEmpty) { _, empty in if empty, desk.leftOut[id] == nil { leave() } }
        }
    }

    @ViewBuilder private func asked(_ batch: PhotoBatch) -> some View {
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
                Button("Go on without it") { without(batch) { desk.goOnWithoutSlow(id) } }.buttonStyle(.words)
            }
            .card()
        }
        if desk.setup?.demo == true { ExampleLabel() }
        if let ask = desk.setup?.about {
            Field(title: "\(ask.question)", example: "We fit kitchens and bathrooms around Hove", text: Binding { desk.about(of: batch) ?? "" } set: { text in desk.change(id) { $0.about = String(text.prefix(ask.max)) } })
                .focused($writing, equals: .about)
        }
        note(batch)
        if desk.setup != nil { choices(batch) } else if let problem = desk.setupProblem {
            ProblemBar(problem: problem) { await desk.loadSetup() }
        } else { Loading(cards: 1) }
        if textSize.isAccessibilitySize { afterwards(batch) }
    }

    private func close(_ batch: PhotoBatch) {
        if batch.isTyped || batch.before != nil { leaving = true } else { leave() }
    }

    /// Without its last photo there is nothing left: that is closing it, and
    /// asked first where closing is. "Keep writing" keeps the photo.
    private func without(_ batch: PhotoBatch, _ remove: () -> Void) {
        if batch.photos.count > 1 { remove() } else { close(batch) }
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
                                    Button { without(batch) { desk.remove(photo.id, from: id) } } label: {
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
            if canAdd, desk.room(in: batch) > 0 {
                Button("Add more photos") { adding = true }.buttonStyle(.words)
                    .photosPicker(isPresented: $adding, selection: $picks, maxSelectionCount: desk.room(in: batch), selectionBehavior: .ordered, matching: .images, preferredItemEncoding: .current)
                    .onChange(of: picks) { _, items in
                        guard !items.isEmpty else { return }
                        picks = []
                        desk.add(items.map { item in { try await item.loadTransferable(type: PickedFile.self)?.url } }, to: id)
                    }
            }
            if let remark { Text(remark).font(.ui(.footnote)).foregroundStyle(.muted) }
            if let count = desk.leftOut[id] { Text(PhotoWords.leftOut(count)).font(.ui(.footnote)).foregroundStyle(.problem) }
        }
    }

    private func note(_ batch: PhotoBatch) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Field(title: batch.question == nil ? "Anything to add? You can leave this empty." : batch.isOptional == true ? "A few words about it. You can leave this empty." : "A few words about it", example: "Finished this one on Friday", text: Binding { batch.note } set: { text in desk.change(id) { $0.note = String(text.prefix(desk.setup?.noteMax ?? 500)) } })
                .focused($writing, equals: .note)
        }
    }

    /// Where to and how often, in one line each.
    @ViewBuilder private func choices(_ batch: PhotoBatch) -> some View {
        // an answer goes where the first ones went
        if batch.replaces != nil { Text("It goes where your other posts from these photos go.").font(.ui(.callout)) } else {
            let channels = desk.places(of: batch).filter { $0.why == nil }, off = desk.places(of: batch).filter { $0.why != nil }, names = desk.names()
            VStack(alignment: .leading, spacing: 12) {
                if channels.isEmpty {
                    Text(desk.setup?.channels.contains { $0.why == nil } == true ? "Choose where these go" : "None of your channels can be used for this yet.").font(.ui(.callout, .semibold))
                } else {
                    Text("On \(names.listed(channels))").font(.ui(.callout, .semibold))
                    HStack(spacing: 6) { ForEach(channels.prefix(6)) { KindMark(kind: $0.identifier, name: $0.name, size: 28) } }.accessibilityHidden(true)
                }
                Text(PhotoWords.often(desk.everyDays(of: batch), from: desk.from(batch), askAll: desk.askAll(of: batch) == true)).font(.ui(.callout))
                if channels.contains(where: { desk.owner?.practice.contains($0.identifier) == true }) { PracticeLabel() }
                ForEach(off) { Trouble(words: PhotoWords.wontGo(names.label($0), $0.why ?? ""), isCalm: true) }
                Button("Change") { changing = true }.buttonStyle(.words).accessibilityHint("Changes the channels and how often")
            }
            .card()
        }
    }

    private func afterwards(_ batch: PhotoBatch) -> some View {
        Text(PhotoWords.afterwards(isAnswer: batch.replaces != nil, askAll: desk.askAll(of: batch) == true)).font(.ui(.footnote)).foregroundStyle(.muted).multilineTextAlignment(.center)
    }

    /// Not one of them could be opened: there is nothing to go on with.
    private var again: some View {
        Button("Close", action: leave).buttonStyle(.main)
            .padding(.horizontal, Look.edge).padding(.vertical, 12)
            .frame(maxWidth: .infinity).background(.cloud)
    }

    private func button(_ batch: PhotoBatch) -> some View {
        let missing = desk.missing(batch)
        return VStack(spacing: 8) {
            HStack(spacing: 10) {
                if writing != nil {
                    Button("Hide the keyboard", systemImage: "keyboard.chevron.compact.down") { writing = nil }.labelStyle(.iconOnly).buttonStyle(.quiet)
                }
                // the largest text and the keyboard together leave room for one of them
                if writing == nil || !textSize.isAccessibilitySize {
                    Button {
                        // a question they have to answer first: straight to it
                        switch missing {
                        case .about: writing = .about
                        case .words: writing = .note
                        default: desk.press(id)
                        }
                    } label: {
                        if missing == .photos { Text("Getting your photos ready, \(batch.readied) of \(batch.photos.count)") } else {
                            Text(PhotoWords.create(isAnswer: batch.replaces != nil, askAll: desk.askAll(of: batch) == true))
                        }
                    }
                    .buttonStyle(.main).disabled(missing != nil && missing != .about && missing != .words)
                }
            }
            // the largest text and the keyboard leave no room for it here
            if !textSize.isAccessibilitySize, writing == nil { afterwards(batch) }
        }
        .padding(.horizontal, Look.edge).padding(.vertical, 12)
        .frame(maxWidth: .infinity)
        .background(.cloud)
        .overlay(alignment: .top) { Divider().overlay(.line) }
    }
}

extension PhotoDesk {
    /// What the channels are called. `also` has some that may be gone from the business.
    func names(also: [any Spot] = []) -> Names { Names(kinds: owner?.names ?? [:], all: (setup?.channels ?? []) + also) }
}

/// A server without AI writes examples, and says so.
struct ExampleLabel: View {
    var body: some View {
        Text("Example posts. No AI looked at these photos, and nothing is published.").font(.ui(.footnote, .semibold)).foregroundStyle(.onButter).card(fill: .butter)
    }
}

/// Something went wrong, in the owner's words. A calm one is only to know.
struct Trouble: View {
    let words: String
    var isCalm = false
    var body: some View {
        Label { Text(words).font(.ui(.callout)) } icon: { Image(systemName: "exclamationmark.circle") }
            .foregroundStyle(isCalm ? Color.ink : .problem).card(fill: isCalm ? .violetSoft : .problemSoft)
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
        RemoteImage(url: address, size: size * 3) { _ in Rectangle().fill(.line).overlay { if photo.file == nil, photo.uploaded == nil, desk.troubles[batch.id] != .full { ProgressView() } } }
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
                                // one that stopped working can still be taken off
                                .disabled(channel.why != nil && !chosen.contains(channel.id))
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
                                        Text(PhotoWords.pace(days)).font(.ui(.callout))
                                        Spacer()
                                        if isOn { Image(systemName: "checkmark").foregroundStyle(.violetText) }
                                    }
                                    .frame(minHeight: 44).contentShape(.rect)
                                }
                                .buttonStyle(.plain).accessibilityAddTraits(isOn ? .isSelected : [])
                                if days != 7 { Divider().overlay(.line) }
                            }
                        }
                        if let all = desk.askAll(of: batch) {
                            Section("Your yes") {
                                Toggle(isOn: Binding { all } set: { on in desk.change(id) { $0.askAll = on } }) {
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text("Ask me before every post").font(.ui(.callout, .medium))
                                        Text("Nothing is scheduled until you’ve read it and pressed Schedule.").font(.ui(.footnote)).foregroundStyle(.muted)
                                    }
                                }
                            }
                        }
                        if desk.askAll(of: batch) != true { Section("People") {
                            Toggle(isOn: Binding { desk.askPeople(of: batch) } set: { on in desk.change(id) { $0.askPeople = on } }) {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("Ask me first when someone’s face can be seen").font(.ui(.callout, .medium))
                                    Text("We always ask about children.").font(.ui(.footnote)).foregroundStyle(.muted)
                                }
                            }
                        } }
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
    /// Back to the photos, to change something first.
    var takeBack: (() -> Void)?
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
                    if trouble != nil, let takeBack { Button("Change something", action: takeBack).buttonStyle(.words) }
                } else {
                    Text("Writing your posts").font(.display(24)).multilineTextAlignment(.center).accessibilityAddTraits(.isHeader)
                    Text(willHear ? "Back to work. We’ll tell you when they’re ready." : "Back to work. You’ll find them on Home when they’re ready.")
                        .font(.ui(.callout)).foregroundStyle(.muted).multilineTextAlignment(.center)
                    offer
                    if let stop { Button(isStopping ? "Stopping…" : "Stop, and schedule nothing", action: stop).buttonStyle(.words).disabled(isStopping).multilineTextAlignment(.center).padding(.top, 8) }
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
    static var mayStand: String { String(localized: "If your first try did reach us, its posts still stand: see “Your last photos”.") }
    static var noneOpened: String { String(localized: "We couldn’t open any of these photos. Close this and choose them again.") }
    static func scheduled(_ count: Int) -> String { count == 1 ? String(localized: "1 post is scheduled") : String(localized: "\(count) posts are scheduled") }
    static func title(_ result: PhotoResult) -> String {
        let scheduled = result.count(.scheduled)
        if scheduled > 0 { return self.scheduled(scheduled) }
        if result.goneOut > 0 { return result.goneOut == 1 ? String(localized: "1 post has gone out") : String(localized: "\(result.goneOut) posts have gone out") }
        if !result.agreed.isEmpty { return String(localized: "Nothing is scheduled now") }
        if result.first.replaces != nil { return String(localized: "This one isn’t scheduled yet") }
        return result.needsYou.isEmpty ? String(localized: "Nothing is scheduled yet") : asks(result)
    }
    /// What the owner is asked for: words, or for some of them only a yes.
    static func asks(_ result: PhotoResult) -> String {
        let asked = result.needsYou, count = asked.count
        if asked.allSatisfy({ $0.post.held?.question == true }) { return count == 1 ? String(localized: "1 post needs a quick answer") : String(localized: "\(count) posts need a quick answer") }
        return count == 1 ? String(localized: "1 post needs a quick look") : String(localized: "\(count) posts need a quick look")
    }
    /// The ones that aren't scheduled, each by what became of it.
    static func others(_ result: PhotoResult) -> String? {
        let parts = PhotoResult.Fate.allCases.compactMap { fate -> String? in
            let count = result.count(fate), one = count == 1
            guard count > 0 else { return nil }
            return switch fate {
            case .scheduled: nil
            // the title says it
            case .sent: result.count(.scheduled) == 0 ? nil : one ? String(localized: "1 went out") : String(localized: "\(count) went out")
            case .failed: one ? String(localized: "1 didn’t go out") : String(localized: "\(count) didn’t go out")
            case .refused: one ? String(localized: "1 couldn’t be scheduled") : String(localized: "\(count) couldn’t be scheduled")
            case .draft: one ? String(localized: "1 is back in drafts") : String(localized: "\(count) are back in drafts")
            case .other: one ? String(localized: "1 to look at in the calendar") : String(localized: "\(count) to look at in the calendar")
            }
        }
        return parts.isEmpty ? nil : parts.joined(separator: ", ")
    }
    static func lost(_ count: Int) -> String { count == 1 ? String(localized: "The photo you chose wasn’t kept, because Kanosena was closed too soon. Choose it again.") : String(localized: "The \(count) photos you chose weren’t kept, because Kanosena was closed too soon. Choose them again.") }
    /// The button that takes all of it back, what is asked first, and the yes.
    static func undo(_ result: PhotoResult) -> (button: String, title: String, yes: String) {
        if result.canLeaveAll { return (String(localized: "Leave them all out"), String(localized: "Leave out all of these?"), String(localized: "Yes, leave them out")) }
        return (String(localized: "Undo all"), String(localized: "Take them all off your calendar?"), String(localized: "Yes, undo all"))
    }
    static var changedMeanwhile: String { String(localized: "This changed since you opened it, so nothing was left out. Look at it again first.") }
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

    static func pace(_ days: Int) -> String {
        switch days {
        case 1: String(localized: "A post a day")
        case 2: String(localized: "A post every other day")
        case 7: String(localized: "A post a week")
        default: String(localized: "A post every \(days) days")
        }
    }
    static func often(_ days: Int, from: Date?, askAll: Bool) -> String {
        let pace = pace(days), day = from.map { When().dayAndMonth($0) } ?? String(localized: "your next free day")
        return askAll ? String(localized: "\(pace), from \(day), once you’ve said yes to each") : String(localized: "\(pace), from \(day)")
    }
    static func wontGo(_ name: String, _ why: String) -> String { String(localized: "These posts won’t go to \(name). \(ServerWords.full(why))") }
    static func create(isAnswer: Bool, askAll: Bool) -> String {
        isAnswer ? String(localized: "Write my post") : askAll ? String(localized: "Create my posts") : String(localized: "Create and schedule")
    }
    static func afterwards(isAnswer: Bool, askAll: Bool) -> String {
        if isAnswer { return String(localized: "You’ll read it before it is scheduled.") }
        return askAll ? String(localized: "You’ll read every post before it is scheduled.") : String(localized: "Nothing goes out before tomorrow, and you can undo it before then.")
    }
    static func last(_ waiting: Int) -> String {
        waiting == 0 ? String(localized: "Your last photos") : String(localized: "Your last photos: \(needYou(waiting))")
    }

    static func listed(_ names: [String]) -> String { names.formatted(.list(type: .and).locale(When.locale)) }
    static func channels(_ count: Int) -> String { count == 1 ? String(localized: "1 channel") : String(localized: "\(count) channels") }
    /// Goes on after "Not scheduled" and the like.
    static func place(_ names: [String], why: String) -> String {
        why.isEmpty ? String(localized: "on \(listed(names)).") : String(localized: "on \(listed(names)). \(ServerWords.full(why))")
    }
    static func missed(_ place: String, by count: Int) -> String { count == 1 ? String(localized: "1 post isn’t scheduled \(place)") : String(localized: "\(count) posts aren’t scheduled \(place)") }
    static func notScheduled(_ place: String) -> String { String(localized: "Not scheduled \(place)") }
    static func stillNotScheduled(_ place: String) -> String { String(localized: "Still not scheduled \(place)") }
    static func tryAgain(on places: [String]) -> String { String(localized: "Try \(listed(places)) again") }
    /// With long names there is no room for them on a button.
    static func read(for places: [String]) -> String {
        let named = String(localized: "Read the words for \(listed(places))")
        return named.count > 45 ? String(localized: "Read the words for each") : named
    }
    /// What was in their note and is in none of the posts.
    static func unsaid(_ words: [String], anyScheduled: Bool) -> String {
        // "2 pm" stays on one line
        let either = words.map { "“\($0.replacing(" ", with: "\u{a0}"))”" }.formatted(.list(type: .or).locale(When.locale))
        return anyScheduled ? String(localized: "None of these posts mentions \(either), which was in your note. If one should, change it in your calendar.")
            : String(localized: "None of these posts mentions \(either), which was in your note. If one should, you can change it in your calendar once it’s scheduled.")
    }

    static func waiting(_ trouble: Problem?) -> String {
        switch trouble {
        case nil: String(localized: "Keep this open for a moment.")
        case .offline: String(localized: "There’s no connection right now. Your photos are safe on this phone, and go by themselves when Kanosena is open and there’s a signal.")
        case .some(let problem): problem.words
        }
    }
}
