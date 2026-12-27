import Foundation
import Observation
import SwiftUI

enum AppTab: Hashable { case home, calendar, write, queue, results }
enum QueueList: String, CaseIterable, Hashable { case scheduled, attention, drafts, sent }

/// Who is signed in, for which business, and what every screen shares.
@MainActor @Observable
final class AppModel {
    enum Phase: Equatable { case starting, signedOut, signedIn, off, oldVersion }

    private(set) var phase: Phase = .starting
    private(set) var api: API
    private(set) var businesses: [Business] = []
    private(set) var business: Business?
    private(set) var email: String?
    private(set) var overview: PhoneOverview?
    let channels = Loader<[Channel]>()
    /// Goes up after anything is saved, moved or deleted, so screens load again.
    private(set) var changes = 0
    /// Why the sign-in screen is showing, when it isn't the owner's doing.
    var signInNote: String?
    /// Why the first load didn't work, while there is nothing to show at all.
    private(set) var startProblem: Problem?

    struct Toast: Equatable {
        let id = UUID()
        let text: String
    }
    /// What was just done, said once.
    var toast: Toast?

    /// The post being written, over everything else.
    var writing: Draft?

    enum Sheet: String, Identifiable { case account, notices, askNotices; var id: Self { self } }
    var sheet: Sheet?
    /// How many notifications haven't been read.
    private(set) var unread = 0

    var tab: AppTab = .home
    var queueList: QueueList = .scheduled
    var calendarDay: Date = .now

    static let server = address("KanosenaServer")
    static let website = address("KanosenaWebsite")
    static let sourceCode = URL(string: "https://github.com/calvin22580/postiz-app")!
    static let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0.0"

    private static func address(_ key: String) -> URL {
        guard let text = Bundle.main.object(forInfoDictionaryKey: key) as? String, let url = URL(string: text) else {
            preconditionFailure("\(key) is missing from the build settings")
        }
        return url
    }

    private enum Kept { static let business = "business", installed = "installed" }

    init() {
        api = API(server: Self.server)
        Notifier.shared.model = self
        api.onProblem = { [weak self] problem in Task { @MainActor in self?.lost(problem) } }
    }

    var cache: DiskCache? { business.map { DiskCache(business: $0.id) } }

    // MARK: Starting and signing in

    func start() async {
        // the Keychain outlives the app: a fresh install starts signed out
        if !UserDefaults.standard.bool(forKey: Kept.installed) {
            Keychain.session.remove()
            UserDefaults.standard.set(true, forKey: Kept.installed)
        }
        guard let token = Keychain.session.load() else { phase = .signedOut; return }
        api.token = token
        if let data = UserDefaults.standard.data(forKey: Kept.business), let last = try? JSONDecoder().decode(Business.self, from: data) {
            choose(last)
            phase = .signedIn
        }
        await load()
    }

    func signIn(email: String, password: String) async throws {
        let token = try await api.signIn(email: email, password: password)
        guard Keychain.session.save(token) else { throw Problem.unavailable }
        api.token = token
        api.business = nil
        signInNote = nil
        phase = .starting
        await load()
    }

    /// Everything the screens share. Safe to call again at any time.
    func load() async {
        startProblem = nil
        do {
            let api = api
            async let list: [Business] = api.get("user/organizations")
            async let me: Me = api.get("user/self")
            async let phone: PhoneOverview = api.get("ours/phone")
            let (found, person, overview) = try await (list, me, phone)
            guard api.token == self.api.token else { return }
            businesses = found
            email = person.email
            self.overview = overview
            guard overview.on else { phase = .off; return }
            guard overview.allows(version: Self.version) else { phase = .oldVersion; return }
            if business.map({ mine in !found.contains { $0.id == mine.id } }) ?? true,
               let first = found.first(where: { $0.id == person.orgId }) ?? found.first {
                choose(first)
            } else if let same = found.first(where: { $0.id == business?.id }) {
                business = same
            }
            phase = .signedIn
            if let tap = Notifier.shared.waiting { open(tap) }
            await loadChannels()
            await Notifier.shared.tell()
        } catch {
            let problem = Problem(error)
            if problem == .signedOut || problem == .businessGone { return }
            if phase == .starting { startProblem = problem } else { await loadChannels() }
        }
    }

    func loadChannels() async {
        let api = api, cache = cache
        if let kept = cache?.load("channels"), let list: ChannelList = try? API.read(kept.data) { channels.show(list.integrations, from: kept.date) }
        if overview == nil, let kept = cache?.load("phone") { overview = try? API.read(kept.data) }
        await channels.load {
            let data = try await api.data("integrations/list")
            let list: ChannelList = try API.read(data)
            cache?.save(data, as: "channels")
            return list.integrations
        }
        if let data = try? await api.data("ours/phone"), let new: PhoneOverview = try? API.read(data) {
            overview = new
            cache?.save(data, as: "phone")
        }
    }

    // MARK: Businesses

    func `switch`(to new: Business) async {
        guard new.id != business?.id else { return }
        choose(new)
        await loadChannels()
    }

    private func choose(_ new: Business) {
        business = new
        api.business = new.id
        channels.forget()
        UserDefaults.standard.set(try? JSONEncoder().encode(new), forKey: Kept.business)
        changes += 1
    }

    // MARK: Leaving

    func signOut() {
        Task { await Notifier.shared.leave() }
        forget()
        signInNote = nil
    }

    /// The server says we're signed out, or this business is no longer theirs.
    private func lost(_ problem: Problem) {
        guard api.token != nil else { return }
        if problem == .businessGone {
            business = nil
            api.business = nil
            UserDefaults.standard.removeObject(forKey: Kept.business)
            phase = .starting
            Task { await load() }
        } else {
            forget()
            signInNote = problem.words
        }
    }

    private func forget() {
        Keychain.session.remove()
        DiskCache.clear()
        UserDefaults.standard.removeObject(forKey: Kept.business)
        api.token = nil
        api.business = nil
        business = nil
        businesses = []
        email = nil
        overview = nil
        channels.forget()
        writing = nil
        sheet = nil
        unread = 0
        tab = .home
        phase = .signedOut
    }

    // MARK: Shared by the screens

    func changed() { changes += 1 }

    func countNotices() async {
        if let count: NoticeCount = try? await api.get("notifications") { unread = count.total }
    }

    /// Opens what a notification is about, in the business it belongs to.
    func open(_ tap: Tap) {
        guard phase == .signedIn, !businesses.isEmpty else { Notifier.shared.waiting = tap; return }
        Notifier.shared.waiting = nil
        if let id = tap.business, id != business?.id {
            // not one of theirs any more: nothing of it to show
            guard let other = businesses.first(where: { $0.id == id }) else { return }
            Task { await `switch`(to: other); show(tap) }
        } else { show(tap) }
    }

    private func show(_ tap: Tap) {
        // what they were writing is on the phone already
        writing = nil
        sheet = nil
        changed()
        switch tap.type {
        case "success": queueList = .sent; tab = .queue
        case "fail": queueList = .attention; tab = .queue
        default:
            tab = .home
            Task {
                // one screen has to be gone before the next can open
                try? await Task.sleep(for: .milliseconds(600))
                sheet = .notices
            }
        }
    }

    /// Opens the post they were writing, or a new one (for the day they pressed).
    func write(on day: Date? = nil) {
        guard let business else { return }
        var draft = DraftStore.shared.all(business: business.id).first { $0.original == nil } ?? Draft(business: business.id)
        if let day, draft.unsure == nil {
            let calendar = When().calendar
            let morning = calendar.date(bySettingHour: 9, minute: 0, second: 0, of: day) ?? day
            draft.timing = .picked
            draft.date = morning > .now ? morning : MoveSheet.nextHour
        }
        writing = draft
    }

    /// Opens a saved post, with any changes that weren't saved yet.
    func edit(_ post: PostGroup) {
        guard let business else { return }
        writing = DraftStore.shared.all(business: business.id).first { $0.original?.group == post.group } ?? Draft(editing: post, business: business.id)
    }

    func say(_ text: String) {
        toast = Toast(text: text)
        AccessibilityNotification.Announcement(text).post()
    }

    /// A picture's address: the server gives a full one, or a path on the website.
    static func address(of path: String) -> URL? {
        path.hasPrefix("/") ? URL(string: path, relativeTo: website)?.absoluteURL : URL(string: path).flatMap { ["http", "https"].contains($0.scheme) ? $0 : nil }
    }

    func channel(_ id: String) -> Channel? { channels.value?.first { $0.id == id } }

    /// "Facebook", "Instagram": the kind of channel, in a sentence.
    func kindName(_ kind: String) -> String { overview?.names[kind] ?? String(localized: "this channel") }
    /// The same, on its own.
    func kindTitle(_ kind: String) -> String { overview?.names[kind] ?? String(localized: "Channel") }

    /// A practice channel: its posts never leave Kanosena.
    func isPractice(_ kind: String) -> Bool { kind == "sandbox" }
}
