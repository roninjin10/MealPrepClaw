import SwiftUI

struct ApprovalFlowView: View {
    @Environment(WebSocketClient.self) private var webSocketClient
    @Environment(APIClient.self) private var apiClient
    @Environment(\.dismiss) private var dismiss

    let approvalID: PendingApprovalWS.ID

    private var approval: PendingApprovalWS? {
        webSocketClient.pendingApprovals.first { $0.id == approvalID }
    }

    @State private var selectedPlanId: String?
    @State private var isSubmitting = false
    @State private var isLoading = false
    @State private var errorMessage: String?

    var body: some View {
        NavigationStack {
            Group {
                if let approval {
                    if approval.hasDetails, let plans = approval.plans {
                        planSelectionContent(approval, plans: plans)
                    } else if approval.hasDetails, let order = approval.order {
                        checkoutConfirmationContent(approval, order: order)
                    } else {
                        ContentUnavailableView {
                            Label("Details unavailable", systemImage: "exclamationmark.triangle")
                        } description: {
                            Text("You can review this request once the details are available.")
                        } actions: {
                            Button(isLoading ? "Loading…" : "Retry") {
                                Task { await retry(approval) }
                            }
                            .disabled(isLoading)
                        }
                    }
                }
            }
            .navigationTitle(approval?.title ?? "Review")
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

    private func planSelectionContent(_ approval: PendingApprovalWS, plans: [ApprovalPlan]) -> some View {
        ScrollView {
            VStack(spacing: 20) {
                Text(approval.summary)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal)
                    .padding(.top, 8)

                ForEach(Array(plans.enumerated()), id: \.element.id) { index, plan in
                    approvalPlanCard(plan: plan, colorIndex: index)
                }

                // Confirm button
                Button {
                    Haptics.impact(.medium)
                    Task { await submitDecision(approval, approved: true) }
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
                .disabled(!plans.contains { $0.id == selectedPlanId } || isSubmitting || isLoading)
                .padding(.horizontal)
                .padding(.bottom, 32)
            }
        }
    }

    private func approvalPlanCard(plan: ApprovalPlan, colorIndex: Int) -> some View {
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

            Text(plan.strategy.replacingOccurrences(of: "_", with: " ").capitalized)
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .lineLimit(2)

            Divider()

            HStack(spacing: 0) {
                StatBadge(icon: "clock.fill", value: "\(String(format: "%.1f", plan.estimated_prep_hours))h", label: "prep")
                    .frame(maxWidth: .infinity)
                StatBadge(icon: "dollarsign.circle.fill", value: "$\(String(format: "%.2f", plan.estimated_cost))", label: "cost")
                    .frame(maxWidth: .infinity)
                StatBadge(icon: "flame.fill", value: "\(String(format: "%.0f", plan.calorie_adherence_p1 * 100))%", label: "fit")
                    .frame(maxWidth: .infinity)
            }

            // Highlight meals
            ForEach(Array(plan.meals.prefix(3).enumerated()), id: \.offset) { _, meal in
                HStack(spacing: 8) {
                    Image(systemName: "fork.knife")
                        .font(.caption)
                        .foregroundStyle(accentColor)
                    Text(meal.meal_name)
                        .font(.caption)
                        .fontWeight(.medium)
                        .lineLimit(1)
                    Spacer()
                    Text("\(meal.calories, specifier: "%.0f") cal")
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

    private func checkoutConfirmationContent(_ approval: PendingApprovalWS, order: ApprovalOrder) -> some View {
        let items = order.items
        let total = order.estimated_total

        return ScrollView {
            VStack(spacing: 20) {
                Text(approval.summary)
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

                    ForEach(Array(items.enumerated()), id: \.offset) { index, item in
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(item.name)
                                    .font(.subheadline)
                                    .fontWeight(.medium)
                                Text("\(item.qty.formatted()) \(item.unit)")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                            Spacer()
                            Text("$\(item.estimated_price, specifier: "%.2f")")
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(.green)
                        }
                        .padding(.vertical, 2)
                        if index < items.count - 1 {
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

                // Confirm / Deny buttons
                VStack(spacing: 12) {
                    Button {
                        Haptics.impact(.medium)
                        Task { await submitDecision(approval, approved: true) }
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
                    .disabled(isSubmitting || isLoading)

                    Button {
                        Haptics.selection()
                        Task { await submitDecision(approval, approved: false) }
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
                    .disabled(isSubmitting || isLoading)
                }
                .padding(.horizontal)
                .padding(.bottom, 32)
            }
        }
    }

    @MainActor
    private func retry(_ request: PendingApprovalWS) async {
        guard !isLoading else { return }
        isLoading = true
        defer { isLoading = false }
        do {
            let pending = try await apiClient.getPendingApprovals()
            webSocketClient.retryDetails(for: request, from: pending)
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    @MainActor
    private func submitDecision(_ request: PendingApprovalWS, approved: Bool) async {
        guard !isSubmitting, !isLoading else { return }
        isSubmitting = true
        defer { isSubmitting = false }
        do {
            try await webSocketClient.decideApproval(request, approved: approved, selectedPlanId: selectedPlanId)
            Haptics.success()
            // Removing this request from the live queue closes its sheet.
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}
