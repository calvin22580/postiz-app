import SwiftUI

/// Which batch is open: one on this phone, or one the server has.
enum PhotoPage: Identifiable, Hashable {
    case phone(UUID), server(String)
    /// The last ones, to look at again or undo.
    case past
    var id: Self { self }
}

/// One batch from its photos to its posts.
struct PhotoScreen: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let page: PhotoPage
    /// What the server calls it, once it has it.
    @State private var sent: String?
    @State private var stopping = false
    /// Asked for, and not there.
    @State private var isMissing = false

    /// On top of the list, which has the way back.
    private let isPushed: Bool

    init(page: PhotoPage, isPushed: Bool = false) {
        self.page = page
        self.isPushed = isPushed
        if case .server(let id) = page { _sent = State(initialValue: id) }
    }

    var body: some View {
        let desk = model.photos
        Group {
            if page == .past {
                PhotoPast()
            } else if let shown {
                switch desk.answers[shown]?.state {
                case .writing: wait(nil)
                case .none: waitingForAnswer(shown)
                case .some: if let result = desk.result(shown) { PhotoOutcome(result: result) { model.photoPage = $0 } }
                }
            } else if case .phone(let id) = page, let batch = desk[id] {
                if batch.press == nil { PhotoSheet(desk: desk, id: id, canAdd: true) { dismiss() } } else { wait(batch) }
            }
        }
        .toolbar { if !isPushed, page == .past || sent != nil || isPressed { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } } }
        .navigationBarTitleDisplayMode(.inline)
        .onChange(of: led, initial: true) { if let led { sent = led } }
        // also when it turns out not to be there any more
        .task(id: shown.map { desk.answers[$0] == nil ? $0 : "" }) { if let shown, desk.answers[shown] == nil { await load(shown) } }
        // the share sheet had the same one, and finished it
        .onChange(of: isOver) { _, over in if over { dismiss() } }
    }

    private var isOver: Bool { if case .phone(let id) = page { sent == nil && led == nil && model.photos[id] == nil } else { false } }

    private var batch: PhotoBatch? { if case .phone(let id) = page { model.photos[id] } else { nil } }
    /// A notification can be about an answer: it is shown with its question.
    private var shown: String? { sent.map(model.photos.root) }
    private var isPressed: Bool { batch?.press != nil }
    private var led: String? { if case .phone(let id) = page { model.photos.led[id] } else { nil } }

    private func load(_ id: String) async {
        isMissing = false
        await model.photos.reload(id)
        isMissing = model.photos.answers[id] == nil
    }

    private func waitingForAnswer(_ id: String) -> some View {
        VStack(spacing: 14) {
            if isMissing {
                Trouble(words: String(localized: "We can’t show this just now. Try again in a moment."))
                Button("Try again") { Task { await load(id) } }.buttonStyle(.quiet)
            } else { Loading() }
        }
        .padding(Look.edge).frame(maxHeight: .infinity, alignment: .top).background(.cloud)
    }

    private func wait(_ batch: PhotoBatch?) -> some View {
        let notices = Notifier.shared
        return PhotoWait(batch: batch, trouble: batch.flatMap { model.photos.troubles[$0.id] }, willHear: notices.willHear, retry: {
            if let batch { model.photos.tryAgain(batch.id) }
        }, takeBack: batch.map { batch in { model.photos.takeBack(batch.id) } }, isStopping: stopping, stop: {
            guard let shown, !stopping else { return }
            stopping = true
            Task { await model.photos.act(shown, "undo"); stopping = false }
        }) {
            if batch == nil, let shown, let remark = model.photos.remarks[shown] { Trouble(words: remark) }
            if notices.canOffer { Button("Tell me when they’re ready") { Task { await notices.ask() } }.buttonStyle(.quiet) }
        }
    }
}

/// The last batches the server remembers.
private struct PhotoPast: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        ScrollView {
            VStack(spacing: Look.gap) {
                ForEach(model.photos.past) { batch in
                    NavigationLink(value: PhotoPage.server(batch.id)) {
                        HStack(spacing: 12) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(PhotoWords.photos(batch.photos ?? 0)).font(.ui(.callout, .semibold))
                                Text(PhotoWords.outcome(batch, still: model.photos.result(batch.id)?.still ?? 0)).font(.ui(.footnote)).foregroundStyle(.muted)
                                if let date = batch.startedAt { Text(When().exact(date)).font(.ui(.footnote)).foregroundStyle(.muted) }
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)
                            Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.muted).accessibilityHidden(true)
                        }
                        .card()
                    }
                    .buttonStyle(.plain)
                    .accessibilityElement(children: .combine)
                }
            }
            .padding(Look.edge)
        }
        .background(.cloud)
        .refreshable { await model.photos.refresh() }
        .task { await model.photos.refresh() }
        .navigationTitle("Your last photos")
    }
}

/// What became of the photos, and what still needs the owner.
struct PhotoOutcome: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dynamicTypeSize) private var type
    @Environment(\.scenePhase) private var phase
    let result: PhotoResult
    let open: (PhotoPage) -> Void
    @State private var undoing = false
    /// The ones being read in full.
    @State private var reading: Set<String> = []
    /// Tried once more, and what was left out and is wanted after all.
    @State private var retried: Set<String> = []
    @State private var wanted: Set<String> = []
    @State private var busy: String?
    @State private var looking: PostMedia?
    /// Photos that were on the screen: only then can they be said yes to.
    @State private var seen: Set<String> = []

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                if let problem = model.photos.remarks[result.id] { Trouble(words: problem) }
                switch result.state {
                case .undone: undone
                case .failed: failed
                default: posts
                }
            }
            .padding(Look.edge)
        }
        .background(.cloud)
        .refreshable { await model.photos.reload(result.id) }
        .fullScreenCover(item: $looking) { WholePhoto(photo: $0) }
        .alert(PhotoWords.undo(result).title, isPresented: $undoing) {
            Button(PhotoWords.undo(result).yes, role: .destructive) { act(result.id, "undo") }
            Button("Keep them", role: .cancel) {}
        } message: {
            Text(result.goneOut > 0 ? PhotoWords.gone(result.goneOut) : String(localized: "Nothing from these photos will go out."))
        }
        // what they were asked is no longer what it would do
        .onChange(of: result.canLeaveAll) { undoing = false }
        // not when it only came as the sheet was closing: then Home still has to tell them
        .task(id: result.answers.map(\.state)) {
            do { try await Task.sleep(for: .seconds(1)) } catch { return }
            model.photos.look(at: result.id)
        }
        // one of them may have been moved, changed or deleted since
        .task(id: model.changes) { await model.photos.reload(result.id) }
        .onChange(of: phase) { old, new in if new == .active, old != .active { Task { await model.photos.reload(result.id) } } }
    }

    @ViewBuilder private var posts: some View {
        let planned = result.planned, needs = result.needsYou, unused = result.unused, unsaid = result.unsaid
        let names = names, told = names.told(result)
        let places = names.listed(planned.flatMap(\.post.channels).filter { $0.date != nil && $0.state != .removed })
        VStack(alignment: .leading, spacing: 4) {
            Text(PhotoWords.title(result)).font(.display(26)).accessibilityAddTraits(.isHeader)
            if result.noneYet, result.first.replaces == nil { Text("Nothing is scheduled yet.").font(.ui(.callout)).foregroundStyle(.muted) }
            if let others = PhotoWords.others(result) { Text(others).font(.ui(.callout, .semibold)) }
            if !places.isEmpty { Text("On \(places)").font(.ui(.callout)).foregroundStyle(.muted) }
            if !places.isEmpty { AbroadLine() }
            if !planned.isEmpty, !needs.isEmpty { Text("\(PhotoWords.needYou(needs.count)), at the end.").font(.ui(.callout)).foregroundStyle(.muted) }
        }
        if !unsaid.isEmpty { Trouble(words: PhotoWords.unsaid(unsaid, anyScheduled: result.count(.scheduled) > 0), isCalm: true) }
        if result.first.demo { ExampleLabel() }
        ForEach(told, id: \.why) { Trouble(words: PhotoWords.missed($0.why, by: $0.count), isCalm: true) }
        if !planned.isEmpty || result.writing > 0 {
            VStack(spacing: Look.gap) {
                ForEach(planned) { card($0, names, told: told.map(\.why)) }
                ForEach(0..<result.writing, id: \.self) { _ in
                    HStack(spacing: 12) { ProgressView(); Text("Writing the one you told us about").font(.ui(.callout)).frame(maxWidth: .infinity, alignment: .leading) }
                        .card().accessibilityElement(children: .combine)
                }
            }
        }
        ForEach(result.failures) { Trouble(words: $0.reason ?? String(localized: "Something went wrong on our side. Nothing was scheduled.")) }
        if !needs.isEmpty {
            Part(title: "Needs you", count: needs.count) {
                // the reason several of them share is said once
                ForEach(Array(needs.enumerated()), id: \.element.id) { place, piece in
                    held(piece, names, says: place == 0 || needs[place - 1].post.held?.reason != piece.post.held?.reason)
                }
            }
        }
        if !unused.isEmpty {
            Part(title: "Not used") { ForEach(unused) { if wanted.contains($0.id) { held($0, names, says: true) } else { notUsed($0) } } }
        }
        if result.canLeaveAll || result.canUndo {
            Button(PhotoWords.undo(result).button) { undoing = true }.buttonStyle(.quiet(wide: true, tint: .problem)).disabled(busy != nil)
        }
    }

    private var names: Names { model.photos.names(also: result.answers.flatMap(\.posts).flatMap(\.channels)) }

    private func card(_ piece: PhotoResult.Piece, _ names: Names, told: [String]) -> some View {
        let isOpen = reading.contains(piece.id), post = piece.post, isRetried = retried.contains(piece.id)
        // what is said above all of them isn't said again, unless it was tried once more
        let missed = names.missed(post).filter { isRetried || !told.contains($0) }
        return VStack(alignment: .leading, spacing: 12) {
            if isOpen { WholePhotos(photos: post.photos) { looking = $0 } } else { top(post) }
            if isByAI(post) { WrittenByAI() }
            ForEach(post.channels) { channel in
                PhotoChannelRow(channel: channel, name: names.of(channel))
                if isOpen, let words = channel.text, !words.isBlank { Text(PostText.reading(words)).font(.ui(.callout)).textSelection(.enabled) }
            }
            ForEach(missed, id: \.self) { Text(isRetried ? PhotoWords.stillNotScheduled($0) : PhotoWords.notScheduled($0)).font(.ui(.callout)) }
            // under each other where there is no room
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 20) { actions(piece, names, isOpen) }
                VStack(alignment: .leading, spacing: 12) { actions(piece, names, isOpen) }
            }
        }
        .card()
    }

    @ViewBuilder private func actions(_ piece: PhotoResult.Piece, _ names: Names, _ isOpen: Bool) -> some View {
        let post = piece.post
        Button(isOpen ? String(localized: "Show less") : names.more(post)) { if isOpen { reading.remove(piece.id) } else { reading.insert(piece.id) } }.buttonStyle(.words)
        if !post.toRetry.isEmpty {
            Button(PhotoWords.tryAgain(on: names.of(post.toRetry))) {
                retried.remove(piece.id)
                act(piece.batch, "posts/\(post.key)/schedule") { retried.insert(piece.id) }
            }
            .buttonStyle(.words).disabled(busy != nil)
        }
    }

    /// Left out for a reason that needs no answer.
    private func notUsed(_ piece: PhotoResult.Piece) -> some View {
        beside {
            small(piece.post)
            VStack(alignment: .leading, spacing: 4) {
                Text(piece.post.held?.reason ?? "").font(.ui(.callout))
                Button("Use it anyway") { wanted.insert(piece.id) }.buttonStyle(.words)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .card()
    }

    /// Examples say what they are above all of them.
    private func isByAI(_ post: PhotoAnswer.Post) -> Bool { !result.first.demo && post.channels.contains { $0.text?.isBlank == false } }

    private func top(_ post: PhotoAnswer.Post) -> some View {
        beside {
            small(post)
            if let words = post.channels.first?.text, !words.isBlank { Text(PostText.reading(words)).font(.ui(.callout)).lineLimit(3).frame(maxWidth: .infinity, alignment: .leading) }
        }
    }

    /// A small photo and what is said about it: above each other when the
    /// text is so large that little of it fits on a line.
    private var beside: AnyLayout {
        type.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 12)) : AnyLayout(HStackLayout(alignment: .top, spacing: 12))
    }

    /// The first of its photos, and how many more there are.
    @ViewBuilder private func small(_ post: PhotoAnswer.Post) -> some View {
        if let photo = post.photos.first {
            RemoteImage(url: Site.address(of: photo.path), size: 240) { _ in Rectangle().fill(.line) }
                .frame(width: 72, height: 72).clipShape(.rect(cornerRadius: Look.small))
                .overlay(alignment: .bottomTrailing) {
                    if post.photos.count > 1 {
                        Text("+\(post.photos.count - 1)").font(.ui(.caption, .bold)).foregroundStyle(.white)
                            .padding(.horizontal, 6).padding(.vertical, 2).background(.black.opacity(0.6), in: .capsule).padding(4)
                            .dynamicTypeSize(...DynamicTypeSize.xLarge)
                    }
                }
                .accessibilityLabel(PhotoWords.photos(post.photos.count))
        }
    }

    /// Whole, photos and words: what they say yes to is what goes out.
    private func held(_ piece: PhotoResult.Piece, _ names: Names, says: Bool) -> some View {
        let post = piece.post, wordings = post.wordings, isSeen = post.photos.allSatisfy { seen.contains($0.id) }
        return VStack(alignment: .leading, spacing: 12) {
            if says, let reason = post.held?.reason { Text(reason).font(.ui(.callout, .semibold)) }
            WholePhotos(photos: post.photos, seen: $seen) { looking = $0 }
            ForEach(wordings, id: \.words) { wording in
                VStack(alignment: .leading, spacing: 4) {
                    Text(PhotoWords.listed(names.of(wording.channels))).font(.ui(.footnote, .semibold)).foregroundStyle(.muted)
                    Text(PostText.reading(wording.words)).font(.ui(.callout)).textSelection(.enabled)
                }
            }
            if isByAI(post) { WrittenByAI() }
            if post.held?.question == true {
                Button("Add a few words") { again(piece) }.buttonStyle(.main)
            } else {
                Button("Schedule") { act(piece.batch, "posts/\(post.key)/schedule") }
                    .buttonStyle(.main(busy: busy == "\(piece.batch)/posts/\(post.key)/schedule")).disabled(!isSeen)
                if !isSeen { Text("You can schedule it once you’ve seen its photos.").font(.ui(.footnote)).foregroundStyle(.muted) }
            }
            Button("Leave it out") { act(piece.batch, "posts/\(post.key)/leave") }.buttonStyle(.quiet(wide: true))
        }
        .disabled(busy != nil)
        .card()
    }

    private var failed: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("That didn’t work").font(.display(24)).accessibilityAddTraits(.isHeader)
            Text(result.first.reason ?? String(localized: "Something went wrong on our side. Nothing was scheduled.")).font(.ui(.callout))
            if let batch = model.photos.batch(of: result.id) {
                Button("Try again") {
                    if let id = model.photos.begin(again: batch.photos.compactMap(\.uploaded), note: batch.note, as: batch.press, replaces: batch.replaces, question: batch.question, isOptional: batch.isOptional == true) { open(.phone(id)) }
                }
                .buttonStyle(.main)
            }
        }
        .card()
    }

    private var undone: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(result.still > 0 ? "Not all undone yet" : "Undone").font(.display(24)).accessibilityAddTraits(.isHeader)
            if result.still > 0 {
                Text(PhotoWords.still(result.still)).font(.ui(.callout))
                Button("Undo all") { act(result.id, "undo") }.buttonStyle(.main(busy: busy != nil)).disabled(busy != nil).padding(.top, 8)
            } else if let gone = result.first.gone, gone > 0 { Text(PhotoWords.gone(gone) + " " + String(localized: "The rest are off your calendar.")).font(.ui(.callout)) } else { Text("Nothing from these photos will go out.").font(.ui(.callout)) }
        }
        .card()
    }

    private func again(_ piece: PhotoResult.Piece) {
        let id = model.photos.begin(again: piece.post.photos, replaces: .init(batch: piece.batch, post: piece.post.key), question: piece.post.held?.reason, isOptional: piece.post.held?.unused == true)
        if let id { open(.phone(id)) }
    }

    private func act(_ batch: String, _ what: String, then: @escaping () -> Void = {}) {
        busy = "\(batch)/\(what)"
        Task {
            await model.photos.act(batch, what)
            busy = nil
            then()
        }
    }
}

/// Nobody should have to guess who wrote it.
private struct WrittenByAI: View {
    var body: some View { Text("Written by AI").font(.ui(.footnote)).foregroundStyle(.muted) }
}

/// Where one of them goes, and when.
private struct PhotoChannelRow: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dynamicTypeSize) private var type
    let channel: PhotoAnswer.Channel, name: String

    var body: some View {
        if let group = channel.group, ![.removed, .unknown].contains(channel.state) {
            NavigationLink(value: PostRef(group: group, postId: channel.postId)) { row(chevron: true) }.buttonStyle(.plain)
        } else { row(chevron: false) }
    }

    private func row(chevron: Bool) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: type.isAccessibilitySize ? .top : .center, spacing: 10) {
                ChannelBadge(kind: channel.identifier, picture: channel.picture, size: 28)
                VStack(alignment: .leading, spacing: 1) {
                    Text(name).font(.ui(.subheadline, .semibold))
                    Text(line).font(.ui(.footnote, .medium)).foregroundStyle(channel.state == .failed ? .problem : .muted)
                }
                Spacer(minLength: 0)
                if chevron { Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.muted).accessibilityHidden(true) }
            }
            if model.isPractice(channel.identifier) { PracticeLabel() }
        }
        .frame(minHeight: 44).contentShape(.rect)
        .accessibilityElement(children: .combine)
    }

    private var line: String {
        let when = channel.date.map { When().near($0) } ?? ""
        return switch channel.state {
        case .scheduled: String(localized: "Goes out \(when)")
        case .sent: String(localized: "Went out \(when)")
        // why is said below, together with where it can be tried again
        case .failed: channel.isRefused ? String(localized: "Not scheduled here") : String(localized: "Didn’t go out \(when)")
        case .removed: String(localized: "Taken off your calendar")
        case .draft: String(localized: "Back in drafts")
        case .waiting: String(localized: "Waiting for you")
        case .unknown: String(localized: "Open it in the calendar")
        }
    }
}
