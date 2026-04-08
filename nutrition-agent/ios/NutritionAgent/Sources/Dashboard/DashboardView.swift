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
    @State private var showMealLogger = false
    @State private var selectedApproval: PendingApprovalWS?
    @State private var showApprovalFlow = false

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
            RefreshableScrollView(onRefresh: {
                await refreshData()
            }) {
                VStack(spacing: 20) {
                    // Trial banner — shown when in trial and not dismissed
                    if subscriptionManager.subscriptionStatus == .trial,
                       !subscriptionManager.isTrialBannerDismissed {
                        TrialBannerView()
                            .transition(.move(edge: .top).combined(with: .opacity).combined(with: .scale(0.9)))
                    }

                    // Connection status indicator
                    if apiClient.isAuthenticated && !webSocketClient.isConnected {
                        connectionBanner
                            .transition(.move(edge: .top).combined(with: .opacity))
                    }

                    // Approval banners from WebSocket
                    if showApproval {
                        ForEach(currentApprovals) { approval in
                            ApprovalBannerView(
                                approval: mapWSApproval(approval),
                                onTap: {
                                    Haptics.impact(.medium)
                                    selectedApproval = approval
                                    showApprovalFlow = true
                                },
                                onDismiss: {
                                    Haptics.selection()
                                    withAnimation(.spring(response: 0.4, dampingFraction: 0.8)) {
                                        showApproval = false
                                    }
                                }
                            )
                            .transition(.asymmetric(
                                insertion: .move(edge: .top).combined(with: .opacity),
                                removal: .move(edge: .leading).combined(with: .opacity)
                            ))
                        }

                        // Fallback: show mock approval
                        if currentApprovals.isEmpty, let approval = dataService.pendingApproval {
                            ApprovalBannerView(
                                approval: approval,
                                onTap: {
                                    Haptics.impact(.medium)
                                    showApprovalFlow = true
                                },
                                onDismiss: {
                                    Haptics.selection()
                                    withAnimation(.spring(response: 0.4, dampingFraction: 0.8)) {
                                        showApproval = false
                                    }
                                }
                            )
                            .transition(.asymmetric(
                                insertion: .move(edge: .top).combined(with: .opacity),
                                removal: .move(edge: .leading).combined(with: .opacity)
                            ))
                        }
                    }

                    // Error banner
                    if let error = loadError {
                        errorBanner(error)
                    }

                    if !hasLoadedFromAPI && isRefreshing {
                        DashboardSkeleton()
                            .transition(.opacity)
                    } else {
                        // This Week card
                        thisWeekCard
                            .transition(.move(edge: .bottom).combined(with: .opacity))

                        // Calories ring
                        caloriesCard
                            .transition(.move(edge: .bottom).combined(with: .opacity))

                        // Today's Meals card
                        todayMealsCard
                            .transition(.move(edge: .bottom).combined(with: .opacity))
                    }
                }
                .padding(.horizontal)
                .padding(.bottom, 100)
            }
            .animation(.spring(response: 0.5, dampingFraction: 0.85), value: hasLoadedFromAPI)
            .animation(.spring(response: 0.5, dampingFraction: 0.85), value: currentApprovals.isEmpty)
            .navigationTitle("Today")
            .background(Color(.systemGroupedBackground))
            .overlay(alignment: .bottomTrailing) {
                logMealFAB
            }
        }
        .onChange(of: subscriptionManager.subscriptionStatus) { _, newValue in
            showTrialEnd = (newValue == .expired)
        }
        .sheet(isPresented: $showMealLogger) {
            LogMealView()
                .environment(apiClient)
        }
        .sheet(isPresented: $showApprovalFlow) {
            ApprovalFlowView(
                approval: selectedApproval,
                mockApproval: selectedApproval == nil ? dataService.pendingApproval : nil
            )
            .environment(webSocketClient)
            .environment(apiClient)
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

        // Fetch plan and orders in parallel
        async let planResult: () = fetchPlan()
        async let ordersResult: () = fetchOrders()

        _ = await (planResult, ordersResult)

        withAnimation(.spring()) {
            isRefreshing = false
            hasLoadedFromAPI = true
        }
    }

    private func fetchPlan() async {
        do {
            let response = try await apiClient.getCurrentPlan()
            if let planData = response.plan,
               let mealsData = planData.meals {
                let meals = mealsData.compactMap { meal -> PlannedMeal? in
                    guard let id = meal.id,
                          let slot = meal.slot,
                          let day = meal.day,
                          let name = meal.name,
                          let calories = meal.calories else { return nil }
                    let source: MealSource
                    switch meal.source {
                    case "batchCook": source = .batchCook
                    case "reuseLeftover": source = .reuseLeftover
                    case "noPrep": source = .noPrep
                    case "readyToHeat": source = .readyToHeat
                    default: source = .noPrep
                    }
                    return PlannedMeal(
                        id: id,
                        slot: slot,
                        day: day,
                        name: name,
                        source: source,
                        calories: calories,
                        prepMinutes: meal.prepMinutes ?? 0
                    )
                }
                let plan = MealPlan(
                    id: response.planId ?? "api-plan",
                    label: response.label ?? "Current Plan",
                    strategy: response.strategy ?? "",
                    meals: meals,
                    batchCookCount: meals.filter { $0.source == .batchCook }.count,
                    noPrepCount: meals.filter { $0.source == .noPrep }.count,
                    estimatedCost: 0,
                    estimatedPrepHours: 0,
                    calorieAdherenceP1: 0,
                    calorieAdherenceP2: 0
                )
                await MainActor.run {
                    livePlan = plan
                }
            }
        } catch {
            await MainActor.run {
                loadError = error.localizedDescription
            }
        }
    }

    private func fetchOrders() async {
        do {
            let orders = try await apiClient.getOrders()
            await MainActor.run {
                liveOrders = orders
            }
        } catch {
            await MainActor.run {
                if loadError == nil {
                    loadError = error.localizedDescription
                }
            }
        }
    }

    // MARK: - Mapping

    private func mapWSApproval(_ ws: PendingApprovalWS) -> PendingApproval {
        let approvalType: ApprovalType
        let titleLower = ws.title.lowercased()
        if titleLower.contains("plan") || titleLower.contains("meal") {
            approvalType = .mealPlanChoice(count: 3)
        } else if titleLower.contains("order") || titleLower.contains("checkout") || titleLower.contains("grocery") {
            approvalType = .groceryOrder(total: 0)
        } else {
            approvalType = .mealPlanChoice(count: 1)
        }
        return PendingApproval(type: approvalType, timestamp: Date())
    }

    // MARK: - Connection Banner

    private var connectionBanner: some View {
        HStack(spacing: 10) {
            ProgressView()
                .tint(.orange)
            Text("Reconnecting...")
                .font(.system(.subheadline, design: .rounded))
                .fontWeight(.medium)
                .foregroundStyle(.secondary)
            Spacer()
        }
        .padding(14)
        .background(
            RoundedRectangle(cornerRadius: AppTheme.cornerRadiusMedium)
                .fill(Color(.secondarySystemGroupedBackground))
        )
        .shadow(color: .black.opacity(AppTheme.shadowOpacity), radius: AppTheme.shadowRadius, y: 2)
    }

    // MARK: - Error Banner

    @ViewBuilder
    private func errorBanner(_ message: String) -> some View {
        HStack(spacing: 10) {
            Image(systemName: "exclamationmark.triangle.fill")
                .foregroundStyle(.red)
            Text(message)
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .lineLimit(2)
            Spacer()
            Button {
                Task { await refreshData() }
            } label: {
                Text("Retry")
                    .font(.subheadline.weight(.bold))
                    .foregroundStyle(.white)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 8)
                    .background(Capsule().fill(Color.onboardingAccent))
            }
        }
        .padding(14)
        .background(
            RoundedRectangle(cornerRadius: AppTheme.cornerRadiusMedium)
                .fill(Color(.secondarySystemGroupedBackground))
        )
        .shadow(color: .black.opacity(AppTheme.shadowOpacity), radius: AppTheme.shadowRadius, y: 2)
    }

    // MARK: - This Week Card

    private var thisWeekCard: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                Image(systemName: "shippingbox.fill")
                    .font(.title3)
                    .foregroundStyle(.brown)
                    .frame(width: 32, height: 32)
                    .background(.brown.opacity(0.12))
                    .clipShape(Circle())

                Text("This Week")
                    .font(.system(.headline, design: .rounded))
                Spacer()
            }

            // Order status
            if let order = status.currentOrder {
                HStack(spacing: 8) {
                    orderStatusIcon(order.status)
                    Text(orderStatusText(order))
                        .font(.subheadline)
                        .fontWeight(.medium)
                        .foregroundStyle(.secondary)
                }
                .padding(.bottom, 2)
            }

            // Plan name
            if let plan = livePlan ?? status.currentPlan {
                HStack(spacing: 8) {
                    Image(systemName: "fork.knife.circle.fill")
                        .font(.system(size: 14))
                        .foregroundStyle(.orange)
                    Text(plan.label)
                        .font(.subheadline)
                        .fontWeight(.semibold)
                }
            }

            Divider().padding(.vertical, 4)

            // Budget
            BudgetProgressView(used: status.budgetUsed, total: status.budgetTotal)
        }
        .padding(18)
        .background(Color(.secondarySystemGroupedBackground))
        .clipShape(RoundedRectangle(cornerRadius: AppTheme.cornerRadiusLarge))
        .shadow(color: .black.opacity(AppTheme.shadowOpacity), radius: AppTheme.shadowRadius, y: 4)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Weekly status card")
    }

    // MARK: - Calories Card

    private var caloriesCard: some View {
        VStack(spacing: 16) {
            HStack {
                Image(systemName: "flame.fill")
                    .font(.title3)
                    .foregroundStyle(.orange)
                    .frame(width: 32, height: 32)
                    .background(.orange.opacity(0.12))
                    .clipShape(Circle())

                Text("Calories")
                    .font(.system(.headline, design: .rounded))
                Spacer()
            }

            CalorieRingView(
                consumed: status.caloriesConsumed,
                target: status.calorieTarget
            )
            .frame(width: 160, height: 160)
            .padding(.vertical, 8)
        }
        .padding(18)
        .background(Color(.secondarySystemGroupedBackground))
        .clipShape(RoundedRectangle(cornerRadius: AppTheme.cornerRadiusLarge))
        .shadow(color: .black.opacity(AppTheme.shadowOpacity), radius: AppTheme.shadowRadius, y: 4)
    }

    // MARK: - Today's Meals Card

    private var todayMealsCard: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                Image(systemName: "sun.max.fill")
                    .font(.title3)
                    .foregroundStyle(.yellow)
                    .frame(width: 32, height: 32)
                    .background(.yellow.opacity(0.12))
                    .clipShape(Circle())

                Text("Today's Meals")
                    .font(.system(.headline, design: .rounded))
                Spacer()
                Text("\(status.todayMeals.reduce(0) { $0 + $1.calories }) cal total")
                    .font(.caption.weight(.bold))
                    .foregroundStyle(.tertiary)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background(Color(.systemGray6))
                    .clipShape(Capsule())
            }

            if status.todayMeals.isEmpty {
                EmptyStateView(
                    icon: "fork.knife.circle",
                    title: "No meals planned",
                    message: "Generate a plan for today to see your meals here."
                )
                .padding(.top, 4)
            } else {
                VStack(spacing: 10) {
                    ForEach(status.todayMeals) { meal in
                        NavigationLink {
                            MealDetailView(meal: meal)
                        } label: {
                            MealCard(meal: meal)
                        }
                        .buttonStyle(MealCardButtonStyle())
                    }
                }
            }
        }
        .padding(18)
        .background(Color(.secondarySystemGroupedBackground))
        .clipShape(RoundedRectangle(cornerRadius: AppTheme.cornerRadiusLarge))
        .shadow(color: .black.opacity(AppTheme.shadowOpacity), radius: AppTheme.shadowRadius, y: 4)
    }

    // MARK: - FAB

    private var logMealFAB: some View {
        Button {
            Haptics.impact(.medium)
            showMealLogger = true
        } label: {
            HStack(spacing: 8) {
                Image(systemName: "camera.fill")
                    .font(.system(size: 18, weight: .bold))
                Text("Log a meal")
                    .font(.system(.subheadline, design: .rounded))
                    .fontWeight(.bold)
            }
            .foregroundStyle(.white)
            .padding(.horizontal, 24)
            .padding(.vertical, 16)
            .background(
                Capsule()
                    .fill(Color.onboardingAccent.gradient)
                    .shadow(color: Color.onboardingAccent.opacity(0.4), radius: 10, y: 5)
            )
        }
        .padding(.trailing, 20)
        .padding(.bottom, 20)
        .accessibilityLabel("Log a meal with camera")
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

// MARK: - Button Styles

struct MealCardButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.97 : 1.0)
            .opacity(configuration.isPressed ? 0.9 : 1.0)
            .animation(.spring(response: 0.35, dampingFraction: 0.7), value: configuration.isPressed)
    }
}

#Preview {
    DashboardView()
        .environment(SubscriptionManager())
        .environment(APIClient())
        .environment(WebSocketClient())
}
