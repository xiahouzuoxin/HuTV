import Foundation
import Observation

struct CinemaMatch: Identifiable {
    let source: SearchSource
    let item: MediaItem
    var id: String { item.id }

    static func normalize(_ value: String) -> String {
        value.precomposedStringWithCompatibilityMapping.lowercased().filter { !$0.isWhitespace }
    }

    var kind: String {
        let type = item.category ?? ""
        let series = ["剧集", "连续剧", "电视剧", "美剧", "韩剧", "日剧", "国产剧", "港剧", "台剧", "欧美剧", "海外剧"]
        return series.contains(where: { type.contains($0) }) ? "tv" :
            (type.contains("电影") || type.hasSuffix("片") ? "movie" : "")
    }

    func matches(_ other: CinemaMatch) -> Bool {
        Self.normalize(item.title) == Self.normalize(other.item.title)
            && (item.year ?? "") == (other.item.year ?? "")
            && (kind.isEmpty || other.kind.isEmpty || kind == other.kind)
    }

    var key: String {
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
    private(set) var failures = Set<String>()
    private var lifetime: TimeInterval = 1800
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
        failures.removeAll()
        keyword = ""
        loading = false
    }

    func start(_ text: String, sources: [SearchSource], matching: Bool = false) async {
        guard !Task.isCancelled else { return }
        reset()
        lifetime = matching ? 21600 : 1800
        keyword = text
        remaining = sources
        let current = run
        if !matching {
            var hits = 0
            while hits < 3 && !remaining.isEmpty {
                await more(count: 3 - hits)
                guard current == run, !Task.isCancelled else { return }
                hits = Set(matches.map { $0.source.id }).count
            }
            return
        }
        await more(count: 3)
        guard current == run, !Task.isCancelled else { return }
        if matches.filter({ CinemaMatch.normalize($0.item.title) == CinemaMatch.normalize(text) }).count < 2 {
            await more()
        }
    }

    func all(_ title: String, sources: [SearchSource], refresh: Bool) async {
        reset()
        keyword = title
        lifetime = 21600
        remaining = sources
        await more(count: sources.count, refresh: refresh)
    }

    func more(count: Int = 5, refresh: Bool = false) async {
        guard !Task.isCancelled, !loading, !remaining.isEmpty else { return }
        let current = run
        loading = true
        defer { if run == current { loading = false } }
        let batch = Array(remaining.prefix(count))
        func key(_ source: SearchSource) -> String {
            [source.id, source.provider.source.api, keyword].joined(separator: "\n")
        }
        let pending = batch.filter {
            guard !refresh, let result = Self.cache[key($0)] else { return true }
            return Date().timeIntervalSince(result.date) > lifetime
        }
        let model = SearchModel()
        if !pending.isEmpty { await model.search(keyword, sources: pending, refresh: refresh) }
        guard current == run, !Task.isCancelled else { return }
        var results = [String: [MediaItem]]()
        for group in model.groups {
            results[group.id] = group.items
            guard group.error == nil else { failures.insert(group.id); continue }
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

/// One lookup per detail page. The embedded player and fullscreen sheet share it.
@MainActor @Observable
final class PlaybackOptions {
    private(set) var revision = 0
    private(set) var busy = false
    private(set) var status = ""
    private(set) var editions: [CinemaMatch]?
    private var force = false

    func request(refresh: Bool = false) {
        guard !busy, refresh || editions == nil else { return }
        busy = true
        force = refresh
        revision += 1
    }

    func load(current: CinemaMatch, initial: [CinemaMatch], sources: [SearchSource]) async {
        guard revision > 0, busy else { return }
        defer { busy = false }
        let previous = (editions ?? initial).filter { current.matches($0) }
        let known = Set(previous.map(\.source.id) + [current.source.id])
        let pending = force ? sources : sources.filter { !known.contains($0.id) }
        let search = CinemaSearch()
        await search.all(current.item.title, sources: pending, refresh: force)
        guard !Task.isCancelled else { return }
        var seen = Set<String>()
        let retained = previous.filter { !force || search.failures.contains($0.source.id) }
        editions = ([current] + retained + search.matches.filter { current.matches($0) })
            .filter { seen.insert($0.id).inserted }
        let count = editions?.count ?? 0
        status = "\(count) 个版本"
        if !search.failures.isEmpty { status += " · \(search.failures.count) 个源查询失败" }
        else if force { status += " · 已刷新" }
    }
}
