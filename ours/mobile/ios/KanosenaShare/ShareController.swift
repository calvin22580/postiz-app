import SwiftUI
import UniformTypeIdentifiers

/// "Kanosena" in the phone's share menu: the photos that were chosen, on the
/// same sheet as in the app.
@objc(ShareController)
final class ShareController: UIViewController {
    private let desk = PhotoDesk()

    override func viewDidLoad() {
        super.viewDidLoad()
        desk.hold = Self.holdOn
        desk.isShared = true
        let photos = (extensionContext?.inputItems ?? []).compactMap { ($0 as? NSExtensionItem)?.attachments }.joined()
            .filter { $0.hasItemConformingToTypeIdentifier(UTType.image.identifier) }.map(Handed.init)
        let page = UIHostingController(rootView: ShareView(desk: desk, photos: photos) { [weak self] in self?.extensionContext?.completeRequest(returningItems: nil) })
        addChild(page)
        page.view.frame = view.bounds
        page.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(page.view)
        page.didMove(toParent: self)
    }

    /// A little longer after the sheet has gone, as far as the phone allows.
    private static func holdOn() -> () -> Void {
        let end = DispatchSemaphore(value: 0)
        ProcessInfo.processInfo.performExpiringActivity(withReason: "Sending photos") { expired in
            if expired { end.signal() } else { end.wait() }
        }
        return { end.signal() }
    }
}

/// One photo as another app hands it over.
@MainActor
struct Handed {
    let provider: NSItemProvider
    init(_ provider: NSItemProvider) { self.provider = provider }

    /// Copied to a file of our own, never held in memory.
    func file() async throws -> URL? {
        let type = provider.registeredTypeIdentifiers.first { UTType($0)?.conforms(to: .image) == true } ?? UTType.image.identifier
        return try await withCheckedThrowingContinuation { done in
            _ = provider.loadFileRepresentation(forTypeIdentifier: type) { file, _ in
                done.resume(with: Result {
                    guard let file else { throw Problem.unreadable }
                    let new = URL.temporaryDirectory.appending(path: "\(UUID().uuidString).\(file.pathExtension)")
                    try FileManager.default.copyItem(at: file, to: new)
                    return new
                })
            }
        }
    }
}

struct ShareView: View {
    let desk: PhotoDesk
    let photos: [Handed]
    let close: () -> Void
    private enum Step { case opening, signedOut, off, batch(UUID) }
    @State private var step = Step.opening
    @State private var remark: String?
    @State private var stopping = false

    var body: some View {
        NavigationStack {
            Group {
                switch step {
                case .opening:
                    if let problem = desk.setupProblem { ProblemScreen(problem: problem, retry: open) } else { Loading().padding(Look.edge) }
                case .signedOut: Nothing(title: "Sign in first", text: "Open the Kanosena app and sign in. Then share your photos again.", symbol: "person.crop.circle")
                case .off: Nothing(title: "This isn’t switched on yet", text: "You can write a post in the Kanosena app in the meantime.", symbol: "photo.stack")
                case .batch(let id):
                    if let batch = desk[id], batch.press == nil { PhotoSheet(desk: desk, id: id, remark: remark, business: desk.owner?.business.name, close: close) } else { after(id) }
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(.cloud)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { if !isChoosing { ToolbarItem(placement: .confirmationAction) { Button("Done", action: close) } } }
        }
        .environment(\.locale, When.locale)
        .font(.ui()).foregroundStyle(.ink).tint(.violetText)
        .task { await open() }
        // the app had the same one, sent it and cleared it up
        .onChange(of: isOver) { _, over in if over { close() } }
    }

    private var isOver: Bool { if case .batch(let id) = step { desk[id] == nil && desk.sent(id) == nil } else { false } }

    private var isChoosing: Bool { if case .batch(let id) = step { desk[id]?.press == nil && desk[id] != nil } else { false } }

    private func after(_ id: UUID) -> some View {
        let batch = desk[id].flatMap { $0.landed ? nil : $0 }
        return PhotoWait(batch: batch, trouble: desk.troubles[id], willHear: desk.owner?.willHear == true, retry: { desk.tryAgain(id) }, takeBack: { desk.takeBack(id) }, isStopping: stopping, stop: { stop(id) }) {
            if let words = desk.sent(id).flatMap({ desk.remarks[$0] }) { Trouble(words: words) }
        }
    }

    private func stop(_ id: UUID) {
        guard let sent = desk.sent(id), !stopping else { return }
        stopping = true
        Task {
            let problem = await desk.act(sent, "undo")
            stopping = false
            // once it is over the sheet closes by itself
            if problem == nil, !isOver { close() }
        }
    }

    private func open() async {
        guard let owner = Owner.load(), let token = Keychain.session.load() else { step = .signedOut; return }
        BusinessZone.shared.use(BusinessZone.named(owner.zone))
        desk.open(owner, api: API(server: Site.server, token: token, business: owner.business.id, trust: Trust()))
        await desk.loadSetup()
        if desk.setupProblem == .signedOut { step = .signedOut; return }
        guard let setup = desk.setup else { if desk.setupProblem == nil { step = .off }; return }
        guard setup.on else { step = .off; return }
        if photos.count > setup.most { remark = String(localized: "Only the first \(setup.most) are used.") }
        if let id = desk.begin(photos.prefix(setup.most).map { photo in { try await photo.file() } }) { step = .batch(id) }
    }
}
