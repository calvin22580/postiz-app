import Foundation

/// The owner's words, as the server keeps them: each line is a paragraph,
/// with &, < and > escaped.
enum PostText {
    static func html(_ text: String) -> String {
        text.replacing("\r\n", with: "\n").split(separator: "\n", omittingEmptySubsequences: false)
            .map { "<p>\(escape(String($0)))</p>" }.joined()
    }

    /// The plain words, or nil when there is anything in it this app can't
    /// write back (bold, lists, mentions).
    static func editable(_ html: String) -> String? {
        var rest = html.trimmingCharacters(in: .whitespacesAndNewlines)[...]
        if rest.isEmpty { return "" }
        if !rest.contains("<") { return unescape(String(rest)) }
        var lines: [String] = []
        while !rest.isEmpty {
            guard rest.hasPrefix("<p>"), let end = rest.range(of: "</p>") else { return nil }
            let line = rest[rest.index(rest.startIndex, offsetBy: 3)..<end.lowerBound]
                .replacing(/<br ?\/?>/, with: "\n")
            if line.contains("<") { return nil }
            lines.append(unescape(line))
            rest = rest[end.upperBound...].drop { $0.isWhitespace }
        }
        return lines.joined(separator: "\n")
    }

    /// The words to show, whatever is in them.
    static func reading(_ html: String) -> String {
        if let plain = editable(html) { return plain }
        let text = html.replacing(/<br ?\/?>|<\/(p|li|h[1-6])>/, with: "\n").replacing(/<li>/, with: "• ").replacing(/<[^>]*>/, with: "")
        return unescape(text).trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private static func escape(_ text: String) -> String {
        text.replacing("&", with: "&amp;").replacing("<", with: "&lt;").replacing(">", with: "&gt;")
    }

    private static func unescape(_ text: some StringProtocol) -> String {
        String(text).replacing("&nbsp;", with: " ").replacing("&#39;", with: "'").replacing("&quot;", with: "\"")
            .replacing("&lt;", with: "<").replacing("&gt;", with: ">").replacing("&amp;", with: "&")
    }
}

extension String {
    var isBlank: Bool { allSatisfy(\.isWhitespace) }
}
