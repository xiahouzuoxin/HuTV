import SwiftUI

struct LivePlayerView: View {
    @Environment(HistoryStore.self) private var history
    let channel: LiveChannel
    let source: TVBoxLive
    var fullscreen: Binding<Bool>? = nil
    var onClose: (() -> Void)? = nil
    var previous: (() -> Void)? = nil
    var next: (() -> Void)? = nil
    @State private var automatic = true
    @State private var retries = 0
    @State private var selectedLine = 0
    @State private var activeChannel: LiveChannel?
    @State private var activeSource: TVBoxLive?
    @State private var playbackRevision = UUID()
    @State private var showingSourcePicker = false
    @State private var recorded = false
    @State private var epgDay = ""
    @State private var epgKey = ""
    @State private var epgCache: [EPGProgram] = []
    @State private var programs: [EPGProgram] = []

    var body: some View {
        let channel = activeChannel ?? self.channel
        let source = activeSource ?? self.source
        let run = playbackRevision
        let programInfo = programs.first.map { "\($0.start)–\($0.end)  \($0.title)" }
        PlayerPage(title: channel.name, subtitle: source.name, programInfo: programInfo,
                   kind: .live, isChoosingSource: showingSourcePicker, onSwitchSource: { showingSourcePicker = true }, fullscreen: fullscreen, onClose: onClose) { controls in

            if channel.streams.indices.contains(selectedLine) {
                NativePlayerView(resource: PlaybackResource(url: channel.streams[selectedLine].url,
                                                            headers: channel.streams[selectedLine].headers), controlsVisible: controls, onProgress: { _, _ in
                    if playbackRevision == run && !recorded {
                        history.record(.live(channel: channel, source: source), position: 0, duration: 0)
                        recorded = true
                    }
                }, onPrevious: previous, onNext: next, canPrevious: previous != nil, canNext: next != nil,
                   isLive: true, onReload: {
                    if fullscreen != nil {
                        let stream = channel.streams[selectedLine]
                        return PlaybackResource(url: stream.url, headers: stream.headers)
                    }
                    let channels = try await LivePlaylistLoader().load(from: source)
                    guard let fresh = channels.first(where: { $0.id == channel.id || ($0.name == channel.name && $0.group == channel.group) }),
                          !fresh.streams.isEmpty else { throw LivePlaylistError.emptyPlaylist }
                    let stream = fresh.streams[min(selectedLine, fresh.streams.count - 1)]
                    return PlaybackResource(url: stream.url, headers: stream.headers)
                }, onFailure: {
                    guard automatic, !showingSourcePicker, run == playbackRevision,
                          retries < min(3, channel.streams.count - 1) else { return }
                    retries += 1
                    selectedLine = (selectedLine + 1) % channel.streams.count
                    playbackRevision = UUID()
                })
                .id(run)
            } else {
                Text("此频道没有可播放线路，请切换源。")
                    .foregroundStyle(.white).frame(maxWidth: .infinity, maxHeight: .infinity)
                    .contentShape(Rectangle())
                    .onTapGesture { withAnimation { controls.wrappedValue.toggle() } }
            }
        }
        .task(id: run) {
            while !Task.isCancelled {
                await loadEPG(channel: channel, source: source)
                do { try await Task.sleep(for: .seconds(60)) } catch { return }
            }
        }
        .sheet(isPresented: $showingSourcePicker) {
            LiveSourcePicker(automatic: $automatic, channel: channel, source: source, selectedLine: selectedLine) { selection in
                guard selection.channel.streams.indices.contains(selection.line) else { return }
                automatic = false
                retries = 0
                activeChannel = selection.channel
                activeSource = selection.source
                selectedLine = selection.line
                recorded = false
                programs = []
                playbackRevision = UUID()
                showingSourcePicker = false
            }
        }
    }

    @MainActor private func loadEPG(channel: LiveChannel, source: TVBoxLive) async {
        guard let template = source.epg, !template.isEmpty else { return }
        let day = Date().formatted(.iso8601.year().month().day().dateSeparator(.dash))
        let key = template + "|" + channel.name
        if epgDay != day || epgKey != key {
            let loaded = (try? await EPGLoader().load(template: template, channelName: channel.name)) ?? []
            guard !Task.isCancelled else { return }
            epgCache = loaded; epgDay = day; epgKey = key
        }
        let loaded = epgCache
        let formatter = DateFormatter()
        formatter.dateFormat = "HH:mm"
        let now = formatter.string(from: .now)
        if let index = loaded.firstIndex(where: { $0.start <= now && now < $0.end }) {
            programs = Array(loaded[index...])
        } else { programs = loaded.filter { $0.start > now } }
    }
}
