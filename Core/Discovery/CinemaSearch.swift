import Foundation
import Observation

struct CinemaMatch: Identifiable {
    let source: SearchSource
    let item: MediaItem
    var id: String { item.id }

    static func normalize(_ value: String) -> String {
        value.precomposedStringWithCompatibilityMapping.lowercased().filter { !$0.isWhitespace }
    }

    var key: String {
        let type = item.category ?? ""
        let series = ["剧集", "连续剧", "电视剧", "美剧", "韩剧", "日剧", "国产剧", "港剧", "台剧", "欧美剧", "海外剧"]
        let kind = series.contains(where: { type.contains($0) }) ? "tv" :
            (type.contains("电影") || type.hasSuffix("片") ? "movie" : "")
        return [Self.normalize(item.title), item.year ?? "", kind].joined(separator: "|")
    }

    static func unique(_ matches: [Self]) -> [Self] {
        var seen = Set<String>()
        return matches.filter { seen.insert($0.key).inserted }
    }
}

@MainActor @Observable
final class CinemaSearch {
    private(set) var matches: [CinemaMatch] = []
    private(set) var loading = false
    private(set) var remaining: [SearchSource] = []
    private var keyword = ""
    private var run = UUID()
    private struct Cached {
        let date: Date
        let items: [MediaItem]
    }
    private static var cache: [String: Cached] = [:]
    static func clearCache() { cache.removeAll() }

    func reset() {
        run = UUID()
        matches = []
        remaining = []
        keyword = ""
        loading = false
    }

    func start(_ text: String, sources: [SearchSource]) async {
        guard !Task.isCancelled else { return }
        reset()
        keyword = text
        remaining = sources
        let current = run
        await more(count: 3)
        guard current == run, !Task.isCancelled else { return }
        if matches.filter({ CinemaMatch.normalize($0.item.title) == CinemaMatch.normalize(text) }).count < 2 {
            await more()
        }
    }

    func more(count: Int = 5) async {
        guard !Task.isCancelled, !loading, !remaining.isEmpty else { return }
        let current = run
        loading = true
        defer { if run == current { loading = false } }
        let batch = Array(remaining.prefix(count))
        func key(_ source: SearchSource) -> String {
            [source.id, source.provider.source.api, keyword].joined(separator: "\n")
        }
        let pending = batch.filter {
            guard let result = Self.cache[key($0)] else { return true }
            return Date().timeIntervalSince(result.date) > 1800
        }
        let model = SearchModel()
        if !pending.isEmpty { await model.search(keyword, sources: pending) }
        guard current == run, !Task.isCancelled else { return }
        var results = [String: [MediaItem]]()
        for group in model.groups {
            results[group.id] = group.items
            guard group.error == nil else { continue }
            if Self.cache.count >= 128, let oldest = Self.cache.min(by: { $0.value.date < $1.value.date }) {
                Self.cache.removeValue(forKey: oldest.key)
            }
            Self.cache[key(group.source)] = Cached(date: Date(), items: group.items)
        }
        for source in batch {
            let items = results[source.id] ?? Self.cache[key(source)]?.items ?? []
            matches += items.map { CinemaMatch(source: source, item: $0) }
        }
        remaining.removeFirst(batch.count)
    }
}
