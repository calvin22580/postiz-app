import Foundation

/// The server's own sentences, as the app may show them. Apple doesn't let an
/// app send people somewhere else to buy, so the sentences that name our plan
/// page are left out (ours/docs/phone-apps.md, "Never pointing to a plan").
@propertyWrapper
struct ServerWords: Decodable, Hashable, Sendable {
    let wrappedValue: String?

    init(wrappedValue: String?) { self.wrappedValue = wrappedValue.map(Self.shown) }
    init(from decoder: any Decoder) throws {
        let box = try decoder.singleValueContainer()
        self.init(wrappedValue: box.decodeNil() ? nil : try box.decode(String.self))
    }

    // a full stop with something right behind it, as in £9.50 or a web address, ends nothing
    private static let planPage = #"(?:^|(?<=[.!?])\s+|\n+)(?:[^.!?\n]|[.!?](?=\S))*\bPlan and usage\b(?:[^.!?\n]|[.!?](?=\S))*[.!?]?"#

    static func shown(_ text: String) -> String {
        guard text.contains("Plan and usage") else { return text }
        let rest = text.replacingOccurrences(of: planPage, with: "", options: .regularExpression).trimmingCharacters(in: .whitespacesAndNewlines)
        return rest.isEmpty ? String(localized: "This isn’t included in your plan just now.") : rest
    }

    /// Some of its sentences have a channel's own name for itself, as in "posting on linkedin-page". The owner's words after them stay as they are.
    static func named(_ text: String, _ names: [String: String]) -> String {
        let (ours, post) = parts(text)
        let said = ours.replacing(/(?i)\b((?:post|posted|posting|comments|published|sent) (?:on|to) |refresh your )([a-z][a-z-]*)/) { found in
            found.1 + (names[found.2.lowercased()] ?? String(found.2))
        }
        return said + post
    }

    /// What it says itself, and the owner's own words after that, if there are any.
    static func parts(_ text: String) -> (ours: String, post: String) {
        let end = text.range(of: "The post: “")?.lowerBound ?? text.endIndex
        return (String(text[..<end]), String(text[end...]))
    }

    /// The server's reasons don't all end in a full stop.
    static func full(_ text: String) -> String { text.isEmpty || ".!?".contains(text.last!) ? text : text + "." }
}

extension KeyedDecodingContainer {
    func decode(_ type: ServerWords.Type, forKey key: Key) throws -> ServerWords {
        try decodeIfPresent(type, forKey: key) ?? ServerWords(wrappedValue: nil)
    }
}
