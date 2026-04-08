import SwiftUI

enum AutonomyMode: String, CaseIterable {
    case suggest = "Suggest"
    case approveCheckout = "Approve Checkout"
    case autopilot = "Autopilot"
}

struct SettingsView: View {
    @State private var dataService = MockDataService.shared
    @State private var autonomyMode: AutonomyMode = .approveCheckout

    private var profile: UserProfile { dataService.userProfile }

    var body: some View {
        NavigationStack {
            List {
                // Profile
                Section("Profile") {
                    settingsRow(label: "Name", value: profile.name, icon: "person.fill")
                    settingsRow(label: "Household", value: "2 members", icon: "person.2.fill")
                }

                // Preferences
                Section("Preferences") {
                    settingsRow(label: "Cooking Style", value: cookingStyleLabel, icon: "frying.pan.fill")
                    settingsRow(label: "Goals", value: profile.goals, icon: "target")
                    settingsRow(label: "Weekly Budget", value: "$\(profile.weeklyBudget)", icon: "dollarsign.circle.fill")
                    settingsRow(
                        label: "Dietary Constraints",
                        value: profile.dietaryConstraints.isEmpty ? "None" : profile.dietaryConstraints.joined(separator: ", "),
                        icon: "exclamationmark.triangle.fill"
                    )
                }

                // Delivery
                Section("Delivery") {
                    settingsRow(label: "ZIP Code", value: profile.deliveryZipCode, icon: "mappin.circle.fill")
                    settingsRow(label: "Preferred Day", value: profile.preferredDeliveryDay, icon: "calendar")
                    settingsRow(label: "Time Window", value: profile.preferredDeliveryWindow, icon: "clock.fill")
                }

                // Pantry
                Section("Pantry") {
                    NavigationLink {
                        PantryEditorPlaceholder()
                    } label: {
                        Label {
                            HStack {
                                Text("Edit Pantry")
                                Spacer()
                                Text("\(profile.pantryItems.count) items")
                                    .foregroundStyle(.secondary)
                            }
                        } icon: {
                            Image(systemName: "refrigerator.fill")
                                .foregroundStyle(.teal)
                        }
                    }
                }

                // Autonomy
                Section {
                    Picker(selection: $autonomyMode) {
                        ForEach(AutonomyMode.allCases, id: \.self) { mode in
                            Text(mode.rawValue).tag(mode)
                        }
                    } label: {
                        Label("Autonomy Mode", systemImage: "gearshape.2.fill")
                    }
                } header: {
                    Text("Autonomy")
                } footer: {
                    Text(autonomyModeDescription)
                        .font(.caption)
                }

                // Connections
                Section("Connections") {
                    connectionRow(label: "HealthKit", connected: profile.healthKitConnected, icon: "heart.fill", color: .red)
                    connectionRow(label: "Instacart", connected: profile.instacartConnected, icon: "cart.fill", color: .green)
                }

                // Account
                Section("Account") {
                    Button(role: .destructive) {
                        // Sign out action
                    } label: {
                        Label("Sign Out", systemImage: "rectangle.portrait.and.arrow.right")
                    }

                    HStack {
                        Label("App Version", systemImage: "info.circle")
                        Spacer()
                        Text("1.0.0 (1)")
                            .foregroundStyle(.secondary)
                    }
                }
            }
            .navigationTitle("Settings")
        }
    }

    // MARK: - Subviews

    private func settingsRow(label: String, value: String, icon: String) -> some View {
        HStack {
            Label(label, systemImage: icon)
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
                Image(systemName: icon)
                    .foregroundStyle(color)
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
                Text("Not connected")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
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

// MARK: - Pantry Editor Placeholder

struct PantryEditorPlaceholder: View {
    var body: some View {
        VStack(spacing: 20) {
            Image(systemName: "refrigerator")
                .font(.system(size: 60))
                .foregroundStyle(.secondary)
            Text("Pantry Editor")
                .font(.title2)
                .fontWeight(.bold)
            Text("Edit your pantry items here.\nComing soon.")
                .multilineTextAlignment(.center)
                .foregroundStyle(.secondary)
        }
        .navigationTitle("Pantry")
        .navigationBarTitleDisplayMode(.inline)
    }
}

#Preview {
    SettingsView()
}
