import SwiftUI

struct ApprovalFlowView: View {
    @Environment(WebSocketClient.self) private var webSocketClient
    @Environment(APIClient.self) private var apiClient
    @Environment(\.dismiss) private var dismiss

    /// A live WebSocket approval, if present.
    var approval: PendingApprovalWS?
    /// A mock approval for fallback display.
    var mockApproval: PendingApproval?

    @State private var selectedPlanId: String?
    @State private var isSubmitting = false
    @State private var showSuccess = false
    @State private var errorMessage: String?

    // MARK: - Derived State

    private var isPlanSelection: Bool {
        if let mock = mockApproval {
            if case .mealPlanChoice = mock.type { return true }
            return false
        }
        if let ws = approval {
            let t = ws.title.lowercased()
            return t.contains("plan") || t.contains("meal")
        }
        return true
    }

    private var title: String {
        approval?.title ?? (isPlanSelection ? "Choose Your Meal Plan" : "Review Your Order")
    }

    private var summary: String {
        approval?.summary ?? (isPlanSelection ? "Pick one of the plans below to start your week." : "Review and confirm your grocery order.")
    }

    // MARK: - Body

    var body: some View {
        NavigationStack {
            ZStack {
                if showSuccess {
                    successView
                        .transition(.scale.combined(with: .opacity))
                } else if isPlanSelection {
                    planSelectionContent
                } else {
                    checkoutConfirmationContent
                }
            }
            .animation(.spring(response: 0.5, dampingFraction: 0.85), value: showSuccess)
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .navigationBarLeading) {
                    Button("Cancel") { dismiss() }
                }
            }
            .alert("Error", isPresented: .constant(errorMessage != nil)) {
                Button("OK") { errorMessage = nil }
            } message: {
                Text(errorMessage ?? "")
            }
        }
    }

    // MARK: - Plan Selection

    private var planSelectionContent: some View {
        ScrollView {
            VStack(spacing: 20) {
                Text(summary)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal)
                    .padding(.top, 8)

                // Show 3 mock plan cards
                ForEach(Array(OnboardingState.mockPlans.enumerated()), id: \.element.id) { index, plan in
                    approvalPlanCard(plan: plan, colorIndex: index)
                }

                // Confirm button
                Button {
                    Haptics.impact(.medium)
                    Task { await submitDecision(approved: true) }
                } label: {
                    HStack(spacing: 8) {
                        if isSubmitting {
                            ProgressView().tint(.white)
                        }
                        Text("Confirm Selection")
                            .font(.system(.headline, design: .rounded))
                            .fontWeight(.bold)
                    }
                    .foregroundStyle(.white)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 16)
                    .background(
                        RoundedRectangle(cornerRadius: AppTheme.cornerRadiusMedium)
                            .fill(selectedPlanId != nil ? Color.onboardingAccent.gradient : Color.gray.gradient)
                    )
                }
                .disabled(selectedPlanId == nil || isSubmitting)
                .padding(.horizontal)
                .padding(.bottom, 32)
            }
        }
    }

    private func approvalPlanCard(plan: MealPlan, colorIndex: Int) -> some View {
        let isSelected = selectedPlanId == plan.id
        let accentColor: Color = switch colorIndex {
        case 0: Color.onboardingAccent
        case 1: Color(red: 0.40, green: 0.50, blue: 0.70)
        default: Color(red: 0.72, green: 0.45, blue: 0.30)
        }

        return VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text(plan.label)
                    .font(.system(.headline, design: .rounded))
                    .fontWeight(.bold)
                Spacer()
                if isSelected {
                    Image(systemName: "checkmark.circle.fill")
                        .font(.system(size: 24))
                        .foregroundStyle(accentColor)
                        .transition(.scale.combined(with: .opacity))
                }
            }

            Text(plan.strategy)
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .lineLimit(2)

            Divider()

            HStack(spacing: 0) {
                StatBadge(icon: "clock.fill", value: "\(String(format: "%.1f", plan.estimatedPrepHours))h", label: "prep")
                    .frame(maxWidth: .infinity)
                StatBadge(icon: "dollarsign.circle.fill", value: "$\(Int(plan.estimatedCost))", label: "cost")
                    .frame(maxWidth: .infinity)
                StatBadge(icon: "flame.fill", value: "\(Int(plan.calorieAdherenceP1 * 100))%", label: "fit")
                    .frame(maxWidth: .infinity)
            }

            // Highlight meals
            ForEach(plan.meals.prefix(3)) { meal in
                HStack(spacing: 8) {
                    Image(systemName: "fork.knife")
                        .font(.caption)
                        .foregroundStyle(accentColor)
                    Text(meal.name)
                        .font(.caption)
                        .fontWeight(.medium)
                        .lineLimit(1)
                    Spacer()
                    Text("\(meal.calories) cal")
                        .font(.caption2.weight(.bold))
                        .foregroundStyle(.secondary)
                }
            }
        }
        .padding(18)
        .background(
            ZStack {
                RoundedRectangle(cornerRadius: AppTheme.cornerRadiusLarge)
                    .fill(Color(.secondarySystemGroupedBackground))
                if isSelected {
                    RoundedRectangle(cornerRadius: AppTheme.cornerRadiusLarge)
                        .stroke(accentColor, lineWidth: 2)
                }
            }
        )
        .shadow(color: .black.opacity(isSelected ? 0.12 : AppTheme.shadowOpacity), radius: isSelected ? 12 : AppTheme.shadowRadius, y: 4)
        .scaleEffect(isSelected ? 1.02 : 1.0)
        .animation(.spring(response: 0.35, dampingFraction: 0.7), value: isSelected)
        .padding(.horizontal)
        .onTapGesture {
            Haptics.selection()
            withAnimation(.spring(response: 0.35, dampingFraction: 0.7)) {
                selectedPlanId = plan.id
            }
        }
    }

    // MARK: - Checkout Confirmation

    private var checkoutConfirmationContent: some View {
        let mockService = MockDataService.shared
        let order = mockService.weekStatus.currentOrder
        let items = order?.items ?? []
        let total = order?.estimatedTotal ?? 0

        return ScrollView {
            VStack(spacing: 20) {
                Text(summary)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal)
                    .padding(.top, 8)

                // Cart summary card
                VStack(alignment: .leading, spacing: 14) {
                    HStack {
                        Image(systemName: "cart.fill")
                            .font(.title3)
                            .foregroundStyle(.green)
                            .frame(width: 32, height: 32)
                            .background(.green.opacity(0.12))
                            .clipShape(Circle())
                        Text("Cart Summary")
                            .font(.system(.headline, design: .rounded))
                        Spacer()
                        Text("\(items.count) items")
                            .font(.caption.weight(.bold))
                            .foregroundStyle(.tertiary)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 4)
                            .background(Color(.systemGray6))
                            .clipShape(Capsule())
                    }

                    ForEach(items) { item in
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(item.name)
                                    .font(.subheadline)
                                    .fontWeight(.medium)
                                Text("Qty: \(item.quantity)")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                            Spacer()
                            Text("$\(item.estimatedPrice, specifier: "%.2f")")
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(.green)
                        }
                        .padding(.vertical, 2)
                        if item.id != items.last?.id {
                            Divider()
                        }
                    }

                    Divider()

                    HStack {
                        Text("Estimated Total")
                            .font(.headline)
                        Spacer()
                        Text("$\(total, specifier: "%.2f")")
                            .font(.title3.weight(.bold))
                            .foregroundStyle(.green)
                    }
                }
                .padding(18)
                .background(Color(.secondarySystemGroupedBackground))
                .clipShape(RoundedRectangle(cornerRadius: AppTheme.cornerRadiusLarge))
                .shadow(color: .black.opacity(AppTheme.shadowOpacity), radius: AppTheme.shadowRadius, y: 4)
                .padding(.horizontal)

                // Instacart link placeholder
                HStack(spacing: 8) {
                    Image(systemName: "link")
                        .foregroundStyle(.green)
                    Text("Order will be placed via Instacart")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }
                .padding(14)
                .background(
                    RoundedRectangle(cornerRadius: AppTheme.cornerRadiusSmall)
                        .fill(Color(.secondarySystemGroupedBackground))
                )
                .padding(.horizontal)

                // Confirm / Deny buttons
                VStack(spacing: 12) {
                    Button {
                        Haptics.impact(.medium)
                        Task { await submitDecision(approved: true) }
                    } label: {
                        HStack(spacing: 8) {
                            if isSubmitting {
                                ProgressView().tint(.white)
                            }
                            Text("Confirm Order")
                                .font(.system(.headline, design: .rounded))
                                .fontWeight(.bold)
                        }
                        .foregroundStyle(.white)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 16)
                        .background(
                            RoundedRectangle(cornerRadius: AppTheme.cornerRadiusMedium)
                                .fill(Color.onboardingAccent.gradient)
                        )
                    }
                    .disabled(isSubmitting)

                    Button {
                        Haptics.selection()
                        Task { await submitDecision(approved: false) }
                    } label: {
                        Text("Deny Order")
                            .font(.system(.subheadline, design: .rounded))
                            .fontWeight(.bold)
                            .foregroundStyle(.red)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 14)
                            .background(
                                RoundedRectangle(cornerRadius: AppTheme.cornerRadiusMedium)
                                    .fill(Color.red.opacity(0.1))
                            )
                    }
                    .disabled(isSubmitting)
                }
                .padding(.horizontal)
                .padding(.bottom, 32)
            }
        }
    }

    // MARK: - Submit Decision

    private func submitDecision(approved: Bool) async {
        isSubmitting = true
        defer { isSubmitting = false }

        if let ws = approval {
            do {
                var data: [String: AnyCodableValue]? = nil
                if let planId = selectedPlanId {
                    data = ["selectedPlanId": .string(planId)]
                }
                try await webSocketClient.decideApproval(
                    runId: ws.runId,
                    approvalId: ws.approvalId,
                    approved: approved,
                    data: data
                )
                Haptics.success()
                withAnimation {
                    showSuccess = true
                }
                try? await Task.sleep(for: .seconds(1.5))
                dismiss()
            } catch {
                errorMessage = error.localizedDescription
            }
        } else {
            // Mock path: just show success
            Haptics.success()
            withAnimation {
                showSuccess = true
            }
            try? await Task.sleep(for: .seconds(1.5))
            dismiss()
        }
    }

    // MARK: - Success View

    private var successView: some View {
        VStack(spacing: 24) {
            Spacer()

            ZStack {
                Circle()
                    .fill(Color.green.opacity(0.12))
                    .frame(width: 120, height: 120)
                Image(systemName: "checkmark.circle.fill")
                    .font(.system(size: 64))
                    .foregroundStyle(.green)
            }

            Text("Done!")
                .font(.system(.title, design: .rounded))
                .fontWeight(.bold)

            Text(isPlanSelection ? "Your plan has been confirmed." : "Your order decision has been submitted.")
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 40)

            Spacer()
        }
    }
}

#Preview {
    ApprovalFlowView(
        approval: nil,
        mockApproval: PendingApproval(type: .mealPlanChoice(count: 3), timestamp: Date())
    )
    .environment(WebSocketClient())
    .environment(APIClient())
}
