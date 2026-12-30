import Foundation
import Security

enum KeychainStore: Sendable {
    static let service = "works.usual.pulse-macos"
    private enum Account: String, CaseIterable { case serverURL, username, token, selectedWebsiteID }

    private static func save(_ value: String, for account: Account) {
        guard let data = value.data(using: .utf8) else { return }
        let query: [CFString: Any] = [kSecClass: kSecClassGenericPassword, kSecAttrService: service, kSecAttrAccount: account.rawValue]
        var existing: AnyObject?
        let status = SecItemCopyMatching(query as CFDictionary, &existing)
        if status == errSecSuccess {
            SecItemUpdate(query as CFDictionary, [kSecValueData: data] as CFDictionary)
        } else if status == errSecItemNotFound {
            var item = query; item[kSecValueData] = data; SecItemAdd(item as CFDictionary, nil)
        }
    }
    private static func string(for account: Account) -> String? {
        let query: [CFString: Any] = [kSecClass: kSecClassGenericPassword, kSecAttrService: service, kSecAttrAccount: account.rawValue, kSecReturnData: true, kSecMatchLimit: kSecMatchLimitOne]
        var item: AnyObject?
        guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess, let data = item as? Data, let v = String(data: data, encoding: .utf8) else { return nil }
        return v
    }
    private static func delete(for account: Account) {
        SecItemDelete([kSecClass: kSecClassGenericPassword, kSecAttrService: service, kSecAttrAccount: account.rawValue] as CFDictionary)
    }
    static func setServerURL(_ v: String?) { guard let v, !v.isEmpty else { delete(for: .serverURL); return }; save(v, for: .serverURL) }
    static func serverURL() -> String? { string(for: .serverURL) }
    static func deleteServerURL() { delete(for: .serverURL) }
    static func setUsername(_ v: String?) { guard let v, !v.isEmpty else { delete(for: .username); return }; save(v, for: .username) }
    static func username() -> String? { string(for: .username) }
    static func deleteUsername() { delete(for: .username) }
    static func setToken(_ v: String?) { guard let v, !v.isEmpty else { delete(for: .token); return }; save(v, for: .token) }
    static func token() -> String? { string(for: .token) }
    static func deleteToken() { delete(for: .token) }
    static func setSelectedWebsiteID(_ v: String?) { guard let v, !v.isEmpty else { delete(for: .selectedWebsiteID); return }; save(v, for: .selectedWebsiteID) }
    static func selectedWebsiteID() -> String? { string(for: .selectedWebsiteID) }
    static func deleteSelectedWebsiteID() { delete(for: .selectedWebsiteID) }
    static func clearAll() { Account.allCases.forEach { delete(for: $0) } }
}
