import Foundation
import Synchronization

struct Answer: Sendable {
    let status: Int
    let data: Data
    let headers: [String: String]
}

/// Anything that can carry a request, so the tests can answer instead.
protocol Carrier: Sendable {
    func carry(_ request: URLRequest) async throws -> Answer
    func upload(_ body: URL, with request: URLRequest, progress: @escaping @Sendable (Double) -> Void) async throws -> Answer
}

/// It never left this phone, so nothing can have come of it.
struct Unsent: Error {
    let why: any Error

    /// These come before there is a connection at all.
    private static let before: Set<URLError.Code> = [.notConnectedToInternet, .cannotFindHost, .cannotConnectToHost, .dnsLookupFailed, .dataNotAllowed, .internationalRoamingOff]

    /// The count alone may be behind, and a lost connection or a time-out says nothing: it may have arrived.
    static func isSure(_ error: any Error, sent: Int64?) -> Bool {
        sent == 0 && (error as? URLError).map { before.contains($0.code) } == true
    }
}

/// Which businesses the server has said are theirs, since the app was opened.
actor Trust {
    private var known: Set<[String]> = []
    func know(_ businesses: [String], for token: String) { known.formUnion(businesses.map { [token, $0] }) }
    func knows(_ business: String, for token: String) -> Bool { known.contains([token, business]) }
}

/// Every call to the server. Holds the session token and the chosen business
/// and sends them as headers. Nothing here writes to a log.
struct API: Sendable {
    var server: URL
    var token: String?
    var business: String?
    var carrier: any Carrier = WebCarrier.shared
    /// The business on the screen can be the one from last time. Before anything
    /// is sent for it the server has said that it is theirs.
    var trust: Trust?
    /// Told when the server says we're signed out or the business is gone, and
    /// for which session that was.
    var onProblem: @Sendable (Problem, API) -> Void = { _, _ in }

    func get<Value: Decodable & Sendable>(_ path: String, _ query: [String: String] = [:], as type: Value.Type = Value.self) async throws -> Value {
        try Self.read(await data(path, query))
    }

    func data(_ path: String, _ query: [String: String] = [:]) async throws -> Data {
        try checked(await answer("GET", path, query: query)).data
    }

    @discardableResult
    func send(_ method: String, _ path: String, _ body: (some Encodable & Sendable)? = String?.none) async throws -> Answer {
        try checked(await answer(method, path, body: body.map { try JSONEncoder().encode($0) }))
    }

    /// The server's answer whatever its status, for calls that need to tell
    /// one refusal from another (saving a post).
    func answer(_ method: String, _ path: String, query: [String: String] = [:], body: Data? = nil) async throws -> Answer {
        if method != "GET" { try await confirmed() }
        var request = request(method, path, query: query)
        if let body {
            request.httpBody = body
            request.setValue("application/json", forHTTPHeaderField: "content-type")
        }
        return try await carrier.carry(request)
    }

    func confirmed() async throws {
        guard let trust, let token, let business, await !trust.knows(business, for: token) else { return }
        let theirs: [Business] = try await get("user/organizations")
        await trust.know(theirs.map(\.id), for: token)
        guard theirs.contains(where: { $0.id == business }) else {
            onProblem(.businessGone, self)
            throw Problem.businessGone
        }
    }

    func request(_ method: String, _ path: String, query: [String: String] = [:]) -> URLRequest {
        var url = server.appending(path: path)
        if !query.isEmpty { url.append(queryItems: query.sorted { $0.key < $1.key }.map { URLQueryItem(name: $0, value: $1) }) }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 30)
        request.httpMethod = method
        request.httpShouldHandleCookies = false
        if let token { request.setValue(token, forHTTPHeaderField: "auth") }
        if let business { request.setValue(business, forHTTPHeaderField: "showorg") }
        return request
    }

    /// Turns anything but a success into a Problem.
    @discardableResult
    func checked(_ answer: Answer) throws -> Answer {
        if let problem = Self.problem(answer) {
            if problem == .signedOut || problem == .businessGone { onProblem(problem, self) }
            throw problem
        }
        return answer
    }

    static func problem(_ answer: Answer) -> Problem? {
        if answer.status == 401 || answer.headers["logout"] != nil { return .signedOut }
        if answer.status == 403, answer.headers["reload"] == "true" { return .businessGone }
        switch answer.status {
        case 200..<300: return nil
        case 429: return .tooMany
        case 400..<500: return message(answer.data).map { .refused($0, status: answer.status) } ?? .unavailable
        default: return .unavailable
        }
    }

    /// The reason in an answer that isn't a success: `message` as text, a
    /// list or an object with its own, or the whole answer as plain text.
    static func message(_ data: Data) -> String? {
        guard let json = try? JSONDecoder().decode(JSONValue.self, from: data) else {
            let text = String(decoding: data, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
            return text.isEmpty || text.hasPrefix("<") || text.count > 300 ? nil : ServerWords.shown(text)
        }
        func words(_ value: JSONValue) -> String? {
            switch value {
            case .string(let text): text.isEmpty ? nil : text
            case .array(let list): list.lazy.compactMap(words).first
            case .object(let fields): fields["message"].flatMap(words)
            default: nil
            }
        }
        return words(json).map(ServerWords.shown)
    }

    /// Only one that was written for people: an error page has none.
    static func reason(_ answer: Answer) -> String? {
        guard case .object(let fields)? = try? JSONDecoder().decode(JSONValue.self, from: answer.data), case .string(let words)? = fields["message"], !words.isEmpty else { return nil }
        return ServerWords.shown(words)
    }

    /// Whose posts wait for the owner's yes. Off as well when the server doesn't know it yet.
    func signOff() async throws -> SignOff {
        let answer = try await answer("GET", "ours/sign-off")
        return answer.status == 404 ? SignOff() : try Self.read(checked(answer).data)
    }

    static func read<Value: Decodable>(_ data: Data) throws -> Value {
        do { return try ServerDate.decoder.decode(Value.self, from: data) } catch { throw Problem.unavailable }
    }
}

/// The real thing: no cookies, no cache on disk, and never sent on to
/// another address (the token would go with it).
final class WebCarrier: Carrier {
    static let shared = WebCarrier()

    let session: URLSession = {
        let settings = URLSessionConfiguration.ephemeral
        settings.httpCookieAcceptPolicy = .never
        settings.httpShouldSetCookies = false
        settings.httpCookieStorage = nil
        settings.urlCache = nil
        settings.waitsForConnectivity = false
        return URLSession(configuration: settings)
    }()

    func carry(_ request: URLRequest) async throws -> Answer {
        let sending = Sending()
        do {
            let (data, response) = try await session.data(for: request, delegate: sending)
            return Self.answer(data, response)
        } catch where request.httpBody != nil && Unsent.isSure(error, sent: sending.sent) { throw Unsent(why: error) }
    }

    func upload(_ body: URL, with request: URLRequest, progress: @escaping @Sendable (Double) -> Void) async throws -> Answer {
        let (data, response) = try await session.upload(for: request, fromFile: body, delegate: Upload(progress))
        return Self.answer(data, response)
    }

    /// Knows how much of the body has left the phone, as far as the system tells.
    private final class Sending: NSObject, URLSessionTaskDelegate {
        private let task = Mutex<URLSessionTask?>(nil)
        var sent: Int64? { task.withLock { $0?.countOfBytesSent } }
        func urlSession(_ session: URLSession, didCreateTask new: URLSessionTask) { task.withLock { $0 = new } }
        func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest) async -> URLRequest? { nil }
    }

    private final class Upload: NSObject, URLSessionTaskDelegate {
        let progress: @Sendable (Double) -> Void
        init(_ progress: @escaping @Sendable (Double) -> Void) { self.progress = progress }
        func urlSession(_ session: URLSession, task: URLSessionTask, didSendBodyData sent: Int64, totalBytesSent total: Int64, totalBytesExpectedToSend expected: Int64) {
            if expected > 0 { progress(Double(total) / Double(expected)) }
        }
        func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest) async -> URLRequest? { nil }
    }

    static func answer(_ data: Data, _ response: URLResponse) -> Answer {
        let response = response as? HTTPURLResponse
        var headers: [String: String] = [:]
        for (name, value) in response?.allHeaderFields ?? [:] {
            if let name = name as? String, let value = value as? String { headers[name.lowercased()] = value }
        }
        return Answer(status: response?.statusCode ?? 0, data: data, headers: headers)
    }
}
