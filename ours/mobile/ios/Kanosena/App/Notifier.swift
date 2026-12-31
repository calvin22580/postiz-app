import SwiftUI
import UserNotifications

/// What the owner wants to hear about on this phone.
struct NoticeChoices: Codable, Equatable, Sendable {
    var sent = true
    var failed = true
    var other = true
}

/// What a tapped notification says about where to go.
struct Tap: Equatable, Sendable {
    let type: String
    let business: String?
    /// The photos it is about. No other `page` is opened, and never the website.
    let photos: String?

    init?(_ payload: [AnyHashable: Any]) {
        guard let type = payload["type"] as? String else { return nil }
        self.type = type
        business = payload["organizationId"] as? String
        photos = (payload["page"] as? String)?.wholeMatch(of: /\/photo-posts\?batch=([A-Za-z0-9-]+)/).map { String($0.1) }
    }
}

/// Notifications on this phone: asking, telling the server where to send
/// them and what for, and opening the right screen
/// (ours/docs/phone-apps.md, "Notifications").
@MainActor @Observable
final class Notifier {
    static let shared = Notifier()

    private(set) var permission: UNAuthorizationStatus = .notDetermined
    private(set) var choices: NoticeChoices
    /// The last thing to go wrong when a choice was changed.
    private(set) var problem: Problem?
    private var token: String?
    @ObservationIgnored private var trying: Task<Void, Never>?
    weak var model: AppModel?
    /// Tapped before the app had finished opening.
    var waiting: Tap?

    private enum Kept { static let choices = "notices", asked = "notices.asked" }

    private init() {
        choices = UserDefaults.standard.data(forKey: Kept.choices).flatMap { try? JSONDecoder().decode(NoticeChoices.self, from: $0) } ?? NoticeChoices()
    }

    /// Every time the app opens.
    func opened() async {
        permission = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
        await finishLeaving()
        model?.openPhotos()
        if allowed, model?.api.token != nil { UIApplication.shared.registerForRemoteNotifications() }
    }

    var allowed: Bool { [.authorized, .provisional, .ephemeral].contains(permission) }

    /// Whether this phone will say that something is ready.
    var willHear: Bool { allowed && choices.other }
    /// Never asked, and there is something to ask for.
    var canOffer: Bool { permission == .notDetermined && model?.overview?.notifications?.iphone == true }

    /// Asked once, after the first post is scheduled.
    func offer() {
        guard let model, model.overview?.notifications?.iphone == true, permission == .notDetermined, !UserDefaults.standard.bool(forKey: Kept.asked) else { return }
        UserDefaults.standard.set(true, forKey: Kept.asked)
        model.sheet = .askNotices
    }

    func ask() async {
        _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])
        await opened()
    }

    func choose(_ new: NoticeChoices) async {
        let old = choices
        keep(new)
        if await !tell() { keep(old) }
    }

    private func keep(_ new: NoticeChoices) {
        choices = new
        UserDefaults.standard.set(try? JSONEncoder().encode(new), forKey: Kept.choices)
    }

    // MARK: Telling the server

    private struct Phone: Encodable { let token: String, platform = "IPHONE", development: Bool, onSuccess: Bool, onFail: Bool, onInfo: Bool }
    private struct Leaving: Codable { let session: String, token: String }
    private struct Token: Encodable { let token: String }

    func registered(_ data: Data) async {
        token = data.map { String(format: "%02x", $0) }.joined()
        await tell()
    }

    /// After signing in, and whenever something about this phone changes.
    @discardableResult
    func tell() async -> Bool {
        problem = nil
        guard let api = model?.api, api.token != nil, allowed else { return true }
        // someone left on this phone before: the answer to this tells the server
        guard let token else { UIApplication.shared.registerForRemoteNotifications(); return true }
        #if DEBUG
        let development = true
        #else
        let development = false
        #endif
        do {
            try await api.send("POST", "ours/phone/notifications", Phone(token: token, development: development, onSuccess: choices.sent, onFail: choices.failed, onInfo: choices.other))
            // whoever left before, this phone is this person's now
            Keychain.leaving.remove()
            return true
        } catch {
            problem = Problem(error)
            return false
        }
    }

    /// On signing out, with the session that is about to be forgotten. Kept and
    /// tried again when it can't be said now, so that this phone never goes on
    /// hearing about someone who left.
    func leave(_ api: API) {
        guard let token, let session = api.token, let data = try? JSONEncoder().encode(Leaving(session: session, token: token)) else { return }
        _ = Keychain.leaving.save(String(decoding: data, as: UTF8.self))
        trying?.cancel()
        trying = Task {
            for wait in [0, 15, 60, 300, 900] {
                try? await Task.sleep(for: .seconds(wait))
                if Task.isCancelled { return }
                if await finishLeaving(api.carrier) { return }
            }
        }
    }

    /// Nothing more on this phone for whoever was signed in. Works offline too.
    func clear() {
        token = nil
        UIApplication.shared.unregisterForRemoteNotifications()
        UNUserNotificationCenter.current().removeAllDeliveredNotifications()
    }

    @discardableResult
    private func finishLeaving(_ carrier: any Carrier = WebCarrier.shared) async -> Bool {
        guard let kept = Keychain.leaving.load(), let leaving = try? JSONDecoder().decode(Leaving.self, from: Data(kept.utf8)) else { return true }
        let api = API(server: Site.server, token: leaving.session)
        var request = api.request("POST", "ours/phone/notifications/stop")
        request.httpBody = try? JSONEncoder().encode(Token(token: leaving.token))
        request.setValue("application/json", forHTTPHeaderField: "content-type")
        request.timeoutInterval = 5
        // a session that has ended can't stop anything any more, and the server stops by itself then
        guard let answer = try? await carrier.carry(request), (200..<300).contains(answer.status) || answer.status == 401 else { return false }
        // unless someone else has left since
        if Keychain.leaving.load() == kept { Keychain.leaving.remove() }
        return true
    }

    // MARK: From this phone itself

    nonisolated static let notSent = "photos-not-sent"

    @ObservationIgnored private var saying: Task<Void, Never>?

    /// We said the photos would go by themselves, and they won't.
    func sayNotSent(_ batch: PhotoBatch) {
        guard choices.failed else { return }
        let time = BackgroundTime(), before = saying
        saying = Task {
            await before?.value
            await say(batch)
            time.end()
        }
    }

    /// iOS stops the app as soon as we say that we are ready.
    func finishSaying() async { await saying?.value }

    private func say(_ batch: PhotoBatch) async {
        // asked now: when iOS started the app by itself nobody has yet
        permission = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
        guard allowed else { return }
        let notice = UNMutableNotificationContent()
        notice.title = String(localized: "Your photos weren’t sent")
        notice.body = String(localized: "Open Kanosena to see why.")
        notice.sound = .default
        notice.userInfo = ["type": Self.notSent, "organizationId": batch.business]
        try? await UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: Self.notSent, content: notice, trigger: nil))
    }

    // MARK: Tapping one

    func tapped(_ tap: Tap) {
        if let model { model.open(tap) } else { waiting = tap }
    }
}

final class AppDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        // set this early, or the tap that opened the app is lost
        UNUserNotificationCenter.current().delegate = self
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken token: Data) {
        Task { await Notifier.shared.registered(token) }
    }

    // iOS wants its answer to both of these on the main thread, or it ends the app

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler done: @escaping @Sendable (UNNotificationPresentationOptions) -> Void) {
        Task { @MainActor in
            // something just went out, or didn't: what is on screen is old
            Notifier.shared.model?.changed()
            done([.banner, .list, .sound])
        }
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler done: @escaping @Sendable () -> Void) {
        let tap = Tap(response.notification.request.content.userInfo)
        Task { @MainActor in
            if let tap { Notifier.shared.tapped(tap) }
            done()
        }
    }
}
