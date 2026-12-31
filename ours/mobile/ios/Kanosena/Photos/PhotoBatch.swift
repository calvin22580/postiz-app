import Foundation

/// Photos on their way to becoming posts. It is on the phone before anything
/// is sent, and stays until the server has answered.
struct PhotoBatch: Codable, Identifiable, Equatable, Sendable {
    struct Photo: Codable, Identifiable, Equatable, Sendable {
        var id = UUID()
        /// As the phone gave it, until it is made ready.
        var source: String?
        var file: String?
        var uploaded: PostMedia?
    }

    /// The post of an earlier batch that this one is written for again.
    struct Place: Codable, Equatable, Sendable { let batch: String, post: String }

    /// The owner's yes: everything that was on the screen when they pressed
    /// the button, and the name the server knows it by. Never changed after.
    struct Press: Codable, Equatable, Sendable {
        var id: String
        var at: Date
        var zone: String
        let about: String?
        let channels: [String]?
        let everyDays: Int?
        let askPeople: Bool?
        var askAll: Bool?
        /// The batch this one takes the place of.
        var instead: String?
        /// It may have arrived: ask before sending it again.
        var tried = false
    }

    /// A yes that was never answered and that the owner took back to change
    /// something: it may have arrived all the same.
    struct Before: Codable, Equatable, Sendable { let press: Press, body: Data }

    var id = UUID()
    let person: String
    /// Empty when it was for a business that isn't theirs any more: the next
    /// one they open can have the photos.
    var business: String
    var photos: [Photo] = []
    var note = ""
    var about: String?
    var channels: [String]?
    var everyDays: Int?
    var askPeople: Bool?
    var askAll: Bool?
    var replaces: Place?
    /// What the owner was asked, when this is for a post that was held back.
    var question: String?
    /// It was only left out, so it can go without a word more.
    var isOptional: Bool?
    var press: Press?
    var before: Before?
    /// Why the server said no to it, until it is pressed again.
    var refusal: String?
    /// The server has it. What is left here is only for trying again.
    var landed = false
    var made = Date.now
    /// Made in the share sheet, which may still be copying them.
    var isShared: Bool?

    var isTyped: Bool { !note.isBlank || about?.isBlank == false }
    var isReady: Bool { !photos.isEmpty && photos.allSatisfy { $0.file != nil || $0.uploaded != nil } }
    var readied: Int { photos.count { $0.file != nil || $0.uploaded != nil } }
    var sent: Int { photos.count { $0.uploaded != nil } }
}

/// The batches on this phone. The app and its share sheet use the same ones.
struct PhotoStore: Sendable {
    static let shared = PhotoStore(root: Shared.folder.appending(path: "photos"))
    let root: URL

    private func folder(_ id: UUID) -> URL { root.appending(path: id.uuidString) }
    func file(_ name: String, of id: UUID) -> URL { folder(id).appending(path: name) }

    func keep(_ batch: PhotoBatch) throws {
        try FileManager.default.createDirectory(at: folder(batch.id), withIntermediateDirectories: true)
        try JSONEncoder().encode(batch).write(to: file("batch.json", of: batch.id), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    func take(_ source: URL, as name: String, for id: UUID) throws {
        try FileManager.default.createDirectory(at: folder(id), withIntermediateDirectories: true)
        // one that couldn't be written down before is still there
        drop(name, of: id)
        try FileManager.default.moveItem(at: source, to: file(name, of: id))
    }

    var isFull: Bool { (try? URL.temporaryDirectory.resourceValues(forKeys: [.volumeAvailableCapacityKey]).volumeAvailableCapacity).map { $0 < 20_000_000 } ?? false }
    func drop(_ name: String, of id: UUID) { try? FileManager.default.removeItem(at: file(name, of: id)) }
    func has(_ id: UUID) -> Bool { FileManager.default.fileExists(atPath: file("batch.json", of: id).path(percentEncoded: false)) }
    func remove(_ id: UUID) { try? FileManager.default.removeItem(at: folder(id)) }

    /// As the app or the share sheet wrote it last.
    func kept(_ id: UUID) -> PhotoBatch? {
        (try? Data(contentsOf: file("batch.json", of: id))).flatMap { try? JSONDecoder().decode(PhotoBatch.self, from: $0) }
    }

    /// The oldest first, so that they are sent in the order they were made.
    func all(person: String) -> [PhotoBatch] {
        let folders = (try? FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: nil)) ?? []
        return folders.compactMap { folder in
            UUID(uuidString: folder.lastPathComponent).flatMap(kept).flatMap { $0.person == person ? $0 : nil }
        }
        .sorted { $0.made < $1.made }
    }

    // MARK: Which finished ones were looked at

    private struct Looked: Codable { var since: Date, ids: [String] }
    private func looked(_ owner: Owner) -> URL { root.appending(path: "looked-\(owner.person)-\(owner.business.id).json") }

    private func read(_ owner: Owner) -> Looked {
        if let data = try? Data(contentsOf: looked(owner)), let kept = try? JSONDecoder().decode(Looked.self, from: data) { return kept }
        // what finished before this phone knew about any of it is old news
        let new = Looked(since: .now, ids: [])
        write(new, owner)
        return new
    }

    private func write(_ new: Looked, _ owner: Owner) {
        try? FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        try? JSONEncoder().encode(new).write(to: looked(owner), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    func isNews(_ batch: PhotoSetup.Batch, for owner: Owner) -> Bool {
        let looked = read(owner)
        return batch.finishedAt.map { $0 > looked.since } ?? false && !looked.ids.contains(batch.id)
    }

    func wasLooked(at id: String, for owner: Owner) -> Bool { read(owner).ids.contains(id) }

    func look(at id: String, for owner: Owner) {
        var looked = read(owner)
        guard !looked.ids.contains(id) else { return }
        looked.ids = looked.ids.suffix(49) + [id]
        write(looked, owner)
    }
}

/// Who is signed in on this phone and for which business, for the share sheet
/// and for knowing whose photos these are. The session itself is only in the
/// Keychain.
struct Owner: Codable, Equatable, Sendable {
    let person: String
    let business: Business
    /// The kinds of channel whose posts never leave Kanosena.
    var practice: [String] = []
    /// What each kind of channel is called.
    var names: [String: String] = [:]
    /// Whether this phone would say that the posts are ready.
    var willHear = false
    /// The business's time zone, for opening with no signal and for the share sheet.
    var zone: String?

    private static let file = Shared.folder.appending(path: "owner.json")

    static func load() -> Owner? { (try? Data(contentsOf: file)).flatMap { try? JSONDecoder().decode(Owner.self, from: $0) } }
    static func forget() { try? FileManager.default.removeItem(at: file) }
    func keep() {
        try? FileManager.default.createDirectory(at: Shared.folder, withIntermediateDirectories: true)
        try? JSONEncoder().encode(self).write(to: Self.file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }
}
