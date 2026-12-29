import SwiftUI

struct MainView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        @Bindable var model = model
        // Write is a button in the row of tabs, not a place to be
        TabView(selection: Binding { model.tab } set: { if $0 == .write { model.write() } else { model.tab = $0 } }) {
            Tab("Home", systemImage: "house", value: AppTab.home) { stack { HomeScreen() } }
            Tab("Calendar", systemImage: "calendar", value: AppTab.calendar) { stack { CalendarScreen() } }
            Tab(value: AppTab.write) { Color.cloud } label: { Label { Text("Write") } icon: { Image(uiImage: Self.plus) } }
            Tab("Queue", systemImage: "tray.full", value: AppTab.queue) { stack { QueueScreen() } }
            Tab("Results", systemImage: "chart.bar", value: AppTab.results) { stack { ResultsScreen() } }
        }
        .fullScreenCover(item: Binding { model.photoPage == nil ? model.writing : nil } set: { model.writing = $0 }) { WriteScreen(composer: $0).id($0.id) }
        .sheet(item: $model.photoPage) { page in
            stack { PhotoScreen(page: page) }
                .font(.ui()).foregroundStyle(.ink)
                // a post opened from here is changed on top of it
                .fullScreenCover(item: $model.writing) { WriteScreen(composer: $0).id($0.id) }
                // this lies over the one below
                .overlay(alignment: .top) { ToastView() }
        }
        .sheet(item: $model.sheet) { sheet in
            switch sheet {
            case .account: AccountScreen()
            case .notices: NoticesScreen()
            case .askNotices: AskNoticesSheet()
            }
        }
        .overlay(alignment: .top) { ToastView() }
        .sensoryFeedback(.success, trigger: model.toast) { _, new in new != nil }
    }

    /// Larger than the others, and always violet. Drawn as a picture, because
    /// the row of tabs gives symbols its own colours.
    private static let plus: UIImage = {
        let side = CGSize(width: 34, height: 34)
        return UIGraphicsImageRenderer(size: side).image { _ in
            UIColor(resource: .violet).setFill()
            UIBezierPath(ovalIn: CGRect(origin: .zero, size: side)).fill()
            let mark = UIImage(systemName: "plus", withConfiguration: UIImage.SymbolConfiguration(pointSize: 17, weight: .bold))!.withTintColor(.white, renderingMode: .alwaysOriginal)
            mark.draw(at: CGPoint(x: (side.width - mark.size.width) / 2, y: (side.height - mark.size.height) / 2))
        }.withRenderingMode(.alwaysOriginal)
    }()

    private func stack(@ViewBuilder _ root: () -> some View) -> some View {
        NavigationStack {
            root()
                .navigationDestination(for: PostSummary.self) { PostScreen(group: $0.group, postId: $0.postId, reason: $0.reason) }
                .navigationDestination(for: PostRef.self) { PostScreen(group: $0.group, postId: $0.postId) }
                .navigationDestination(for: PhotoPage.self) { PhotoScreen(page: $0, isPushed: true) }
                .navigationDestination(for: ApproveRef.self) { ApproveScreen($0) }
        }
    }
}

/// "Moved to Tue 29 Dec, 09:00", for a moment, at the top.
struct ToastView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var still

    var body: some View {
        ZStack {
            if let toast = model.toast {
                Label(toast.text, systemImage: "checkmark")
                    .font(.ui(.subheadline, .semibold)).foregroundStyle(.cloud)
                    .padding(.horizontal, 18).padding(.vertical, 12)
                    .background(.ink, in: .capsule)
                    .padding(.horizontal, 20).padding(.top, 6)
                    .transition(still ? .opacity : .move(edge: .top).combined(with: .opacity))
                    .task(id: toast) {
                        try? await Task.sleep(for: .seconds(3))
                        if !Task.isCancelled { model.toast = nil }
                    }
            }
        }
        .animation(.snappy, value: model.toast)
        .accessibilityHidden(true)
    }
}
