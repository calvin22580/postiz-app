import SwiftUI

/// Which batch is open: one on this phone, or one the server has.
enum PhotoPage: Identifiable, Hashable {
    case phone(UUID), server(String)
    var id: Self { self }
}

/// One batch from its photos to its posts.
struct PhotoScreen: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let page: PhotoPage
    /// What the server calls it, once it has it.
    @State private var sent: String?

    init(page: PhotoPage) {
        self.page = page
        if case .server(let id) = page { _sent = State(initialValue: id) }
    }

    var body: some View {
        let desk = model.photos
        Group {
            if let sent {
                switch desk.answers[sent]?.state {
                case .writing: wait(nil)
                case .none: Loading().padding(Look.edge).frame(maxHeight: .infinity, alignment: .top).background(.cloud)
                case .some: PhotoResult(answer: desk.answers[sent]!) { model.photoPage = $0 }
                }
            } else if case .phone(let id) = page, let batch = desk[id] {
                if batch.press == nil { PhotoSheet(desk: desk, id: id) { dismiss() } } else { wait(batch) }
            }
        }
        .toolbar { if sent != nil || isPressed { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } } }
        .navigationBarTitleDisplayMode(.inline)
        .onChange(of: landed, initial: true) { move() }
        .task(id: sent) { if let sent, desk.answers[sent] == nil { await desk.reload(sent) } }
    }

    private var batch: PhotoBatch? { if case .phone(let id) = page { model.photos[id] } else { nil } }
    private var isPressed: Bool { batch?.press != nil }
    private var landed: Bool { batch?.landed == true }
    private func move() { if landed { sent = batch?.press?.id } }

    private func wait(_ batch: PhotoBatch?) -> some View {
        let notices = Notifier.shared
        return PhotoWait(batch: batch, trouble: batch.flatMap { model.photos.troubles[$0.id] }, willHear: notices.willHear) {
            if let batch { model.photos.tryAgain(batch.id) }
        } offer: {
            if notices.canOffer { Button("Tell me when they’re ready") { Task { await notices.ask() } }.buttonStyle(.quiet) }
        }
    }
}

/// What became of the photos, and what still needs the owner.
struct PhotoResult: View {
    @Environment(AppModel.self) private var model
    let answer: PhotoAnswer
    let open: (PhotoPage) -> Void
    @State private var undoing = false
    @State private var busy: String?
    @State private var problem: String?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                if let problem { Trouble(words: problem) }
                switch answer.state {
                case .undone: undone
                case .failed: failed
                default: posts
                }
            }
            .padding(Look.edge)
        }
        .background(.cloud)
        .refreshable { await model.photos.reload(answer.id) }
        .confirmationDialog("Undo all of them?", isPresented: $undoing, titleVisibility: .visible) {
            Button("Undo all", role: .destructive) { act("undo") }
            Button("Keep them", role: .cancel) {}
        } message: {
            Text(answer.goneOut == 0 ? String(localized: "They come off your calendar and won’t go out.") : String(localized: "The rest come off your calendar.") + " " + PhotoWords.gone(answer.goneOut))
        }
        .onAppear { model.photos.look(at: answer.id) }
        .onChange(of: answer.state) { model.photos.look(at: answer.id) }
        // one of them may have been moved, changed or deleted since
        .task(id: model.changes) { await model.photos.reload(answer.id) }
    }

    @ViewBuilder private var posts: some View {
        let planned = answer.planned, needs = answer.needsYou
        VStack(alignment: .leading, spacing: 4) {
            Text(planned.isEmpty ? needs.isEmpty ? String(localized: "Nothing is planned any more") : String(localized: "These need you first") : PhotoWords.scheduled(planned.count))
                .font(.display(26)).accessibilityAddTraits(.isHeader)
            if !planned.isEmpty { Text(needs.isEmpty ? String(localized: "Tap one to read or change it.") : String(localized: "\(PhotoWords.needYou(needs.count)), at the end.")).font(.ui(.callout)).foregroundStyle(.muted) }
        }
        if !planned.isEmpty { VStack(spacing: Look.gap) { ForEach(planned) { card($0) } } }
        if !needs.isEmpty {
            Part(title: "Needs you", count: needs.count) { ForEach(needs) { held($0) } }
        }
        if answer.canUndo {
            Button("Undo all") { undoing = true }.buttonStyle(.quiet(wide: true, tint: .problem)).disabled(busy != nil)
        }
    }

    private func card(_ post: PhotoAnswer.Post) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            top(post, words: post.channels.first?.text)
            ForEach(post.channels) { PhotoChannelRow(channel: $0) }
        }
        .card()
    }

    private func top(_ post: PhotoAnswer.Post, words: String?, whole: Bool = false) -> some View {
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
            if let words, !words.isBlank { Text(PostText.reading(words)).font(.ui(.callout)).lineLimit(whole ? nil : 3).frame(maxWidth: .infinity, alignment: .leading) }
        }
    }

    private func held(_ post: PhotoAnswer.Post) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            top(post, words: post.held?.reason ?? post.channels.first { $0.state == .failed }?.problem ?? String(localized: "It couldn’t be put in your calendar."), whole: true)
            if let words = post.channels.first?.text, !words.isBlank { Text(PostText.reading(words)).font(.ui(.callout)).foregroundStyle(.muted).lineLimit(4) }
            if post.held?.question == true {
                Button("Add a few words") { again(post) }.buttonStyle(.main)
            } else {
                Button { act("posts/\(post.key)/schedule") } label: { Text(post.held == nil ? "Try again" : "Schedule") }
                    .buttonStyle(.main(busy: busy == "posts/\(post.key)/schedule"))
            }
            if post.held != nil {
                Button("Leave it out") { act("posts/\(post.key)/leave") }.buttonStyle(.quiet(wide: true))
            }
        }
        .disabled(busy != nil)
        .card()
    }

    private var failed: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("We couldn’t write your posts").font(.display(24)).accessibilityAddTraits(.isHeader)
            Text(answer.reason ?? String(localized: "Something went wrong on our side. Nothing was scheduled.")).font(.ui(.callout))
            if let batch = model.photos.batch(of: answer.id) {
                Button("Try again") {
                    if let id = model.photos.begin(again: batch.photos.compactMap(\.uploaded), note: batch.note, channels: batch.press?.channels, replaces: batch.replaces, question: batch.question) { open(.phone(id)) }
                }
                .buttonStyle(.main)
            }
        }
        .card()
    }

    private var undone: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Undone").font(.display(24)).accessibilityAddTraits(.isHeader)
            Text("They’re off your calendar and won’t go out.").font(.ui(.callout))
            if let gone = answer.gone, gone > 0 { Text(PhotoWords.gone(gone)).font(.ui(.callout)) }
        }
        .card()
    }

    private func again(_ post: PhotoAnswer.Post) {
        let id = model.photos.begin(again: post.photos, channels: post.channels.isEmpty ? nil : post.channels.map(\.id), replaces: .init(batch: answer.id, post: post.key), question: post.held?.reason)
        if let id { open(.phone(id)) }
    }

    private func act(_ what: String) {
        busy = what
        problem = nil
        Task {
            problem = await model.photos.act(answer.id, what)?.words
            busy = nil
        }
    }
}

/// Where one of them goes, and when.
private struct PhotoChannelRow: View {
    @Environment(AppModel.self) private var model
    let channel: PhotoAnswer.Channel

    var body: some View {
        if let group = channel.group, ![.removed, .unknown].contains(channel.state) {
            NavigationLink(value: PostRef(group: group)) { row(chevron: true) }.buttonStyle(.plain)
        } else { row(chevron: false) }
    }

    private func row(chevron: Bool) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 10) {
                ChannelBadge(kind: channel.identifier, picture: channel.picture, size: 28)
                VStack(alignment: .leading, spacing: 1) {
                    Text(model.kindTitle(channel.identifier)).font(.ui(.subheadline, .semibold))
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
        case .failed: channel.problem ?? String(localized: "Didn’t go out \(when)")
        case .removed: String(localized: "Deleted")
        case .draft: String(localized: "Draft for \(when)")
        case .waiting: String(localized: "Waiting for you")
        case .unknown: String(localized: "Open it in the calendar")
        }
    }
}
