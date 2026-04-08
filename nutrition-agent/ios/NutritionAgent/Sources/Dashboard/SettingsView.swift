import SwiftUI

enum AutonomyMode: String, CaseIterable {
    case suggest = "Suggest"
    case approveCheckout = "Approve Checkout"
    case autopilot = "Autopilot"
}

struct SettingsView: View {
    @Environment(APIClient.self) private var apiClient
    @Environment(WebSocketClient.self) private var webSocketClient
    @AppStorage("hasCompletedOnboarding") private var hasCompletedOnboarding = true
    @State private var dataService = MockDataService.shared
    @State private var autonomyMode: AutonomyMode = .approveCheckout

    // Alerts
    @State private var showSignOutConfirmation = false
    @State private var showHealthKitAlert = false
    @State private var showInstacartAlert = false

    private var profile: UserProfile { dataService.userProfile }

    var body: some View {
        NavigationStack {
            List {
                // Profile Card
                Section {
                    HStack(spacing: 16) {
                        ZStack {
                            Circle()
                                .fill(Color.onboardingAccent.gradient)
                                .frame(width: 70, height: 70)

                            Text(profile.name.prefix(1))
                                .font(.system(size: 30, weight: .bold, design: .rounded))
                                .foregroundStyle(.white)
                        }
                        .shadow(color: Color.onboardingAccent.opacity(0.3), radius: 8, y: 4)

                        VStack(alignment: .leading, spacing: 4) {
                            Text(profile.name)
                                .font(.title3.weight(.bold))
                                .foregroundStyle(.primary)

                            HStack(spacing: 4) {
                                Image(systemName: "person.2.fill")
                                    .font(.caption)
                                Text("2 member household")
                                    .font(.subheadline)
                            }
                            .foregroundStyle(.secondary)
                        }

                        Spacer()
                    }
                    .padding(.vertical, 8)
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets())
                }

                // Preferences
                Section("Preferences") {
                    settingsRow(label: "Cooking Style", value: cookingStyleLabel, icon: "frying.pan.fill", color: .orange)
                    settingsRow(label: "Goals", value: profile.goals, icon: "target", color: .red)
                    settingsRow(label: "Weekly Budget", value: "$\(profile.weeklyBudget)", icon: "dollarsign.circle.fill", color: .green)
                    settingsRow(
                        label: "Dietary",
                        value: profile.dietaryConstraints.isEmpty ? "None" : profile.dietaryConstraints.joined(separator: ", "),
                        icon: "leaf.fill",
                        color: .mint
                    )
                }

                // Delivery
                Section("Delivery") {
                    settingsRow(label: "ZIP Code", value: profile.deliveryZipCode, icon: "mappin.circle.fill", color: .blue)
                    settingsRow(label: "Preferred Day", value: profile.preferredDeliveryDay, icon: "calendar", color: .indigo)
                    settingsRow(label: "Time Window", value: profile.preferredDeliveryWindow, icon: "clock.fill", color: .purple)
                }

                // Pantry
                Section {
                    NavigationLink {
                        PantryEditorView()
                            .environment(apiClient)
                    } label: {
                        Label {
                            HStack {
                                Text("Edit Pantry")
                                Spacer()
                                Text("\(profile.pantryItems.count) items")
                                    .foregroundStyle(.secondary)
                            }
                        } icon: {
                            ZStack {
                                RoundedRectangle(cornerRadius: 8)
                                    .fill(.teal.opacity(0.15))
                                    .frame(width: 30, height: 30)
                                Image(systemName: "refrigerator.fill")
                                    .font(.system(size: 14, weight: .bold))
                                    .foregroundStyle(.teal)
                            }
                        }
                    }
                } header: {
                    Text("Pantry")
                }

                // Autonomy
                Section {
                    Picker(selection: $autonomyMode) {
                        ForEach(AutonomyMode.allCases, id: \.self) { mode in
                            Text(mode.rawValue).tag(mode)
                        }
                    } label: {
                        Label {
                            Text("Autonomy Mode")
                        } icon: {
                            ZStack {
                                RoundedRectangle(cornerRadius: 8)
                                    .fill(.blue.opacity(0.15))
                                    .frame(width: 30, height: 30)
                                Image(systemName: "gearshape.2.fill")
                                    .font(.system(size: 14, weight: .bold))
                                    .foregroundStyle(.blue)
                            }
                        }
                    }
                } header: {
                    Text("Autonomy")
                } footer: {
                    Text(autonomyModeDescription)
                        .font(.caption)
                        .padding(.top, 4)
                }

                // Connections
                Section("Connections") {
                    Button {
                        if profile.healthKitConnected {
                            showHealthKitAlert = true
                        } else {
                            showHealthKitAlert = true
                        }
                    } label: {
                        connectionRow(label: "HealthKit", connected: profile.healthKitConnected, icon: "heart.fill", color: .pink)
                    }
                    .buttonStyle(.plain)

                    Button {
                        if profile.instacartConnected {
                            showInstacartAlert = true
                        } else {
                            showInstacartAlert = true
                        }
                    } label: {
                        connectionRow(label: "Instacart", connected: profile.instacartConnected, icon: "cart.fill", color: .green)
                    }
                    .buttonStyle(.plain)
                }

                // Account
                Section {
                    Button(role: .destructive) {
                        showSignOutConfirmation = true
                    } label: {
                        Label("Sign Out", systemImage: "rectangle.portrait.and.arrow.right")
                    }

                    HStack {
                        Label {
                            Text("App Version")
                        } icon: {
                            ZStack {
                                RoundedRectangle(cornerRadius: 8)
                                    .fill(.gray.opacity(0.15))
                                    .frame(width: 30, height: 30)
                                Image(systemName: "info.circle")
                                    .font(.system(size: 14, weight: .bold))
                                    .foregroundStyle(.gray)
                            }
                        }
                        Spacer()
                        Text("1.0.0 (1)")
                            .foregroundStyle(.secondary)
                    }
                }
            }
            .listStyle(.grouped)
            .navigationTitle("Settings")
            .alert("Sign Out", isPresented: $showSignOutConfirmation) {
                Button("Cancel", role: .cancel) {}
                Button("Sign Out", role: .destructive) {
                    performSignOut()
                }
            } message: {
                Text("Are you sure you want to sign out? You will need to log in again.")
            }
            .alert("HealthKit", isPresented: $showHealthKitAlert) {
                Button("OK") {}
            } message: {
                if profile.healthKitConnected {
                    Text("HealthKit is connected. Activity data (steps, calories, workouts) is synced daily to personalize your meal plans.")
                } else {
                    Text("To connect HealthKit, go to Settings > Privacy & Security > Health on your device and enable access for NutritionAgent. This allows us to personalize calorie targets based on your activity.")
                }
            }
            .alert("Instacart", isPresented: $showInstacartAlert) {
                Button("OK") {}
            } message: {
                if profile.instacartConnected {
                    Text("Instacart is connected. Grocery orders are placed automatically through your Instacart account when you approve them.")
                } else {
                    Text("To connect Instacart, complete the onboarding flow or contact support. Once connected, the agent can build and place grocery orders on your behalf.")
                }
            }
        }
    }

    // MARK: - Sign Out

    private func performSignOut() {
        apiClient.performLogout(webSocket: webSocketClient)
        withAnimation(.easeInOut(duration: 0.4)) {
            hasCompletedOnboarding = false
        }
    }

    // MARK: - Subviews

    private func settingsRow(label: String, value: String, icon: String, color: Color) -> some View {
        HStack {
            Label {
                Text(label)
            } icon: {
                ZStack {
                    RoundedRectangle(cornerRadius: 8)
                        .fill(color.opacity(0.15))
                        .frame(width: 30, height: 30)
                    Image(systemName: icon)
                        .font(.system(size: 14, weight: .bold))
                        .foregroundStyle(color)
                }
            }
            Spacer()
            Text(value)
                .foregroundStyle(.secondary)
                .lineLimit(1)
        }
    }

    private func connectionRow(label: String, connected: Bool, icon: String, color: Color) -> some View {
        HStack {
            Label {
                Text(label)
            } icon: {
                ZStack {
                    RoundedRectangle(cornerRadius: 8)
                        .fill(color.opacity(0.15))
                        .frame(width: 30, height: 30)
                    Image(systemName: icon)
                        .font(.system(size: 14, weight: .bold))
                        .foregroundStyle(color)
                }
            }
            Spacer()
            if connected {
                HStack(spacing: 4) {
                    Image(systemName: "checkmark.circle.fill")
                        .foregroundStyle(.green)
                    Text("Connected")
                        .foregroundStyle(.secondary)
                }
                .font(.subheadline)
            } else {
                Text("Connect")
                    .font(.subheadline.weight(.bold))
                    .foregroundStyle(Color.onboardingAccent)
            }
        }
    }

    // MARK: - Computed

    private var cookingStyleLabel: String {
        switch profile.cookingStyle {
        case .lovesCooking: "Loves Cooking"
        case .minimalEffort: "Minimal Effort"
        case .zeroCooking: "Zero Cooking"
        }
    }

    private var autonomyModeDescription: String {
        switch autonomyMode {
        case .suggest:
            "The agent proposes plans and carts. You do everything manually."
        case .approveCheckout:
            "The agent builds your cart automatically. You approve before order is placed."
        case .autopilot:
            "Orders are placed automatically when all guardrails are satisfied."
        }
    }
}

#Preview {
    SettingsView()
        .environment(APIClient())
        .environment(WebSocketClient())
}
