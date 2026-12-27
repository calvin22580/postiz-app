import Foundation

/// The drafts on this phone and their photos and videos. They stay until
/// they are saved to the server or the owner throws them away, also after
/// signing out.
struct DraftStore: Sendable {
    static let shared = DraftStore(root: URL.applicationSupportDirectory.appending(path: "drafts"))
    let root: URL

    private func folder(_ id: UUID) -> URL { root.appending(path: id.uuidString) }
    func file(_ name: String, of id: UUID) -> URL { folder(id).appending(path: name) }

    func keep(_ draft: Draft) throws {
        try FileManager.default.createDirectory(at: folder(draft.id), withIntermediateDirectories: true)
        try JSONEncoder().encode(draft).write(to: file("draft.json", of: draft.id), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    func remove(_ id: UUID) { try? FileManager.default.removeItem(at: folder(id)) }

    /// Newest first.
    func all(business: String) -> [Draft] {
        let folders = (try? FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: nil)) ?? []
        return folders.compactMap { folder -> (Draft, Date)? in
            let file = folder.appending(path: "draft.json")
            guard let data = try? Data(contentsOf: file), let draft = try? JSONDecoder().decode(Draft.self, from: data), draft.business == business else { return nil }
            let date = try? file.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate
            return (draft, date ?? .distantPast)
        }
        .sorted { $0.1 > $1.1 }.map(\.0)
    }
}
