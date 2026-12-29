import Foundation

/// Where the server and the website are, for the app and its share sheet.
enum Site {
    static let server = address("KanosenaServer")
    static let website = address("KanosenaWebsite")
    /// Where channels are connected.
    static let channels = website.appending(path: "launches")
    static let sourceCode = URL(string: "https://github.com/calvin22580/postiz-app")!
    static let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0.0"

    private static func address(_ key: String) -> URL {
        guard let text = Bundle.main.object(forInfoDictionaryKey: key) as? String, let url = URL(string: text) else {
            preconditionFailure("\(key) is missing from the build settings")
        }
        return url
    }

    /// A picture's address: the server gives a full one, or a path on the website.
    static func address(of path: String) -> URL? {
        path.hasPrefix("/") ? URL(string: path, relativeTo: website)?.absoluteURL : URL(string: path).flatMap { ["http", "https"].contains($0.scheme) ? $0 : nil }
    }
}

/// What the app and its share sheet both use: a folder and a part of the
/// Keychain that only they can open.
enum Shared {
    static let group = "group.com.kanosena.app"
    static let folder = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)?.appending(path: "Library/Application Support")
        ?? URL.applicationSupportDirectory
}
