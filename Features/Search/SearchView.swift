import SwiftUI

struct SearchView: View {
    @Environment(WarehouseStore.self) private var store
    @Environment(HistoryStore.self) private var history
    @State private var keyword = ""
    @State private var submitted = ""
    @State private var search = CinemaSearch()
    @FocusState private var focused: Bool

    var body: some View {
        VStack(spacing: 8) {
            HStack {
                Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
                TextField("搜索电影、剧集", text: $keyword)
                    .focused($focused).submitLabel(.search)
                    .onSubmit { submit(keyword) }
                if !keyword.isEmpty {
                    Button { keyword = "" } label: { Image(systemName: "xmark.circle.fill") }
                        .foregroundStyle(.secondary).accessibilityLabel("清除")
                }
                if focused { Button("取消") { focused = false; keyword = submitted } }
            }
            .padding(12).background(.white.opacity(0.09), in: RoundedRectangle(cornerRadius: 14))
            .padding(.horizontal)

            if focused && !history.searches.isEmpty {
                ScrollView {
                    HStack {
                        Text("最近搜索").font(.headline)
                        Spacer()
                        Button("清空", role: .destructive) { history.clearSearches() }
                    }
                    SearchTagLayout(spacing: 8) {
                        ForEach(history.searches, id: \.self) { term in
                            Button(term) { submit(term) }.buttonStyle(.bordered)
                                .contextMenu { Button("删除", role: .destructive) { history.removeSearch(term) } }
                        }
                    }.frame(maxWidth: .infinity, alignment: .leading)
                }.padding()
            } else if submitted.isEmpty {
                SearchDiscoveryView()
            } else {
                CinemaResults(search: search, title: submitted)
            }
        }
        .navigationTitle("发现片库").navigationBarTitleDisplayMode(.inline)
        .onChange(of: keyword) { if keyword.isEmpty { submitted = ""; search.reset() } }
        .task(id: submitted + "|" + store.cinemaSources.map(\.id).joined(separator: "|")) {
            if !submitted.isEmpty { await search.start(submitted, sources: store.cinemaSources) }
        }
    }

    private func submit(_ value: String) {
        let term = value.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !term.isEmpty else { return }
        focused = false
        keyword = term
        submitted = term
        history.addSearch(term)
    }
}

struct CinemaResults: View {
    let search: CinemaSearch
    let title: String

    var body: some View {
        ScrollView {
            LazyVGrid(columns: cinemaColumns, spacing: 16) {
                ForEach(CinemaMatch.unique(search.matches)) { match in
                    NavigationLink {
                        MediaDetailView(provider: match.source.provider, item: match.item,
                                        alternatives: search.matches.filter { $0.key == match.key })
                    } label: {
                        CinemaPoster(title: match.item.title, url: match.item.posterURL, rating: match.item.rating,
                                     subtitle: [match.item.year, match.item.category].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · "))
                    }.buttonStyle(.plain)
                }
            }
            if search.loading {
                ProgressView("正在查找《\(title)》…").padding()
            } else {
                if search.matches.isEmpty {
                    ContentUnavailableView("暂无匹配影片", systemImage: "film", description: Text("可尝试其他片名或检查设置中的片源。"))
                }
                if !search.remaining.isEmpty {
                    Button("搜索更多片源") { Task { await search.more() } }.buttonStyle(.bordered)
                }
            }
        }.padding(.horizontal)
    }
}

struct TitleLookup: View {
    @Environment(WarehouseStore.self) private var store
    let title: String
    @State private var search = CinemaSearch()

    private var exact: [CinemaMatch] {
        search.matches.filter { CinemaMatch.normalize($0.item.title) == CinemaMatch.normalize(title) }
    }

    var body: some View {
        Group {
            if !search.loading, let first = exact.first, CinemaMatch.unique(exact).count == 1 {
                MediaDetailView(provider: first.source.provider, item: first.item, alternatives: exact)
            } else {
                CinemaResults(search: search, title: title)
            }
        }
        .navigationTitle(title).navigationBarTitleDisplayMode(.inline)
        .task { if search.matches.isEmpty { await search.start(title, sources: store.cinemaSources, matching: true) } }
    }
}
