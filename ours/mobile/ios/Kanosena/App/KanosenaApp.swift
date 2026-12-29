import BackgroundTasks
import SwiftUI

@main
struct KanosenaApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var delegate
    @Environment(\.scenePhase) private var scene
    @State private var model = AppModel()

    nonisolated private static let photos = "com.kanosena.app.photos"

    init() {
        let bar = UINavigationBar.appearance()
        if let large = UIFont(name: "DelaGothicOne-Regular", size: 28) {
            bar.largeTitleTextAttributes = [.font: UIFontMetrics(forTextStyle: .largeTitle).scaledFont(for: large, maximumPointSize: 36), .foregroundColor: UIColor(resource: .ink)]
        }
        if let small = UIFont(name: "InstrumentSans-Regular_SemiBold", size: 17) {
            bar.titleTextAttributes = [.font: UIFontMetrics(forTextStyle: .headline).scaledFont(for: small, maximumPointSize: 24), .foregroundColor: UIColor(resource: .ink)]
        }
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(model)
                .environment(\.locale, When.locale)
                .font(.ui())
                .foregroundStyle(.ink)
                .tint(.violetText)
                .task(id: scene) {
                    while scene == .active, !Task.isCancelled {
                        BusinessZone.shared.tick()
                        try? await Task.sleep(for: .seconds(20))
                    }
                }
                .task {
                    (UserDefaults.standard.string(forKey: Appearance.key).flatMap(Appearance.init) ?? .phone).apply()
                    await model.start()
                }
                .onChange(of: scene, initial: true) { _, scene in
                    if scene != .inactive { model.photos.isVisible = scene == .active }
                    if scene == .active { Task { await model.catchUp(); await Notifier.shared.opened(); await model.photos.refresh() } }
                    if scene == .background { model.left = .now }
                    if scene == .background, model.photos.canGoOn { Self.wakeForPhotos() }
                }
        }
        .backgroundTask(.appRefresh(Self.photos)) {
            // first, because iOS can end this at any moment
            Self.wakeForPhotos()
            await model.finishPhotos()
            if await !model.photos.canGoOn { BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: Self.photos) }
        }
    }

    nonisolated private static func wakeForPhotos() { try? BGTaskScheduler.shared.submit(BGAppRefreshTaskRequest(identifier: photos)) }
}

struct RootView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        ZStack {
            Color.cloud.ignoresSafeArea()
            switch model.phase {
            case .starting:
                if let problem = model.startProblem {
                    ProblemScreen(problem: problem) { await model.load() }
                } else {
                    Image(.mark).resizable().frame(width: 72, height: 72).accessibilityLabel("Kanosena is opening")
                }
            case .signedOut: SignInScreen()
            case .signedIn: MainView().id(model.business?.id)
            case .off:
                Nothing(title: "The phone app isn’t switched on yet", text: "You can do everything on the website in the meantime.", symbol: "iphone.slash") {
                    Link("Open Kanosena", destination: Site.website).buttonStyle(.quiet)
                    Button("Sign out") { model.signOut() }.buttonStyle(.words)
                }
            case .oldVersion:
                Nothing(title: "It’s time for an update", text: "This version of the app is too old to use safely. Get the newest one from the App Store.", symbol: "arrow.down.circle") {
                    Link("Open the App Store", destination: URL(string: "https://apps.apple.com/")!).buttonStyle(.main)
                    Button("Look again") { Task { await model.load() } }.buttonStyle(.words)
                }
            }
        }
    }
}
