import SwiftUI

/// What happened and what to do about it, above the last content we had.
struct ProblemBar: View {
    let problem: Problem
    var updated: Date?
    let retry: () async -> Void
    @Environment(\.dynamicTypeSize) private var size

    var body: some View {
        let layout = size.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4)) : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: 10))
        layout {
            Image(systemName: problem == .offline ? "wifi.slash" : "exclamationmark.circle").accessibilityHidden(true)
            Text(words).font(.ui(.subheadline)).frame(maxWidth: .infinity, alignment: .leading).padding(.vertical, size.isAccessibilitySize ? 0 : 11)
            Button("Try again") { Task { await retry() } }
                .buttonStyle(.words(problem == .offline ? .violetText : .problem))
        }
        .padding(.horizontal, 14).padding(.vertical, size.isAccessibilitySize ? 14 : 0)
        .foregroundStyle(problem == .offline ? Color.ink : .problem)
        .background(problem == .offline ? Color.violetSoft : .problemSoft, in: .rect(cornerRadius: Look.small))
        .accessibilityElement(children: .contain)
        .modifier(AgainByItself(problem: problem, retry: retry))
    }

    private var words: String {
        guard let updated else { return problem.words }
        let when = When().near(updated)
        return problem == .offline
            ? String(localized: "You’re offline. Last updated \(when).")
            : String(localized: "Couldn’t refresh. Last updated \(when).")
    }
}

/// The signal comes back while they look at it.
private struct AgainByItself: ViewModifier {
    let problem: Problem
    let retry: () async -> Void
    func body(content: Content) -> some View {
        content.task(id: problem) {
            while problem == .offline, (try? await Task.sleep(for: .seconds(15))) != nil {
                // on its own: this goes away before everything has loaded
                await Task { await retry() }.value
            }
        }
    }
}

/// Said once on a screen with times, while the phone's own clock says something else.
struct AbroadLine: View {
    var body: some View {
        if let words = When().abroad {
            Label(words, systemImage: "globe").font(.ui(.footnote, .medium)).foregroundStyle(.muted).frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

/// A whole screen with nothing to show: one sentence and one thing to do.
struct Nothing<Action: View>: View {
    let title: LocalizedStringKey
    var text: LocalizedStringKey?
    var symbol = "tray"
    @ViewBuilder var action: Action

    var body: some View {
        VStack(spacing: 12) {
            Image(systemName: symbol).font(.system(size: 34)).foregroundStyle(.violetText).accessibilityHidden(true)
            Text(title).font(.ui(.title3, .semibold)).multilineTextAlignment(.center)
            if let text { Text(text).font(.ui(.callout)).foregroundStyle(.muted).multilineTextAlignment(.center) }
            action.padding(.top, 4)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 40).padding(.horizontal, 24)
    }
}

extension Nothing where Action == EmptyView {
    init(title: LocalizedStringKey, text: LocalizedStringKey? = nil, symbol: String = "tray") {
        self.init(title: title, text: text, symbol: symbol) { EmptyView() }
    }
}

/// The first load went wrong and there is nothing older to show.
struct ProblemScreen: View {
    let problem: Problem
    let retry: () async -> Void
    var body: some View {
        VStack(spacing: 12) {
            Image(systemName: problem == .offline ? "wifi.slash" : "exclamationmark.circle").font(.system(size: 34)).foregroundStyle(.muted).accessibilityHidden(true)
            Text(problem.words).font(.ui(.callout)).multilineTextAlignment(.center)
            Button("Try again") { Task { await retry() } }.buttonStyle(.quiet)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 40).padding(.horizontal, 24)
        .modifier(AgainByItself(problem: problem, retry: retry))
    }
}

/// Grey shapes where the content will be.
struct Loading: View {
    var cards = 3
    @Environment(\.accessibilityReduceMotion) private var still
    @State private var dim = false

    var body: some View {
        VStack(spacing: Look.gap) {
            ForEach(0..<cards, id: \.self) { _ in
                VStack(alignment: .leading, spacing: 10) {
                    HStack(spacing: 10) {
                        Circle().frame(width: 32, height: 32)
                        Capsule().frame(width: 120, height: 12)
                    }
                    Capsule().frame(height: 12)
                    Capsule().frame(width: 200, height: 12)
                }
                .foregroundStyle(.line)
                .card()
            }
        }
        .opacity(dim ? 0.55 : 1)
        .animation(still ? nil : .easeInOut(duration: 0.9).repeatForever(autoreverses: true), value: dim)
        .onAppear { dim = !still }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Loading")
    }
}
