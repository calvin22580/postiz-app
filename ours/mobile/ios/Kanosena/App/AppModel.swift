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
    /// What was moved, saved or deleted, in that order.
    private(set) var settled: [Settled] = []
    /// Why the sign-in screen is showing, when it isn't the owner's doing.
    var signInNote: String?
    /// Waiting for a code. In memory only, so a closed app starts from the password again.
    var ticket: Ticket?
    @ObservationIgnored private var isLoading = false
    /// Why the first load didn't work, while there is nothing to show at all.
    private(set) var startProblem: Problem?

    struct Toast: Equatable {
        let id = UUID()
        let text: String
    }
    /// What was just done, said once.
    var toast: Toast?

    /// The post being written, over everything else.
    var writing: Composer?
    /// Every draft that was opened, with what is still being saved or uploaded
    /// for it. A draft never has two: they would write over each other.
    @ObservationIgnored private var composers: [UUID: Composer] = [:]
    let drafts: DraftStore
    /// Photos on their way to becoming posts.
    let photos: PhotoDesk
    var photoPage: PhotoPage?
    /// Who is signed in, for knowing whose photos those are.
    @ObservationIgnored private var person: String?

    enum Sheet: String, Identifiable { case account, notices, askNotices; var id: Self { self } }
    var sheet: Sheet?
    /// How many notifications haven't been read.
    private(set) var unread = 0

    var tab: AppTab = .home
    var queueList: QueueList = .scheduled
    var calendarDay: Date = .now

    private enum Kept { static let business = "business", installed = "installed" }

    init(carrier: any Carrier = WebCarrier.shared, drafts: DraftStore = .shared, photos: PhotoStore = .shared) {
        self.drafts = drafts
        self.photos = PhotoDesk(store: photos)
        api = API(server: Site.server, carrier: carrier, trust: Trust())
        Notifier.shared.model = self
        self.photos.hold = { let time = BackgroundTime(); return { time.end() } }
        self.photos.changed = { [weak self] in self?.changed() }
        // until a scene is: iOS can start the app for photos alone
        self.photos.isVisible = false
        self.photos.refused = { [weak self] batch in if self?.photos.isVisible == false { Notifier.shared.sayNotSent(batch) } }
        api.onProblem = { [weak self] problem, api in Task { @MainActor in self?.lost(problem, from: api) } }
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
            let owner = Owner.load()
            person = owner?.person
            BusinessZone.shared.use(BusinessZone.named(owner?.zone))
            choose(last)
            showKept()
            phase = .signedIn
        }
        await load()
    }

    func signIn(email: String, password: String) async throws {
        switch try await api.signIn(email: email, password: password) {
        case .session(let token): try await enter(token)
        case .code(let asked): ticket = asked
        }
    }

    func signIn(code: String) async throws {
        guard let ticket else { return }
        do {
            try await enter(api.signIn(ticket, code: code))
        } catch let problem as Problem {
            if case .over = problem { self.ticket = nil }
            throw problem
        }
    }

    private func enter(_ token: String) async throws {
        guard Keychain.session.save(token) else { throw Problem.unavailable }
        api.token = token
        api.business = nil
        ticket = nil
        signInNote = nil
        phase = .starting
        await load()
    }

    /// Everything the screens share. Safe to call again at any time.
    func load() async {
        startProblem = nil
        isLoading = true
        defer { isLoading = false }
        do {
            let api = api
            async let list: [Business] = api.get("user/organizations")
            async let me: Me = api.get("user/self")
            async let phone: PhoneOverview = api.get("ours/phone")
            let (found, person, overview) = try await (list, me, phone)
            guard api.token == self.api.token else { return }
            businesses = found
            if let token = api.token { await api.trust?.know(found.map(\.id), for: token) }
            email = person.email
            self.person = person.id
            self.overview = overview
            settleZone(person)
            guard overview.on else { phase = .off; return }
            guard overview.allows(version: Site.version) else { phase = .oldVersion; return }
            if business.map({ mine in !found.contains { $0.id == mine.id } }) ?? true,
               let first = found.first(where: { $0.id == person.orgId }) ?? found.first {
                choose(first)
            } else if let same = found.first(where: { $0.id == business?.id }) {
                business = same
            }
            phase = .signedIn
            openPhotos()
            if let tap = Notifier.shared.waiting { open(tap) }
            await loadChannels()
            await Notifier.shared.tell()
        } catch {
            let problem = Problem(error)
            if problem == .signedOut || problem == .businessGone { return }
            if phase == .starting { startProblem = problem } else { await loadChannels() }
        }
    }

    /// Posts are planned in the business's time, wherever the phone is.
    private func settleZone(_ me: Me) {
        let zone = BusinessZone.named(me.timezoneName, overview?.timezone)
        guard zone != BusinessZone.shared.known else { return }
        BusinessZone.shared.use(zone)
        calendarDay = .now
        changed()
    }

    /// After opening offline there are businesses and notifications still to
    /// catch up with, as soon as anything gets through.
    func catchUp() async {
        let away = left
        left = nil
        guard phase == .signedIn, !isLoading else { return }
        if businesses.isEmpty { await load() } else if let away, away.distance(to: .now) > 20 {
            // back from the website, or after a while: the lists may be old
            if When().calendar.isDate(calendarDay, inSameDayAs: away) { calendarDay = .now }
            changed()
            await loadChannels()
        }
    }

    /// When the app went out of sight.
    @ObservationIgnored var left: Date?

    /// The channels and their names from last time, until the server answers.
    private func showKept() {
        if let kept = cache?.load("channels"), let list: ChannelList = try? API.read(kept.data) { channels.show(list.integrations, from: kept.date) }
        if overview == nil, let kept = cache?.load("phone") { overview = try? API.read(kept.data) }
    }

    func loadChannels() async {
        let api = api, cache = cache
        showKept()
        await channels.load {
            let data = try await api.data("integrations/list")
            let list: ChannelList = try API.read(data)
            cache?.save(data, as: "channels")
            return list.integrations
        }
        if let data = try? await api.data("ours/phone"), let new: PhoneOverview = try? API.read(data) {
            overview = new
            cache?.save(data, as: "phone")
            // they can choose another time zone on the website at any time
            if let me: Me = try? await api.get("user/self"), api.token == self.api.token { settleZone(me) }
        }
        openPhotos()
    }

    /// Tells the photos and the share sheet who is signed in, for which business.
    func openPhotos() {
        guard let person, let business else { return }
        let owner = Owner(person: person, business: business, practice: overview?.practice ?? [], names: overview?.names ?? [:], willHear: Notifier.shared.willHear, zone: BusinessZone.shared.known?.identifier)
        owner.keep()
        photos.open(owner, api: api, cache: cache)
    }

    /// iOS woke the app for photos that weren't all sent.
    func finishPhotos() async {
        if phase == .starting { await start() }
        photos.carryOn()
        while photos.canGoOn, !Task.isCancelled { try? await Task.sleep(for: .milliseconds(300)) }
        // the server's no may not have been dealt with yet
        if photos.isUnfinished, !photos.canGoOn { lost(.signedOut, from: api) }
        await Notifier.shared.finishSaying()
    }

    // MARK: Businesses

    func `switch`(to new: Business) async {
        guard new.id != business?.id else { return }
        choose(new)
        await loadChannels()
    }

    private func choose(_ new: Business) {
        if new.id != business?.id {
            // what was open belongs to the other business, and is on the phone
            writing = nil
            sheet = nil
            photoPage = nil
        }
        business = new
        api.business = new.id
        channels.forget()
        UserDefaults.standard.set(try? JSONEncoder().encode(new), forKey: Kept.business)
        openPhotos()
        changes += 1
    }

    // MARK: Leaving

    func signOut() {
        Notifier.shared.leave(api)
        forget()
        signInNote = nil
    }

    /// The server says we're signed out, or this business is no longer theirs.
    private func lost(_ problem: Problem, from old: API) {
        // a late answer to who was here before says nothing about now
        guard api.token != nil, old.token == api.token else { return }
        if problem == .businessGone {
            guard old.business == api.business else { return }
            writing = nil
            sheet = nil
            photoPage = nil
            retire { $0.draft.business == old.business }
            business = nil
            api.business = nil
            UserDefaults.standard.removeObject(forKey: Kept.business)
            phase = .starting
            Task { await load() }
        } else {
            // we said these would go by themselves. They wait on this phone until the owner is back
            let left = photos.left
            forget()
            signInNote = problem.words
            if let left { photos.refused(left) }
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
        person = nil
        Owner.forget()
        BusinessZone.shared.use(nil)
        photos.close()
        photoPage = nil
        overview = nil
        channels.forget()
        writing = nil
        sheet = nil
        retire { _ in true }
        Notifier.shared.clear()
        Pictures.shared.forget()
        unread = 0
        tab = .home
        phase = .signedOut
    }

    // MARK: Shared by the screens

    func changed() { changes += 1 }

    /// For every list straight away. `business` is the one it was done for: they may be in another by now.
    func changed(_ news: Settled, for business: String?) {
        if business == api.business { settled.append(news) }
        // the copy on the phone may have it among those that wait for a yes
        business.map(DiskCache.init(business:))?.forget("ours/connector")
        changed()
    }

    func deleted(_ post: PostGroup) { changed(Settled(id: post.first.id), for: api.business) }

    /// A channel as the lists have it.
    func summary(ofChannel id: String, kind: String?) -> PostSummary.Channel {
        let channel = channel(id)
        return PostSummary.Channel(id: id, kind: kind ?? channel?.kind ?? "", name: channel?.name ?? "", picture: channel?.picture)
    }

    func countNotices() async {
        if let count: NoticeCount = try? await api.get("notifications") { unread = count.total }
    }

    /// Opens what a notification is about, in the business it belongs to.
    func open(_ tap: Tap) {
        guard phase == .signedIn, !businesses.isEmpty else {
            Notifier.shared.waiting = tap
            Task { await catchUp() }
            return
        }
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
        photoPage = nil
        changed()
        if let photos = tap.photos {
            tab = .home
            return show(photos: photos)
        }
        switch tap.type {
        case "success": queueList = .sent; tab = .queue
        case "fail": queueList = .attention; tab = .queue
        // Home shows them, with why
        case Notifier.notSent: tab = .home
        default:
            tab = .home
            Task {
                // one screen has to be gone before the next can open
                try? await Task.sleep(for: .milliseconds(600))
                // it doesn't say which photos it is about
                await photos.refresh()
                if let ready = photos.news.first { photoPage = .server(ready) } else { sheet = .notices }
            }
        }
    }

    /// From a sheet that has to be gone before the next can open.
    func show(photos id: String) {
        sheet = nil
        Task {
            try? await Task.sleep(for: .milliseconds(600))
            if sheet == nil, writing == nil { photoPage = .server(id) }
        }
    }

    /// Kept on this phone by whoever is signed in, for this business.
    var myDrafts: [Draft] { business.map { drafts.all(business: $0.id, person: person) } ?? [] }

    /// Opens a new post (for the day they pressed). Unfinished ones wait on Home.
    func write(on day: Date? = nil) {
        guard let business, let composer = composer(for: Draft(business: business.id)) else { return }
        if let day {
            let calendar = When().calendar
            let morning = calendar.date(bySettingHour: 9, minute: 0, second: 0, of: day) ?? day
            composer.plan(for: morning > .now ? morning : MoveSheet.nextHour)
        }
        writing = composer
    }

    /// Opens a saved post, with any changes that weren't saved yet.
    func edit(_ post: PostGroup) {
        guard let business else { return }
        let kept = myDrafts.first { $0.original?.group == post.group }
        if let draft = kept ?? Draft(editing: post, business: business.id) { open(draft) }
    }

    /// Opens a draft that is on this phone.
    func open(_ draft: Draft) {
        if let composer = composer(for: draft) { writing = composer }
    }

    /// The one composer of a draft: the same as before while there is one.
    /// None for another business than this one.
    func composer(for draft: Draft) -> Composer? {
        if let same = composers[draft.id], !same.isOver { return same }
        guard draft.business == api.business else { return nil }
        var draft = draft
        draft.person = draft.person ?? person
        let new = Composer(draft, model: self, api: api, store: drafts)
        composers[draft.id] = new
        return new
    }

    func live(resending group: String) -> Composer? { composers.values.first { !$0.isOver && $0.draft.asItIs && $0.draft.original?.group == group } }
    func finished(_ composer: Composer) { composers[composer.id] = nil }

    private func retire(_ which: (Composer) -> Bool) {
        for composer in composers.values where which(composer) {
            composer.retire()
            composers[composer.id] = nil
        }
    }

    func say(_ text: String) {
        toast = Toast(text: text)
        AccessibilityNotification.Announcement(text).post()
    }

    func channel(_ id: String) -> Channel? { channels.value?.first { $0.id == id } }

    /// "Facebook", "Instagram": the kind of channel, in a sentence.
    func kindName(_ kind: String) -> String { overview?.names[kind] ?? String(localized: "this channel") }
    /// The same, on its own.
    func kindTitle(_ kind: String) -> String { overview?.names[kind] ?? String(localized: "Channel") }

    /// "Facebook" while it is the only one of its kind, "Brook Lane Farm Shop on Facebook" when there are more.
    func title(_ id: String, _ kind: String, _ name: String) -> String {
        let own = kindTitle(kind)
        return channels.value?.contains { $0.id != id && kindTitle($0.kind) == own } == true && name != own ? String(localized: "\(name) on \(own)") : own
    }

    /// A practice channel: its posts never leave Kanosena.
    func isPractice(_ kind: String) -> Bool { overview?.kind(kind)?.test == true }
}
