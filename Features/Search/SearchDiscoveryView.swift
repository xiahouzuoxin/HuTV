import SwiftUI

let cinemaColumns = [GridItem(.adaptive(minimum: 104, maximum: 180), spacing: 12)]

struct CinemaPoster: View {
    let title: String
    let url: URL?
    let rating: MediaRating?
    var subtitle = ""
    var douban = false

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Group {
                if douban { DoubanPosterView(url: url) }
                else {
                    Rectangle().fill(.white.opacity(0.08)).aspectRatio(2.0 / 3, contentMode: .fit)
                        .overlay {
                            AsyncImage(url: url) { image in image.resizable().scaledToFill() }
                                placeholder: { Image(systemName: "film") }
                        }.clipShape(RoundedRectangle(cornerRadius: 9))
                }
            }.overlay(alignment: .topTrailing) {
                if let rating { MediaRatingBadge(rating: rating).padding(5) }
            }
            Text(title).font(.subheadline.bold()).lineLimit(1)
            if !subtitle.isEmpty { Text(subtitle).font(.caption).foregroundStyle(.secondary).lineLimit(1) }
        }.frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct SearchDiscoveryView: View {
    @Environment(HistoryStore.self) private var history
    @State private var section = "推荐"
    @State private var tag = "热门"
    @State private var movies = DoubanHotModel()
    @State private var series = DoubanHotModel()
    @State private var latest = DoubanHotModel()
    @State private var filtered = DoubanHotModel()
    private var category: DoubanHotCategory { section == "电影" ? .movie : .tv }

    var body: some View {
        VStack {
            Picker("片库", selection: $section) {
                ForEach(["推荐", "电影", "剧集"], id: \.self) { Text($0).tag($0) }
            }.pickerStyle(.segmented).padding(.horizontal)
                .onChange(of: section) { tag = "热门" }
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 22) {
                    if section == "推荐" {
                        if !movies.items.isEmpty { featured }
                        resumeShelf
                        shelf("热门电影", movies, .movie)
                        shelf("热门剧集", series, .tv)
                        shelf("最新电影", latest, .movie, "最新")
                    } else {
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack {
                                ForEach(category.tags, id: \.self) { value in
                                    Button(value) { tag = value }.buttonStyle(.bordered)
                                        .tint(value == tag ? Color.red : .secondary)
                                }
                            }
                        }
                        status(filtered, category, tag)
                        LazyVGrid(columns: cinemaColumns, spacing: 16) {
                            ForEach(filtered.items) { poster($0) }
                        }
                    }
                }.padding()
            }.id(section)
        }
        .task { await movies.load(.movie) }
        .task { await series.load(.tv) }
        .task { await latest.load(.movie, tag: "最新") }
        .task(id: section + tag) {
            if section != "推荐" { await filtered.load(category, tag: tag) }
        }
    }

    private var featured: some View {
        TabView {
            ForEach(movies.items.prefix(5)) { item in
                NavigationLink { TitleLookup(title: item.title) } label: {
                    ZStack(alignment: .bottomLeading) {
                        GeometryReader { box in
                            DoubanBackdrop(url: item.cover).frame(width: box.size.width, height: box.size.height).clipped()
                        }
                        LinearGradient(colors: [.clear, .black.opacity(0.9)], startPoint: .top, endPoint: .bottom)
                        VStack(alignment: .leading, spacing: 8) {
                            Label("今日精选", systemImage: "sparkles").font(.caption.bold())
                            Text(item.title).font(.title.bold()).lineLimit(2)
                            Label("查看影片", systemImage: "play.fill").font(.caption.bold())
                                .padding(10).background(.red, in: Capsule())
                        }.padding(.horizontal, 18).padding(.bottom, 36)
                    }
                }.buttonStyle(.plain)
            }
        }.tabViewStyle(.page).frame(height: 298).clipShape(RoundedRectangle(cornerRadius: 18))
    }

    @ViewBuilder private var resumeShelf: some View {
        let records = history.records.filter { record in
            if case .vod = record.target { return record.resumePosition > 0 }
            return false
        }
        if !records.isEmpty {
            Text("继续观看").font(.title3.bold())
            ScrollView(.horizontal, showsIndicators: false) {
                LazyHStack(spacing: 12) {
                    ForEach(records.prefix(12)) { record in
                        if case .vod(let item, let source, let episode) = record.target {
                            NavigationLink {
                                MediaDetailView(provider: StandardCMSProvider(id: item.sourceID, source: source),
                                                item: item, resumeRecord: record)
                            } label: {
                                VStack {
                                    CinemaPoster(title: item.title, url: item.posterURL, rating: item.rating, subtitle: episode.name)
                                    ProgressView(value: min(1, record.position / max(1, record.duration)))
                                }.frame(width: 116)
                            }.buttonStyle(.plain)
                        }
                    }
                }
            }
        }
    }

    private func poster(_ item: DoubanHotItem) -> some View {
        NavigationLink { TitleLookup(title: item.title) } label: {
            CinemaPoster(title: item.title, url: item.cover, rating: item.rating, douban: true)
        }.buttonStyle(.plain)
    }

    private func shelf(_ title: String, _ model: DoubanHotModel, _ kind: DoubanHotCategory, _ value: String = "热门") -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(title).font(.title3.bold())
            status(model, kind, value)
            ScrollView(.horizontal, showsIndicators: false) {
                LazyHStack(spacing: 12) {
                    ForEach(model.items) { poster($0).frame(width: 116) }
                }
            }
        }
    }

    @ViewBuilder private func status(_ model: DoubanHotModel, _ kind: DoubanHotCategory, _ value: String) -> some View {
        if model.isLoading && model.items.isEmpty { ProgressView() }
        else if model.errorMessage != nil {
            Button("榜单暂不可用，点击重试") { Task { model.invalidate(kind, tag: value); await model.load(kind, tag: value) } }
        }
    }
}

private struct DoubanBackdrop: View {
    let url: URL?
    @State private var image: UIImage?
    var body: some View {
        Group {
            if let image { Image(uiImage: image).resizable().scaledToFill() }
            else { Color.indigo.opacity(0.3) }
        }.task(id: url) {
            if let url { image = try? await DoubanPosterLoader.shared.image(for: url) }
        }
    }
}

struct SearchTagLayout: Layout {
    var spacing: CGFloat = 8
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        arrange(width: proposal.width ?? 320, subviews: subviews).size
    }
    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let layout = arrange(width: bounds.width, subviews: subviews)
        for (index, point) in layout.points.enumerated() {
            subviews[index].place(at: CGPoint(x: bounds.minX + point.x, y: bounds.minY + point.y), anchor: .topLeading,
                                  proposal: ProposedViewSize(width: min(bounds.width, subviews[index].sizeThatFits(.unspecified).width), height: nil))
        }
    }
    private func arrange(width: CGFloat, subviews: Subviews) -> (size: CGSize, points: [CGPoint]) {
        let width = max(0, width.isFinite ? width : 320)
        var x: CGFloat = 0, y: CGFloat = 0, rowHeight: CGFloat = 0
        var points: [CGPoint] = []
        for view in subviews {
            let size = view.sizeThatFits(ProposedViewSize(width: min(width, view.sizeThatFits(.unspecified).width), height: nil))
            if x > 0 && x + size.width > width { x = 0; y += rowHeight + spacing; rowHeight = 0 }
            points.append(CGPoint(x: x, y: y))
            x += size.width + spacing
            rowHeight = max(rowHeight, size.height)
        }
        return (CGSize(width: width, height: y + rowHeight), points)
    }
}
