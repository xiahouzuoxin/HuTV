import SwiftUI

struct GuideStation: Identifiable {
    let channel: LiveChannel
    let source: TVBoxLive
    var id: String { CinemaMatch.normalize(channel.name) }

    static func merge(_ lists: [(TVBoxLive, [LiveChannel])]) -> [Self] {
        var indices: [String: Int] = [:]
        var stations: [Self] = []
        for (source, channels) in lists {
            for channel in channels where !channel.streams.isEmpty {
                let station = Self(channel: channel, source: source)
                guard let index = indices[station.id] else {
                    indices[station.id] = stations.count
                    stations.append(station)
                    continue
                }
                let first = stations[index]
                let old = first.channel
                var streams = old.streams
                for stream in channel.streams where !streams.contains(where: { $0.url == stream.url && $0.headers == stream.headers }) {
                    streams.append(stream)
                }
                let merged = LiveChannel(id: old.id, name: old.name, group: old.group, streams: streams, logoURL: old.logoURL ?? channel.logoURL)
                stations[index] = Self(channel: merged, source: first.source)
            }
        }
        return stations
    }
}

struct LiveGuideView: View {
    @Environment(WarehouseStore.self) private var store
    @Environment(HistoryStore.self) private var history
    @State private var stations: [GuideStation] = []
    @State private var selected: GuideStation?
    @State private var fullscreen = false
    @State private var query = ""
    @State private var group = "全部"
    @State private var loading = false
    @State private var revision = UUID()
    @State private var cached: [TVBoxLive: (Date, [LiveChannel])] = [:]
    @FocusState private var focused: Bool
    private var sources: [TVBoxLive] {
        var seen = Set<String>()
        return store.availableWarehouses.flatMap(\.config.lives).filter { seen.insert($0.url).inserted }
    }
    private var visible: [GuideStation] {
        let results = stations.filter { query.isEmpty || $0.channel.name.localizedCaseInsensitiveContains(query) }
        if group == "最近" {
            let byID = Dictionary(uniqueKeysWithValues: results.map { ($0.id, $0) })
            var seen = Set<String>()
            return history.records.compactMap { record -> GuideStation? in
                guard case .live(let channel, _) = record.target else { return nil }
                let key = CinemaMatch.normalize(channel.name)
                return seen.insert(key).inserted ? byID[key] : nil
            }
        }
        return results.filter { group == "全部" || $0.channel.group == group }
    }

    var body: some View {
        let choices = visible
        return PlaybackDetailLayout(isPlaying: selected != nil, fullscreen: $fullscreen) {
            if let selected {
                LivePlayerView(channel: selected.channel, source: selected.source, fullscreen: $fullscreen,
                               onClose: { fullscreen = false; self.selected = nil },
                               previous: { move(-1, choices) }, next: { move(1, choices) })
                    .id(selected.id)
            }
        } detail: {
            VStack(spacing: 10) {
                if let selected {
                    HStack {
                        Button("上一台") { move(-1, choices) }
                        Spacer()
                        Text(selected.channel.name).bold().lineLimit(1)
                        Spacer()
                        Button("下一台") { move(1, choices) }
                    }.disabled(choices.isEmpty)
                }
                TextField("搜索频道", text: $query).focused($focused).textFieldStyle(.roundedBorder)
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack {
                        ForEach(["全部", "最近"] + Set(stations.map(\.channel.group)).subtracting(["", "全部", "最近"]).sorted(), id: \.self) { name in
                            Button(name) { group = name }.buttonStyle(.bordered).tint(group == name ? Color.red : .secondary)
                        }
                    }
                }
                if loading { ProgressView() }
                ScrollView {
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 142), spacing: 10)], spacing: 10) {
                        ForEach(choices) { station in
                            Button { focused = false; selected = station } label: {
                                VStack(alignment: .leading, spacing: 8) {
                                    HStack {
                                        AsyncImage(url: station.channel.logoURL) { image in image.resizable().scaledToFit() }
                                            placeholder: { Image(systemName: "tv") }.frame(width: 48, height: 32)
                                        Spacer()
                                        if selected?.id == station.id { Image(systemName: "waveform").foregroundStyle(.red) }
                                    }
                                    Text(station.channel.name).font(.subheadline.bold()).lineLimit(1)
                                    Text(station.channel.group).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                                }.padding(12)
                                    .background(selected?.id == station.id ? Color.red.opacity(0.2) : Color.white.opacity(0.08),
                                                in: RoundedRectangle(cornerRadius: 12))
                            }.buttonStyle(.plain)
                        }
                    }
                    if !loading && choices.isEmpty {
                        ContentUnavailableView("暂无频道", systemImage: "tv", description: Text("可切换分组、清除搜索或下拉刷新。"))
                    }
                }.refreshable { await load(force: true) }
            }.padding(.horizontal).padding(.top, 8)
        }
        .navigationTitle("在线直播").navigationBarTitleDisplayMode(.inline)
        .toolbar(fullscreen ? .hidden : .visible, for: .navigationBar, .tabBar)
        .task(id: sources) { await load() }
    }

    private func move(_ offset: Int, _ list: [GuideStation]) {
        guard !list.isEmpty else { return }
        let index = list.firstIndex { $0.id == selected?.id } ?? (offset > 0 ? -1 : 0)
        selected = list[(index + offset + list.count) % list.count]
    }

    @MainActor private func load(force: Bool = false) async {
        let run = UUID()
        revision = run
        loading = true
        let current = sources
        cached = cached.filter { current.contains($0.key) }
        if let selected, !current.contains(selected.source) { self.selected = nil; fullscreen = false }
        let pending = current.filter { force || Date().timeIntervalSince(cached[$0]?.0 ?? .distantPast) > 43200 }
        func update() {
            stations = GuideStation.merge(current.compactMap { source in cached[source].map { (source, $0.1) } })
        }
        update()
        await withTaskGroup(of: (TVBoxLive, [LiveChannel]?).self) { tasks in
            var iterator = pending.makeIterator()
            func enqueue() {
                if let source = iterator.next() {
                    tasks.addTask { (source, try? await LivePlaylistLoader().load(from: source)) }
                }
            }
            for _ in 0..<3 { enqueue() }
            for await (source, channels) in tasks {
                guard !Task.isCancelled, run == revision else { tasks.cancelAll(); break }
                if let channels { cached[source] = (Date(), channels); update() }
                enqueue()
            }
        }
        if revision == run { loading = false }
    }
}
