import Foundation

/// Why something didn't work, in words for the owner.
enum Problem: Error, Equatable, Sendable {
    case offline
    case signedOut
    case businessGone
    /// The server said no, and why.
    case refused(String, status: Int)
    case tooMany
    /// Signing in has to start again, and the server's words for why.
    case over(String)
    case unavailable
    /// A photo or video this phone can't open.
    case unreadable
    /// This phone couldn't write it down.
    case full
    /// Someone changed the post since it was opened.
    case changed

    var words: String {
        switch self {
        case .offline: String(localized: "You’re offline. Check your connection, then try again.")
        case .signedOut: String(localized: "You’ve been signed out. Sign in again to carry on.")
        case .businessGone: String(localized: "You no longer have access to this business.")
        case .refused(let reason, _), .over(let reason): reason
        case .tooMany: String(localized: "Too many tries. Wait a few minutes, then try again.")
        case .unreadable: String(localized: "This file couldn’t be opened. Try another one.")
        case .full: String(localized: "This phone couldn’t store it. Free up some space, then try again.")
        case .changed: String(localized: "This post was changed since you opened it. Read it again first.")
        case .unavailable: String(localized: "Kanosena isn’t answering properly right now. Try again in a moment.")
        }
    }

    init(_ error: any Error) {
        if let problem = error as? Problem { self = problem }
        else if error is URLError { self = .offline }
        else if error is CocoaError || error is POSIXError { self = .full }
        else { self = .unavailable }
    }
}
