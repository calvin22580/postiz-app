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
            } else if let sent {
                switch desk.answers[sent]?.state {
                case .writing: wait(nil)
                case .none: waitingForAnswer(sent)
                case .some: if let result = desk.result(sent) { PhotoOutcome(result: result) { model.photoPage = $0 } }
                }
            } else if case .phone(let id) = page, let batch = desk[id] {
                if batch.press == nil { PhotoSheet(desk: desk, id: id) { dismiss() } } else { wait(batch) }
            }
        }
        .toolbar { if !isPushed, page == .past || sent != nil || isPressed { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } } }
        .navigationBarTitleDisplayMode(.inline)
        .onChange(of: led, initial: true) { if let led { sent = led } }
        // also when it turns out not to be there any more
        .task(id: sent.map { desk.answers[$0] == nil ? $0 : "" }) { if let sent, desk.answers[sent] == nil { await load(sent) } }
        // the share sheet had the same one, and finished it
        .onChange(of: isOver) { _, over in if over { dismiss() } }
    }

    private var isOver: Bool { if case .phone(let id) = page { sent == nil && led == nil && model.photos[id] == nil } else { false } }

    private var batch: PhotoBatch? { if case .phone(let id) = page { model.photos[id] } else { nil } }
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
        }, isStopping: stopping, stop: {
            guard let sent, !stopping else { return }
            stopping = true
            Task { await model.photos.act(sent, "undo"); stopping = false }
        }) {
            if batch == nil, let sent, let remark = model.photos.remarks[sent] { Trouble(words: remark) }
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
    let result: PhotoResult
    let open: (PhotoPage) -> Void
    @State private var undoing = false
    /// The ones being read in full.
    @State private var reading: Set<String> = []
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
        .confirmationDialog("Take them all off your calendar?", isPresented: $undoing, titleVisibility: .visible) {
            Button("Yes, undo all", role: .destructive) { act(result.id, "undo") }
            Button("Keep them", role: .cancel) {}
        } message: {
            if result.goneOut > 0 { Text(PhotoWords.gone(result.goneOut)) }
        }
        .onAppear { model.photos.look(at: result.id) }
        .onChange(of: result.answers.map(\.state)) { model.photos.look(at: result.id) }
        // one of them may have been moved, changed or deleted since
        .task(id: model.changes) { await model.photos.reload(result.id) }
    }

    @ViewBuilder private var posts: some View {
        let planned = result.planned, needs = result.needsYou
        VStack(alignment: .leading, spacing: 4) {
            Text(PhotoWords.title(result)).font(.display(26)).accessibilityAddTraits(.isHeader)
            if let others = PhotoWords.others(result) { Text(others).font(.ui(.callout, .semibold)) }
            if !places(planned.map(\.post)).isEmpty { Text("On \(places(planned.map(\.post)))").font(.ui(.callout)).foregroundStyle(.muted) }
            if !planned.isEmpty, !needs.isEmpty { Text("\(PhotoWords.needYou(needs.count)), at the end.").font(.ui(.callout)).foregroundStyle(.muted) }
        }
        if result.first.demo { ExampleLabel() }
        if !planned.isEmpty || result.writing > 0 {
            VStack(spacing: Look.gap) {
                ForEach(planned) { card($0) }
                ForEach(0..<result.writing, id: \.self) { _ in
                    HStack(spacing: 12) { ProgressView(); Text("Writing the one you told us about").font(.ui(.callout)).frame(maxWidth: .infinity, alignment: .leading) }
                        .card().accessibilityElement(children: .combine)
                }
            }
        }
        ForEach(result.failures) { Trouble(words: $0.reason ?? String(localized: "Something went wrong on our side. Nothing was scheduled.")) }
        if !needs.isEmpty {
            Part(title: "Needs you", count: needs.count) { ForEach(needs) { held($0) } }
        }
        if result.canUndo {
            Button("Undo all") { undoing = true }.buttonStyle(.quiet(wide: true, tint: .problem)).disabled(busy != nil)
        }
    }

    /// The kinds of channel they go to, as the owner knows them.
    private func places(_ posts: [PhotoAnswer.Post]) -> String {
        names(posts.flatMap(\.channels).filter { $0.date != nil })
    }

    private func names(_ channels: [PhotoAnswer.Channel]) -> String {
        var names: [String] = []
        for channel in channels {
            let name = model.kindTitle(channel.identifier)
            if !names.contains(name) { names.append(name) }
        }
        return names.formatted(.list(type: .and).locale(When.locale))
    }

    private func card(_ piece: PhotoResult.Piece) -> some View {
        let isOpen = reading.contains(piece.id), post = piece.post
        return VStack(alignment: .leading, spacing: 12) {
            if isOpen { WholePhotos(photos: post.photos) { looking = $0 } } else { top(post) }
            if isByAI(post) { WrittenByAI() }
            ForEach(post.channels) { channel in
                PhotoChannelRow(channel: channel)
                if isOpen, let words = channel.text, !words.isBlank { Text(PostText.reading(words)).font(.ui(.callout)).textSelection(.enabled) }
            }
            HStack(spacing: 20) {
                Button(isOpen ? "Show less" : "Read it in full") { if isOpen { reading.remove(piece.id) } else { reading.insert(piece.id) } }.buttonStyle(.words)
                if post.isRefused { Button("Try again") { act(piece.batch, "posts/\(post.key)/schedule") }.buttonStyle(.words).disabled(busy != nil) }
            }
        }
        .card()
    }

    /// Examples say what they are above all of them.
    private func isByAI(_ post: PhotoAnswer.Post) -> Bool { !result.first.demo && post.channels.contains { $0.text?.isBlank == false } }

    private func top(_ post: PhotoAnswer.Post) -> some View {
        HStack(alignment: .top, spacing: 12) {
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
            if let words = post.channels.first?.text, !words.isBlank { Text(PostText.reading(words)).font(.ui(.callout)).lineLimit(3).frame(maxWidth: .infinity, alignment: .leading) }
        }
    }

    /// Whole, photos and words: what they say yes to is what goes out.
    private func held(_ piece: PhotoResult.Piece) -> some View {
        let post = piece.post, wordings = post.wordings, isSeen = post.photos.allSatisfy { seen.contains($0.id) }
        return VStack(alignment: .leading, spacing: 12) {
            if let reason = post.held?.reason { Text(reason).font(.ui(.callout, .semibold)) }
            WholePhotos(photos: post.photos, seen: $seen) { looking = $0 }
            ForEach(wordings, id: \.words) { wording in
                VStack(alignment: .leading, spacing: 4) {
                    Text(names(wording.channels)).font(.ui(.footnote, .semibold)).foregroundStyle(.muted)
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
                    if let id = model.photos.begin(again: batch.photos.compactMap(\.uploaded), note: batch.note, as: batch.press, replaces: batch.replaces, question: batch.question) { open(.phone(id)) }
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
        let id = model.photos.begin(again: piece.post.photos, replaces: .init(batch: piece.batch, post: piece.post.key), question: piece.post.held?.reason)
        if let id { open(.phone(id)) }
    }

    private func act(_ batch: String, _ what: String) {
        busy = "\(batch)/\(what)"
        Task {
            await model.photos.act(batch, what)
            busy = nil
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
    let channel: PhotoAnswer.Channel

    var body: some View {
        if let group = channel.group, ![.removed, .unknown].contains(channel.state) {
            NavigationLink(value: PostRef(group: group, postId: channel.postId)) { row(chevron: true) }.buttonStyle(.plain)
        } else { row(chevron: false) }
    }

    private func row(chevron: Bool) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 10) {
                ChannelBadge(kind: channel.identifier, picture: channel.picture, size: 28)
                VStack(alignment: .leading, spacing: 1) {
                    Text(channel.identifier.isEmpty ? channel.name : model.kindTitle(channel.identifier)).font(.ui(.subheadline, .semibold))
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
        case .failed: channel.isRefused ? String(localized: "Not scheduled here. \(channel.problem ?? "")") : String(localized: "Didn’t go out \(when)")
        case .removed: String(localized: "Taken off your calendar")
        case .draft: String(localized: "Back in drafts")
        case .waiting: String(localized: "Waiting for you")
        case .unknown: String(localized: "Open it in the calendar")
        }
    }
}
