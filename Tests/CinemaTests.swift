import XCTest
@testable import HuTV

private actor SearchCounter {
    private var count = 0
    func increment() { count += 1 }
    func total() -> Int { count }
}

private struct CinemaProvider: ContentProvider {
    let id: String
    let counter: SearchCounter
    let source = TVBoxSite(key: "cms", name: "测试", api: "https://example.org/api.php/provide/vod/")
    func categories() async throws -> [MediaCategory] { [] }
    func items(categoryID: String?, page: Int) async throws -> [MediaItem] { [] }
    func search(keyword: String) async throws -> [MediaItem] {
        await counter.increment()
        if keyword == "无结果" { return [] }
        if keyword == "稀少" && !["0", "1", "9"].contains(id) { return [] }
        return [MediaItem(id: id, sourceID: id, title: keyword, posterURL: nil, detailID: "1")]
    }
    func detail(id: String) async throws -> MediaDetail { throw URLError(.badServerResponse) }
}

final class CinemaTests: XCTestCase {
    @MainActor func testAutomaticSearchBudgetAndCache() async {
        CinemaSearch.clearCache()
        let counter = SearchCounter()
        let sources = (0..<15).map { SearchSource(provider: CinemaProvider(id: String($0), counter: counter), title: "源") }
        let model = CinemaSearch()
        await model.start("影片", sources: sources)
        XCTAssertEqual(model.matches.count, 3)
        XCTAssertEqual(model.remaining.count, 12)
        await model.start("影片", sources: sources)
        let cached = await counter.total()
        XCTAssertEqual(cached, 3)
        await model.start("无结果", sources: sources)
        XCTAssertTrue(model.remaining.isEmpty)
        await model.start("稀少", sources: sources)
        XCTAssertEqual(model.matches.map { $0.source.id }, ["0", "1", "9"])
        XCTAssertEqual(model.remaining.count, 5)
        let total = await counter.total()
        XCTAssertEqual(total, 28)
        CinemaSearch.clearCache()
    }

    func testTitleGroupingSeparatesYearsAndTypes() throws {
        let source = SearchSource(provider: CinemaProvider(id: "a", counter: SearchCounter()), title: "源")
        func result(_ name: String, _ year: String, _ category: String) -> CinemaMatch {
            CinemaMatch(source: source, item: MediaItem(id: UUID().uuidString, sourceID: "a", title: name,
                                                       posterURL: nil, detailID: "1", year: year, category: category))
        }
        let matches = [result("Ａ B", "2023", "喜剧片"), result("ab", "2023", "电影"),
                       result("ab", "2024", "电影"), result("ab", "2023", "国产剧")]
        XCTAssertEqual(CinemaMatch.unique(matches).count, 3)
        let data = Data(#"{"id":"1","sourceID":"a","title":"旧记录","detailID":"1"}"#.utf8)
        XCTAssertNil(try JSONDecoder().decode(MediaItem.self, from: data).year)
    }

    func testSeasonsAndEpisodeIdentity() {
        func episode(_ name: String) -> MediaEpisode { MediaEpisode(id: name, name: name, url: "", line: "线路2") }
        XCTAssertEqual(episode("第 01 集").episodeKey, episode("1话").episodeKey)
        XCTAssertNotEqual(episode("第2集").episodeKey, episode("第12集").episodeKey)
        XCTAssertEqual(episode("S02E01").seasonLabel, "第2季")
        XCTAssertEqual(episode("第二季 第3集").seasonLabel, "第二季")
        XCTAssertEqual(episode("第42集").seasonLabel, "其他")
        XCTAssertNotEqual(episode("S02E01").episodeKey, episode("S01E01").episodeKey)
    }

    func testMergedStationKeepsDifferentStreamHeaders() {
        let source = TVBoxLive(name: "测试", url: "https://example.org/playlist")
        func channel(_ name: String, _ referer: String) -> LiveChannel {
            let stream = LiveStream(url: URL(string: "https://example.org/live.m3u8")!, name: nil, headers: ["Referer": referer])
            return LiveChannel(id: name, name: name, group: "新闻", streams: [stream], logoURL: nil)
        }
        let stations = GuideStation.merge([(source, [channel("TV 1", "A")]), (source, [channel("tv1", "A"), channel("TV1", "B")])])
        XCTAssertEqual(stations.count, 1)
        XCTAssertEqual(stations.first?.channel.streams.count, 2)
    }

    @MainActor func testPublicDirectoryUsesExplicitEndpoints() async {
        let url = "https://iptv-org.github.io/iptv/categories/music.m3u"
        XCTAssertTrue(PublicDirectory.accepts(.init(name: "音乐", url: url), live: true))
        XCTAssertFalse(PublicDirectory.accepts(.init(name: "音乐", url: url), live: false))
        XCTAssertFalse(PublicDirectory.accepts(.init(name: "音乐", url: url + "?extra=1"), live: true))
        XCTAssertFalse(PublicDirectory.accepts(.init(name: "恶意", url: "https://example.org/live"), live: true))
    }
}

private actor RefreshCMSClient: HTTPDataLoading {
    private var requests: [URLRequest] = []
    func captured() -> [URLRequest] { requests }
    func data(for request: URLRequest, maximumBytes: Int, additionalValidStatusCodes: Set<Int>) async throws -> (Data, HTTPURLResponse) {
        requests.append(request)
        let fresh = request.cachePolicy == .reloadIgnoringLocalCacheData
        let empty = fresh && request.url?.host == "s2.example.org"
        let body = empty ? #"{"list":[]}"# : #"{"list":[{"vod_id":"1","vod_name":"电影","vod_year":"2026","type_name":"电影"},{"vod_id":"2","vod_name":"电影","vod_year":"1999","type_name":"电影"}]}"#
        return (Data(body.utf8), HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!)
    }
}

extension CinemaTests {
    @MainActor func testPlaybackOptionsRefreshIncludesCurrentSourceAndReplacesResults() async throws {
        CinemaSearch.clearCache()
        defer { CinemaSearch.clearCache() }
        let client = RefreshCMSClient()
        let sources = (0..<13).map { i -> SearchSource in
            let site = TVBoxSite(key: "cms", name: "源", api: "https://s\(i).example.org/api")
            return SearchSource(provider: StandardCMSProvider(id: "s\(i)", source: site, client: client), title: "源")
        }
        let search = CinemaSearch()
        await search.start("电影", sources: sources)
        let current = try XCTUnwrap(search.matches.first)
        let options = PlaybackOptions()
        options.request()
        await options.load(current: current, initial: search.matches, sources: sources)
        XCTAssertEqual(options.editions?.count, 13)
        options.request()
        XCTAssertFalse(options.busy)
        let initial = await client.captured()
        XCTAssertEqual(initial.count, 13)
        options.request(refresh: true)
        options.request(refresh: true)
        XCTAssertEqual(options.revision, 2)
        await options.load(current: current, initial: search.matches, sources: sources)
        let all = await client.captured()
        XCTAssertEqual(all.count, 26)
        XCTAssertEqual(Set(all.suffix(13).compactMap { $0.url?.host }).count, 13)
        XCTAssertTrue(all.suffix(13).allSatisfy { $0.value(forHTTPHeaderField: "Cache-Control") == "no-cache" })
        XCTAssertEqual(options.editions?.count, 12)
        XCTAssertFalse(options.editions!.contains { $0.source.id == "s2" })
        await search.all("电影", sources: sources, refresh: false)
        let after = await client.captured()
        XCTAssertEqual(after.count, 26)
        XCTAssertFalse(search.matches.contains { $0.source.id == "s2" })
    }
}
