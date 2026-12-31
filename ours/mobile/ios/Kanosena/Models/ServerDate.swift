import Foundation

/// The server's times. All are UTC, and one without a zone is UTC too.
enum ServerDate {
    static func parse(_ text: String) -> Date? {
        let full = text.count == 10 ? text + "T00:00:00Z" : hasZone(text) ? text : text + "Z"
        return (try? Date(full, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true)))
            ?? (try? Date(full, strategy: Date.ISO8601FormatStyle()))
    }

    /// "2026-12-30T09:00:00", in UTC, as a save or a move sends it.
    static func wire(_ date: Date) -> String {
        String(date.ISO8601Format().dropLast())
    }

    private static func hasZone(_ text: String) -> Bool {
        text.hasSuffix("Z") || text.dropFirst(11).contains { $0 == "+" || $0 == "-" }
    }

    static let decoder: JSONDecoder = {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .custom { decoder in
            let box = try decoder.singleValueContainer()
            let text = try box.decode(String.self)
            guard let date = parse(text) else {
                throw DecodingError.dataCorruptedError(in: box, debugDescription: "Not a time")
            }
            return date
        }
        return decoder
    }()
}
