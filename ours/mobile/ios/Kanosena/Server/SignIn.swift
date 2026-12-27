import Foundation

extension API {
    private struct Login: Encodable { let provider = "LOCAL", email: String, password: String }

    /// Signs in and answers with the session token, which the server puts in
    /// a cookie. It is kept in the Keychain and nowhere else.
    func signIn(email: String, password: String) async throws -> String {
        let body = try JSONEncoder().encode(Login(email: email, password: password))
        let answer = try await answer("POST", "auth/login", body: body)
        if let problem = Self.problem(answer) {
            // a wrong password isn't "you've been signed out"
            throw problem == .signedOut ? Problem.unavailable : problem
        }
        guard let token = Self.sessionToken(answer.headers["set-cookie"]) else { throw Problem.unavailable }
        return token
    }

    /// Several cookies arrive as one line, separated by commas.
    static func sessionToken(_ cookies: String?) -> String? {
        guard let match = cookies?.firstMatch(of: /(?:^|[,;]\s*)auth=([^;,\s]+)/) else { return nil }
        return String(match.1)
    }
}
