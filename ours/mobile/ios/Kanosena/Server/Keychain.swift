import Foundation
import Security

/// The one place the session token is kept. It never leaves this phone, in a
/// backup or otherwise. The share sheet reads the session from here too.
struct Keychain: Sendable {
    static let session = Keychain(account: "session")
    /// A session that was left offline, until the server has been told.
    static let leaving = Keychain(account: "leaving")

    let account: String

    private var item: [CFString: Any] {
        [kSecClass: kSecClassGenericPassword, kSecAttrService: "com.kanosena.app", kSecAttrAccount: account, kSecAttrAccessGroup: Shared.group]
    }

    func save(_ token: String) -> Bool {
        remove()
        var new = item
        new[kSecValueData] = Data(token.utf8)
        new[kSecAttrAccessible] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        return SecItemAdd(new as CFDictionary, nil) == errSecSuccess
    }

    func load() -> String? {
        var query = item
        query[kSecReturnData] = true
        var found: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &found) == errSecSuccess, let data = found as? Data else { return nil }
        return String(decoding: data, as: UTF8.self)
    }

    func remove() { SecItemDelete(item as CFDictionary) }
}
