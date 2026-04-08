import SwiftUI

@main
struct NutritionAgentApp: App {
    @AppStorage("hasCompletedOnboarding") private var hasCompletedOnboarding = false
    @State private var subscriptionManager = SubscriptionManager()
    @State private var apiClient = APIClient()
    @State private var webSocketClient = WebSocketClient()

    var body: some Scene {
        WindowGroup {
            if hasCompletedOnboarding {
                MainTabView()
                    .environment(subscriptionManager)
                    .environment(apiClient)
                    .environment(webSocketClient)
                    .task {
                        await subscriptionManager.checkEntitlement()
                        connectWebSocketIfAuthenticated()
                    }
            } else {
                OnboardingContainerView()
                    .environment(subscriptionManager)
                    .environment(apiClient)
                    .environment(webSocketClient)
                    .environment(\.onboardingCompletion, {
                        // Start the trial when onboarding completes.
                        subscriptionManager.startTrial()

                        withAnimation(.easeInOut(duration: 0.4)) {
                            hasCompletedOnboarding = true
                        }
                    })
            }
        }
    }

    // MARK: - WebSocket Connection

    private func connectWebSocketIfAuthenticated() {
        guard apiClient.isAuthenticated,
              let token = apiClient.authToken
        else { return }

        // Build WebSocket URL from the API base URL
        var components = URLComponents(url: apiClient.baseURL, resolvingAgainstBaseURL: false)
        components?.scheme = apiClient.baseURL.scheme == "https" ? "wss" : "ws"
        components?.path = "/ws"

        guard let wsURL = components?.url else { return }

        webSocketClient.connect(url: wsURL, token: token)
    }
}

// MARK: - Logout Helper

extension APIClient {
    /// Full logout: disconnect WebSocket, clear credentials, reset state.
    func performLogout(webSocket: WebSocketClient) {
        webSocket.disconnect()
        logout()
    }
}

// MARK: - Onboarding Completion Environment Key

/// Environment key that onboarding views call when the flow is finished.
/// The final onboarding step should call this to transition to the main dashboard.
///
/// Usage from any onboarding view:
///   @Environment(\.onboardingCompletion) private var onboardingCompletion
///   Button("Finish") { onboardingCompletion() }
private struct OnboardingCompletionKey: EnvironmentKey {
    static let defaultValue: () -> Void = {}
}

extension EnvironmentValues {
    var onboardingCompletion: () -> Void {
        get { self[OnboardingCompletionKey.self] }
        set { self[OnboardingCompletionKey.self] = newValue }
    }
}
