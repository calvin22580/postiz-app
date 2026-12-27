import SwiftUI

struct MainView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        @Bindable var model = model
        TabView(selection: $model.tab) {
            Tab("Home", systemImage: "house", value: AppTab.home) { stack { HomeScreen() } }
            Tab("Calendar", systemImage: "calendar", value: AppTab.calendar) { stack { CalendarScreen() } }
            Tab("Queue", systemImage: "tray.full", value: AppTab.queue) { stack { QueueScreen() } }
        }
        .overlay(alignment: .top) { ToastView() }
        .sensoryFeedback(.success, trigger: model.toast) { _, new in new != nil }
    }

    private func stack(@ViewBuilder _ root: () -> some View) -> some View {
        NavigationStack {
            root()
                .navigationDestination(for: PostSummary.self) { PostScreen(group: $0.group, reason: $0.reason) }
                .navigationDestination(for: PostRef.self) { PostScreen(group: $0.group) }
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
