import Foundation

/// Keeps playback within the selected line, in the order supplied by the source.
struct EpisodeQueue {
    let episodes: [MediaEpisode]
    private(set) var index: Int

    init(episodes: [MediaEpisode], selected: MediaEpisode) {
        let lineEpisodes = episodes.filter { $0.line == selected.line }
        if let index = lineEpisodes.firstIndex(where: { $0.id == selected.id }) {
            self.episodes = lineEpisodes
            self.index = index
        } else {
            self.episodes = [selected]
            self.index = 0
        }
    }

    var current: MediaEpisode { episodes[index] }
    var hasPrevious: Bool { index > 0 }
    var hasNext: Bool { index + 1 < episodes.count }

    @discardableResult mutating func retreat(before episodeID: String) -> Bool {
        guard current.id == episodeID, hasPrevious else { return false }
        index -= 1
        return true
    }

    @discardableResult mutating func advance(after episodeID: String) -> Bool {
        guard current.id == episodeID, hasNext else { return false }
        index += 1
        return true
    }
}

extension MediaEpisode {
    private static let seasonPattern = try! NSRegularExpression(
        pattern: #"第\s*([一二三四五六七八九十百0-9]+)\s*季|\bS([0-9]+)\s*E[0-9]+"#, options: .caseInsensitive)
    private static let numberPattern = try! NSRegularExpression(pattern: #"^(?:第)?([0-9]+)(?:集|话)?$"#)

    var seasonLabel: String {
        let text = name as NSString
        guard let match = Self.seasonPattern.firstMatch(in: name, range: NSRange(location: 0, length: text.length)) else { return "其他" }
        let raw = text.substring(with: match.range(at: match.range(at: 1).location == NSNotFound ? 2 : 1))
        return "第" + (Int(raw).map(String.init) ?? raw) + "季"
    }

    var episodeKey: String {
        let clean = CinemaMatch.normalize(name)
        let text = clean as NSString
        if let match = Self.numberPattern.firstMatch(in: clean, range: NSRange(location: 0, length: text.length)),
           let number = Int(text.substring(with: match.range(at: 1))) { return "number:\(number)" }
        return "title:\(clean)"
    }
}
