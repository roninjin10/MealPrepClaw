import SwiftUI

struct DashboardView: View {
    @Environment(SubscriptionManager.self) private var subscriptionManager
    @Environment(APIClient.self) private var apiClient
    @Environment(WebSocketClient.self) private var webSocketClient
    @State private var dataService = MockDataService.shared
    @State private var showApproval = true
    @State private var isRefreshing = false
    @State private var showTrialEnd = false
    @State private var loadError: String?

    // Live data fetched from API, falling back to mock.
    @State private var livePlan: MealPlan?
    @State private var liveOrders: [OrderSummary] = []
    @State private var hasLoadedFromAPI = false

    private var status: WeekStatus { dataService.weekStatus }

    /// Pending approvals sourced from the WebSocket when connected, otherwise from mock.
    private var currentApprovals: [PendingApprovalWS] {
        webSocketClient.pendingApprovals
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 16) {
                    // Trial banner — shown when in trial and not dismissed
                    if subscriptionManager.subscriptionStatus == .trial,
                       !subscriptionManager.isTrialBannerDismissed {
                        TrialBannerView()
                            .transition(.move(edge: .top).combined(with: .opacity))
                    }

                    // Connection status indicator
                    if apiClient.isAuthenticated && !webSocketClient.isConnected {
                        connectionBanner
                    }

                    // Approval banners from WebSocket
                    if showApproval {
                        ForEach(currentApprovals) { approval in
                            ApprovalBannerView(
                                approval: mapWSApproval(approval),
                                onTap: { /* Navigate to approval flow */ },
                                onDismiss: {
                                    withAnimation(.easeOut(duration: 0.3)) {
                                        showApproval = false
                                    }
                                }
                            )
                            .transition(.move(edge: .top).combined(with: .opacity))
                        }

                        // Fallback: show mock approval if WebSocket has none and mock does
                        if currentApprovals.isEmpty, let approval = dataService.pendingApproval {
                            ApprovalBannerView(
                                approval: approval,
                                onTap: { /* Navigate to approval flow */ },
                                onDismiss: {
                                    withAnimation(.easeOut(duration: 0.3)) {
                                        showApproval = false
                                    }
                                }
                            )
                            .transition(.move(edge: .top).combined(with: .opacity))
                        }
                    }

                    // Error banner
                    if let error = loadError {
                        errorBanner(error)
                    }

                    // This Week card
                    thisWeekCard

                    // Calories ring
                    caloriesCard

                    // Today's Meals card
                    todayMealsCard
                }
                .padding(.horizontal)
                .padding(.bottom, 80) // room for FAB
            }
            .refreshable {
                await refreshData()
            }
            .navigationTitle("Today")
            .overlay(alignment: .bottomTrailing) {
                logMealFAB
            }
        }
        .onChange(of: subscriptionManager.subscriptionStatus) { _, newValue in
            showTrialEnd = (newValue == .expired)
        }
        .fullScreenCover(isPresented: $showTrialEnd) {
            TrialEndView()
                .environment(subscriptionManager)
        }
        .task {
            // Re-check entitlement when dashboard appears.
            await subscriptionManager.checkEntitlement()
            subscriptionManager.resetBannerDismissedState()

            // Load data from API
            if apiClient.isAuthenticated {
                await refreshData()
            }
        }
    }

    // MARK: - Data Loading

    private func refreshData() async {
        guard apiClient.isAuthenticated else { return }

        loadError = nil
        isRefreshing = true
        defer { isRefreshing = false }

        // Fetch plan and orders in parallel
        async let planResult = fetchPlan()
        async let ordersResult = fetchOrders()

        await planResult
        await ordersResult
        hasLoadedFromAPI = true
    }

    private func fetchPlan() async {
        do {
            let response = try await apiClient.getCurrentPlan()
            // If the server returned a plan (not the "no_plan" status)
            if response.planId != nil, let label = response.label, let strategy = response.strategy {
                // Convert server meals to local PlannedMeal models if available
                let meals = response.plan?.meals?.compactMap { serverMeal -> PlannedMeal? in
                    guard let id = serverMeal.id,
                          let slot = serverMeal.slot,
                          let day = serverMeal.day,
                          let name = serverMeal.name
                    else { return nil }
                    let source = mapMealSource(serverMeal.source)
                    return PlannedMeal(
                        id: id,
                        slot: slot,
                        day: day,
                        name: name,
                        source: source,
                        calories: serverMeal.calories ?? 0,
                        prepMinutes: serverMeal.prepMinutes ?? 0
                    )
                } ?? []

                livePlan = MealPlan(
                    id: response.planId!,
                    label: label,
                    strategy: strategy,
                    meals: meals,
                    batchCookCount: meals.filter { $0.source == .batchCook }.count,
                    noPrepCount: meals.filter { $0.source == .noPrep }.count,
                    estimatedCost: 0,
                    estimatedPrepHours: 0,
                    calorieAdherenceP1: 0,
                    calorieAdherenceP2: 0
                )
            }
        } catch {
            // Keep mock data on failure
            loadError = "Could not load meal plan. Showing cached data."
        }
    }

    private func fetchOrders() async {
        do {
            liveOrders = try await apiClient.getOrders()
        } catch {
            // Keep mock data on failure
        }
    }

    private func mapMealSource(_ source: String?) -> MealSource {
        switch source {
        case "batch_cook", "batchCook": .batchCook
        case "reuse_leftover", "reuseLeftover": .reuseLeftover
        case "no_prep", "noPrep": .noPrep
        case "ready_to_heat", "readyToHeat": .readyToHeat
        default: .noPrep
        }
    }

    private func mapWSApproval(_ ws: PendingApprovalWS) -> PendingApproval {
        // Map WebSocket approval to the existing PendingApproval model
        let approvalType: ApprovalType
        if ws.title.lowercased().contains("meal plan") || ws.title.lowercased().contains("plan") {
            approvalType = .mealPlanChoice(count: 3)
        } else if ws.title.lowercased().contains("order") || ws.title.lowercased().contains("grocery") {
            approvalType = .groceryOrder(total: 0)
        } else {
            approvalType = .mealPlanChoice(count: 1)
        }
        return PendingApproval(type: approvalType, timestamp: Date())
    }

    // MARK: - Connection Banner

    private var connectionBanner: some View {
        HStack(spacing: 8) {
            Image(systemName: "wifi.slash")
                .font(.caption)
            Text("Reconnecting to server...")
                .font(.caption)
            Spacer()
        }
        .foregroundStyle(.secondary)
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .background(Color(.tertiarySystemGroupedBackground))
        .clipShape(RoundedRectangle(cornerRadius: 8))
    }

    // MARK: - Error Banner

    private func errorBanner(_ message: String) -> some View {
        HStack(spacing: 8) {
            Image(systemName: "exclamationmark.triangle")
                .font(.caption)
                .foregroundStyle(.orange)
            Text(message)
                .font(.caption)
                .foregroundStyle(.secondary)
            Spacer()
            Button("Retry") {
                Task { await refreshData() }
            }
            .font(.caption)
            .fontWeight(.semibold)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .background(Color.orange.opacity(0.1))
        .clipShape(RoundedRectangle(cornerRadius: 8))
    }

    // MARK: - This Week Card

    private var thisWeekCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Image(systemName: "shippingbox.fill")
                    .foregroundStyle(.brown)
                Text("This Week")
                    .font(.headline)
                Spacer()
            }

            // Order status
            if let order = status.currentOrder {
                HStack(spacing: 6) {
                    orderStatusIcon(order.status)
                    Text(orderStatusText(order))
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }
            }

            // Plan name
            if let plan = livePlan ?? status.currentPlan {
                HStack(spacing: 6) {
                    Image(systemName: "fork.knife.circle.fill")
                        .foregroundStyle(.orange)
                    Text(plan.label)
                        .font(.subheadline)
                        .fontWeight(.medium)
                }
            }

            // Budget
            BudgetProgressView(used: status.budgetUsed, total: status.budgetTotal)
        }
        .padding(16)
        .background(Color(.secondarySystemGroupedBackground))
        .clipShape(RoundedRectangle(cornerRadius: 16))
    }

    // MARK: - Calories Card

    private var caloriesCard: some View {
        VStack(spacing: 12) {
            HStack {
                Image(systemName: "flame.fill")
                    .foregroundStyle(.orange)
                Text("Calories")
                    .font(.headline)
                Spacer()
            }

            CalorieRingView(
                consumed: status.caloriesConsumed,
                target: status.calorieTarget
            )
            .frame(width: 140, height: 140)
        }
        .padding(16)
        .background(Color(.secondarySystemGroupedBackground))
        .clipShape(RoundedRectangle(cornerRadius: 16))
    }

    // MARK: - Today's Meals Card

    private var todayMealsCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Image(systemName: "sun.max.fill")
                    .foregroundStyle(.yellow)
                Text("Today's Meals")
                    .font(.headline)
                Spacer()
                Text("\(status.todayMeals.reduce(0) { $0 + $1.calories }) cal total")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }

            ForEach(status.todayMeals) { meal in
                NavigationLink {
                    MealDetailPlaceholder(meal: meal)
                } label: {
                    MealCard(meal: meal)
                }
                .buttonStyle(.plain)
            }
        }
        .padding(16)
        .background(Color(.secondarySystemGroupedBackground))
        .clipShape(RoundedRectangle(cornerRadius: 16))
    }

    // MARK: - FAB

    private var logMealFAB: some View {
        Button {
            // Open camera / meal logger
        } label: {
            HStack(spacing: 6) {
                Image(systemName: "camera.fill")
                Text("Log a meal")
                    .fontWeight(.semibold)
            }
            .font(.subheadline)
            .foregroundStyle(.white)
            .padding(.horizontal, 20)
            .padding(.vertical, 14)
            .background(Color.orange.gradient)
            .clipShape(Capsule())
            .shadow(color: .orange.opacity(0.4), radius: 8, y: 4)
        }
        .padding(.trailing, 20)
        .padding(.bottom, 16)
    }

    // MARK: - Helpers

    @ViewBuilder
    private func orderStatusIcon(_ status: OrderStatus) -> some View {
        switch status {
        case .delivered:
            Image(systemName: "checkmark.circle.fill")
                .foregroundStyle(.green)
        case .placed:
            Image(systemName: "clock.fill")
                .foregroundStyle(.blue)
        case .draft:
            Image(systemName: "pencil.circle.fill")
                .foregroundStyle(.gray)
        }
    }

    private func orderStatusText(_ order: GroceryOrder) -> String {
        switch order.status {
        case .delivered: "Delivered \(order.deliveryWindow)"
        case .placed: "Arriving \(order.deliveryWindow)"
        case .draft: "Order in progress"
        }
    }
}

// MARK: - Meal Detail Placeholder

struct MealDetailPlaceholder: View {
    let meal: PlannedMeal

    var body: some View {
        VStack(spacing: 20) {
            Image(systemName: "fork.knife.circle")
                .font(.system(size: 60))
                .foregroundStyle(.secondary)

            Text(meal.name)
                .font(.title2)
                .fontWeight(.bold)

            SourceBadge(source: meal.source)

            Text("\(meal.calories) calories")
                .font(.title3)
                .foregroundStyle(.secondary)

            if meal.prepMinutes > 0 {
                Label("\(meal.prepMinutes) min prep", systemImage: "clock")
                    .foregroundStyle(.secondary)
            }

            Spacer()

            Text("Full recipe detail coming soon")
                .font(.subheadline)
                .foregroundStyle(.tertiary)
        }
        .padding()
        .navigationTitle(meal.slot)
        .navigationBarTitleDisplayMode(.inline)
    }
}

#Preview {
    DashboardView()
        .environment(SubscriptionManager())
        .environment(APIClient())
        .environment(WebSocketClient())
}
