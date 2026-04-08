import SwiftUI

struct MainTabView: View {
    @State private var selectedTab = 0

    var body: some View {
        TabView(selection: $selectedTab) {
            DashboardView()
                .tabItem {
                    Label("Today", systemImage: "house.fill")
                }
                .tag(0)

            WeekPlanView()
                .tabItem {
                    Label("Plan", systemImage: "calendar")
                }
                .tag(1)

            SettingsView()
                .tabItem {
                    Label("Settings", systemImage: "gearshape.fill")
                }
                .tag(2)
        }
        .tint(.onboardingAccent)
    }
}

#Preview {
    MainTabView()
        .environment(SubscriptionManager())
        .environment(APIClient())
        .environment(WebSocketClient())
}
