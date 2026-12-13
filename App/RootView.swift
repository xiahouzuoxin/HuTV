import SwiftUI

struct RootView: View {
    @Environment(WarehouseStore.self) private var store
    @Environment(\.scenePhase) private var scenePhase
    @AppStorage("subscriptions.autoRefresh") private var autoRefresh = false
    @AppStorage("subscriptions.refreshHours") private var refreshHours = 6
    var body: some View {
        TabView {
            NavigationStack { SearchView() }
                .tabItem { Label("片库", systemImage: "film.stack") }
            NavigationStack { LiveGuideView() }
                .tabItem { Label("直播", systemImage: "tv") }

            NavigationStack { HistoryView() }
                .tabItem { Label("历史", systemImage: "clock.arrow.circlepath") }

            NavigationStack { SettingsView() }
                .tabItem { Label("设置", systemImage: "gearshape") }
        }
        .preferredColorScheme(.dark)
        .tint(Color(red: 0.97, green: 0.17, blue: 0.23))
        .task(id: "\(scenePhase)|\(store.directory.enabled)") {
            guard scenePhase == .active, store.directory.enabled else { return }
            while !Task.isCancelled {
                await store.directory.refresh()
                do { try await Task.sleep(for: .seconds(3600)) } catch { return }
            }
        }
        .task(id: "\(scenePhase)|\(autoRefresh)|\(refreshHours)") {
            guard scenePhase == .active, autoRefresh else { return }
            while !Task.isCancelled {
                await store.autoRefreshIfNeeded(intervalHours: refreshHours)
                do { try await Task.sleep(for: .seconds(60)) } catch { return }
            }
        }
    }
}
