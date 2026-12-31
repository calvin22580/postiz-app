import CryptoKit
import Foundation

/// The last answers for one business, so the calendar and the queue can still
/// be read offline. Cleared when signing out.
struct DiskCache: Sendable {
    struct Saved: Sendable { let data: Data, date: Date }

    private static let root = URL.cachesDirectory.appending(path: "answers")
    let folder: URL

    init(business: String) { folder = Self.root.appending(path: business) }

    private func file(_ name: String) -> URL {
        let hash = SHA256.hash(data: Data(name.utf8)).map { String(format: "%02x", $0) }.joined()
        return folder.appending(path: hash)
    }

    func save(_ data: Data, as name: String) {
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try? data.write(to: file(name), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    func load(_ name: String) -> Saved? {
        let file = file(name)
        guard let data = try? Data(contentsOf: file),
              let date = try? file.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate else { return nil }
        return Saved(data: data, date: date)
    }

    func forget(_ name: String) { try? FileManager.default.removeItem(at: file(name)) }

    static func clear() { try? FileManager.default.removeItem(at: root) }
}
