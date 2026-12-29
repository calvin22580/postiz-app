import Foundation

/// What a right password gives: the session, or first a question for a code.
enum SignedIn: Sendable {
    case session(String)
    case code(Ticket)
}

/// Becomes the session together with a code. It is a secret: kept in memory
/// only, and it doesn't say what it is.
struct Ticket: Sendable, CustomStringConvertible, CustomReflectable {
    let value: String
    /// When someone said they lost their phone: until when it still asks.
    let offAt: Date?
    var description: String { "Ticket" }
    var customMirror: Mirror { Mirror(self, children: []) }

    /// What an authenticator app shows, however it was typed or pasted.
    static func isAppCode(_ typed: String) -> Bool {
        typed.filter { !$0.isWhitespace && $0 != "-" }.wholeMatch(of: /[0-9]{6}/) != nil
    }
}

extension API {
    private struct Login: Encodable { let provider = "LOCAL", email: String, password: String }
    private struct Code: Encodable { let ticket: String, code: String }
    private struct Asked: Decodable { let twoStep: Bool, ticket: String, offAt: String? }

    /// Signs in. The server puts the session token in a cookie; it is kept in
    /// the Keychain and nowhere else.
    func signIn(email: String, password: String) async throws -> SignedIn {
        let body = try JSONEncoder().encode(Login(email: email, password: password))
        let answer = try await answer("POST", "auth/login", body: body)
        // only when the server really asks for a code
        if answer.status == 403, let asked = try? JSONDecoder().decode(Asked.self, from: answer.data), asked.twoStep, !asked.ticket.isEmpty {
            return .code(Ticket(value: asked.ticket, offAt: asked.offAt.flatMap(ServerDate.parse)))
        }
        do { return .session(try Self.session(answer)) } catch Problem.refused("Invalid user name or password", let status) {
            // its own words for this are for a developer
            throw Problem.refused(String(localized: "That email and password don’t match. Check them and try again."), status: status)
        }
    }

    /// The second step: the six digits, or a recovery code.
    func signIn(_ ticket: Ticket, code: String) async throws -> String {
        let body = try JSONEncoder().encode(Code(ticket: ticket.value, code: code.trimmingCharacters(in: .whitespacesAndNewlines)))
        let answer = try await answer("POST", "ours/two-step/sign-in", body: body)
        let words = Self.reason(answer)
        switch answer.status {
        case 410: throw Problem.over(words ?? String(localized: "That took too long. Please sign in again."))
        case 429, 503: if let words { throw Problem.refused(words, status: answer.status) }
        default: break
        }
        return try Self.session(answer)
    }

    private static func session(_ answer: Answer) throws -> String {
        if let problem = problem(answer) {
            // a wrong password isn't "you've been signed out"
            throw problem == .signedOut ? Problem.unavailable : problem
        }
        guard let token = sessionToken(answer.headers["set-cookie"]) else { throw Problem.unavailable }
        return token
    }

    /// Several cookies arrive as one line, separated by commas.
    static func sessionToken(_ cookies: String?) -> String? {
        guard let match = cookies?.firstMatch(of: /(?:^|[,;]\s*)auth=([^;,\s]+)/) else { return nil }
        return String(match.1)
    }
}
