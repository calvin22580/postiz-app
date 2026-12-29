import SwiftUI

extension PostSummary {
    /// "Goes out today at 12:30": its state and time in one line.
    func stateLine(_ when: When = When()) -> String {
        switch state(at: when.now) {
        case .scheduled: String(localized: "Goes out \(when.near(date))")
        case .sent: String(localized: "Went out \(when.near(date))")
        case .failed: String(localized: "Didn’t go out \(when.near(date))")
        case .draft: byAssistant ? String(localized: "Waiting for your yes, for \(when.near(date))") : String(localized: "Draft for \(when.near(date))")
        case .unknown: when.exact(date)
        }
    }
}

extension PostState {
    var symbol: String {
        switch self {
        case .scheduled: "clock"
        case .sent: "checkmark.circle.fill"
        case .failed: "exclamationmark.circle.fill"
        case .draft: "pencil.line"
        case .unknown: "questionmark.circle"
        }
    }
    var tint: Color {
        switch self {
        case .sent: .success
        case .failed: .problem
        default: .muted
        }
    }
}

/// One post in a list.
struct PostCard: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dynamicTypeSize) private var size
    let post: PostSummary
    var timeOnly = false

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .center, spacing: 10) {
                ChannelBadge(kind: post.channel.kind, picture: post.channel.picture)
                VStack(alignment: .leading, spacing: 1) {
                    Text(model.title(post.channel.id, post.channel.kind, post.channel.name)).font(.ui(.subheadline, .semibold))
                        // on two lines where it has to be, never cut
                        .multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
                    Label { Text(line).multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true) } icon: { Image(systemName: post.state(at: .now).symbol).imageScale(.small) }
                        .labelStyle(.titleAndIcon)
                        .font(.ui(.footnote, .medium)).foregroundStyle(post.state(at: .now).tint)
                }
                Spacer(minLength: 0)
                Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.muted).accessibilityHidden(true)
            }
            Text(post.text.isEmpty ? String(localized: "No words, only pictures") : post.text)
                .font(.ui(.callout)).foregroundStyle(post.text.isEmpty ? .muted : .ink)
                .lineLimit(size.isAccessibilitySize ? 8 : 3).multilineTextAlignment(.leading)
                .frame(maxWidth: .infinity, alignment: .leading)
            if post.state == .failed {
                Text(post.reason.map { ServerWords.named($0, model.overview?.names ?? [:]) } ?? String(localized: "No reason was given.")).font(.ui(.footnote)).foregroundStyle(.problem)
            }
            if model.isPractice(post.channel.kind) { PracticeLabel() }
        }
        .card()
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
    }

    private var line: String {
        guard timeOnly else { return post.stateLine() }
        let time = When().time(post.date)
        return switch post.state(at: .now) {
        case .scheduled: time
        case .sent: String(localized: "Went out at \(time)")
        case .failed: String(localized: "Didn’t go out at \(time)")
        case .draft: post.byAssistant ? String(localized: "\(time), waiting for your yes") : String(localized: "\(time), draft")
        case .unknown: time
        }
    }
}

/// A post card that opens the post, and moves it with a long press.
struct PostLink: View {
    let post: PostSummary
    var timeOnly = false
    @State private var moving = false

    var body: some View {
        NavigationLink(value: post) { PostCard(post: post, timeOnly: timeOnly) }
            .buttonStyle(.plain)
            .contextMenu {
                if post.canMove { Button("Move", systemImage: "calendar") { moving = true } }
            }
            .accessibilityActions { if post.canMove { Button("Move") { moving = true } } }
            .sheet(isPresented: $moving) { MoveSheet(post: post.moveable) }
    }
}

/// A channel's picture with its kind in the corner, or just its kind.
struct ChannelBadge: View {
    @Environment(AppModel.self) private var model
    let kind: String
    var picture: String?
    var size: CGFloat = 32

    var body: some View {
        if let url = pictureURL {
            RemoteImage(url: url, size: size * 3) { _ in Circle().fill(.line) }
                .frame(width: size, height: size).clipShape(.circle)
                .overlay(alignment: .bottomTrailing) { mark(size * 0.5).offset(x: size * 0.1, y: size * 0.1) }
                .accessibilityHidden(true)
        } else {
            mark(size)
        }
    }

    private var pictureURL: URL? {
        guard let picture, !picture.isEmpty, !picture.hasSuffix("/no-picture.jpg") else { return nil }
        return Site.address(of: picture)
    }

    private func mark(_ side: CGFloat) -> some View { KindMark(kind: kind, name: model.kindTitle(kind), size: side) }
}
