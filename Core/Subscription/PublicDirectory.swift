import Foundation
import CryptoKit
import Observation

@MainActor @Observable
final class PublicDirectory {
    struct Entry: Codable { let name: String; let url: String }
    private struct Manifest: Decodable {
        let schema: Int
        let version: String
        let files: [String: String]
    }
    private struct Snapshot: Codable {
        let version: String
        let warehouses: [Warehouse]
    }
    private let defaults: UserDefaults
    private var snapshot: Snapshot?
    private(set) var busy = false
    private(set) var status = ""
    var enabled: Bool {
        didSet { defaults.set(enabled, forKey: "directory.enabled") }
    }
    var entries: [Warehouse] { enabled ? snapshot?.warehouses ?? [] : [] }

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        enabled = defaults.object(forKey: "directory.enabled") as? Bool ?? true
        if let data = defaults.data(forKey: "directory.snapshot") {
            snapshot = try? JSONDecoder().decode(Snapshot.self, from: data)
        }
    }

    static func accepts(_ entry: Entry, live: Bool) -> Bool {
        let hosts = ["api.tiankongapi.com", "collect.wolongzy.cc", "www.feisuzyapi.com", "cj.ffzyapi.com",
                     "api.apibdzy.com", "hhzyapi.com", "www.huyaapi.com", "m3u8.apiyhzy.com"]
        let groups = ["documentary", "science", "education", "music", "sports", "travel"]
        let urls = live ? groups.map { "https://iptv-org.github.io/iptv/categories/\($0).m3u" }
                        : hosts.map { "https://\($0)/api.php/provide/vod/" }
        return urls.contains(entry.url) && (1...60).contains(entry.name.trimmingCharacters(in: .whitespacesAndNewlines).count)
            && entry.name.rangeOfCharacter(from: .controlCharacters.union(CharacterSet(charactersIn: "<>"))) == nil
    }

    private func fetch(_ file: String) async throws -> Data {
        let root = "https://raw.githubusercontent.com/xiahouzuoxin/HuTV/source-data/"
        let request = URLRequest(url: URL(string: root + file + ".json")!, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 12)
        return try await BoundedHTTPClient().data(for: request, maximumBytes: 65536).0
    }

    func refresh(force: Bool = false) async {
        guard enabled, !busy else { return }
        if !force, let date = defaults.object(forKey: "directory.checked") as? Date,
           Date().timeIntervalSince(date) < 86400 { return }
        busy = true
        defer { busy = false }
        do {
            let data = try await fetch("manifest")
            let manifest = try JSONDecoder().decode(Manifest.self, from: data)
            guard manifest.schema == 1, manifest.version.count == 64,
                  manifest.version.allSatisfy(\.isHexDigit) else { throw URLError(.cannotParseResponse) }
            if manifest.version != snapshot?.version {
                var result = [Warehouse]()
                for key in ["vod", "live"] {
                    let bytes = try await fetch(key)
                    let hash = SHA256.hash(data: bytes).map { String(format: "%02x", $0) }.joined()
                    guard manifest.files[key] == hash else { throw URLError(.badServerResponse) }
                    let entries = try JSONDecoder().decode([Entry].self, from: bytes)
                    guard entries.count <= 100 else { throw URLError(.cannotParseResponse) }
                    for entry in entries {
                        let live = key == "live"
                        guard Self.accepts(entry, live: live), let url = URL(string: entry.url) else {
                            throw URLError(.badURL)
                        }
                        let config = live ? TVBoxConfig(lives: [TVBoxLive(name: entry.name, url: entry.url)])
                            : TVBoxConfig(sites: [TVBoxSite(key: "cms", name: entry.name, api: entry.url)])
                        let id = snapshot?.warehouses.first { $0.configURL == url }?.id ?? UUID()
                        result.append(Warehouse(id: id, name: entry.name, kind: live ? .live : .cms, configURL: url, config: config))
                    }
                }
                try Task.checkCancellation()
                guard !result.isEmpty else { throw URLError(.cannotParseResponse) }
                let fresh = Snapshot(version: manifest.version, warehouses: result)
                defaults.set(try JSONEncoder().encode(fresh), forKey: "directory.snapshot")
                snapshot = fresh
            }
            try Task.checkCancellation()
            status = "公共目录已是最新版本"
            defaults.set(Date(), forKey: "directory.checked")
        } catch {
            guard !Task.isCancelled else { return }
            status = "更新失败，继续使用本机片源"
            defaults.set(Date(), forKey: "directory.checked")
        }
    }
}

extension WarehouseStore {
    var availableWarehouses: [Warehouse] {
        var seen = Set(warehouses.map { DefaultSubscriptions.canonicalKey($0.configURL) })
        return warehouses + directory.entries.filter { seen.insert(DefaultSubscriptions.canonicalKey($0.configURL)).inserted }
    }

    var cinemaSources: [SearchSource] {
        var seen = Set<String>()
        return availableWarehouses.flatMap { warehouse in
            warehouse.config.sites.compactMap { site -> SearchSource? in
                guard let provider = ContentProviderFactory.make(for: site, namespace: warehouse.id.uuidString),
                      seen.insert(provider.id).inserted else { return nil }
                return SearchSource(provider: provider, title: warehouse.config.sites.count == 1 ? warehouse.name : site.name)
            }
        }
    }
}
