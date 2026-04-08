import SwiftUI
import StoreKit

struct PaywallView: View {
    @Environment(SubscriptionManager.self) private var subscriptionManager
    @Environment(\.dismiss) private var dismiss

    @State private var selectedPlan: PlanOption = .annual
    @State private var isPurchasing = false
    @State private var showSuccess = false
    @State private var purchaseError: String?
    @State private var appeared = false

    enum PlanOption: String {
        case monthly, annual
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 24) {
                    headerSection
                    usageStatsSection
                    planCardsSection
                    subscribeButton
                    restoreLink
                    termsSection
                }
                .padding(.horizontal, 24)
                .padding(.top, 20)
                .padding(.bottom, 40)
            }
            .background(Color.onboardingBackground)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        dismiss()
                    } label: {
                        Image(systemName: "xmark.circle.fill")
                            .font(.title3)
                            .foregroundStyle(Color.onboardingWarmGray)
                    }
                }
            }
            .overlay {
                if showSuccess {
                    successOverlay
                }
            }
        }
        .task {
            await subscriptionManager.loadProducts()
            withAnimation(.spring(response: 0.6)) {
                appeared = true
            }
        }
    }

    // MARK: - Header

    private var headerSection: some View {
        VStack(spacing: 12) {
            ZStack {
                Circle()
                    .fill(Color.onboardingAccentLight)
                    .frame(width: 80, height: 80)

                Image(systemName: "fork.knife.circle.fill")
                    .font(.system(size: 44))
                    .foregroundStyle(Color.onboardingAccent)
                    .symbolRenderingMode(.hierarchical)
            }
            .opacity(appeared ? 1 : 0)
            .scaleEffect(appeared ? 1 : 0.8)

            Text("Keep your grocery\nautopilot running")
                .font(.system(size: 28, weight: .bold, design: .rounded))
                .foregroundStyle(Color.onboardingText)
                .multilineTextAlignment(.center)
                .opacity(appeared ? 1 : 0)
                .offset(y: appeared ? 0 : 10)
        }
    }

    // MARK: - Usage Stats

    private var usageStatsSection: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("In the last 2 weeks")
                .font(.caption.weight(.semibold))
                .foregroundStyle(Color.onboardingWarmGray)
                .textCase(.uppercase)
                .tracking(0.5)

            VStack(spacing: 10) {
                usageRow(icon: "fork.knife", value: "28", label: "meals planned", color: .orange)
                usageRow(icon: "cart.fill", value: "$297", label: "in groceries ordered", color: Color.onboardingAccent)
                usageRow(icon: "clock.fill", value: "~5 hours", label: "saved", color: .blue)
                usageRow(icon: "leaf.fill", value: "~$43", label: "less food waste", color: Color(red: 0.45, green: 0.68, blue: 0.35))
            }
        }
        .padding(18)
        .background(
            RoundedRectangle(cornerRadius: 16)
                .fill(Color.onboardingCard)
                .shadow(color: .black.opacity(0.05), radius: 8, y: 3)
        )
        .opacity(appeared ? 1 : 0)
        .offset(y: appeared ? 0 : 15)
        .animation(.spring(response: 0.6).delay(0.1), value: appeared)
    }

    private func usageRow(icon: String, value: String, label: String, color: Color) -> some View {
        HStack(spacing: 12) {
            Image(systemName: icon)
                .font(.system(size: 14))
                .foregroundStyle(color)
                .frame(width: 28, height: 28)
                .background(color.opacity(0.12))
                .clipShape(RoundedRectangle(cornerRadius: 7))

            Text(value)
                .font(.subheadline.weight(.bold))
                .foregroundStyle(Color.onboardingText)

            Text(label)
                .font(.subheadline)
                .foregroundStyle(.secondary)

            Spacer()
        }
    }

    // MARK: - Plan Cards

    private var planCardsSection: some View {
        VStack(spacing: 12) {
            planCard(
                option: .monthly,
                title: "Monthly",
                price: subscriptionManager.monthlyProduct?.displayPrice ?? "$9.99",
                period: "/month",
                badge: "Most flexible",
                badgeColor: Color.onboardingWarmGray,
                subtitle: nil
            )

            planCard(
                option: .annual,
                title: "Annual",
                price: subscriptionManager.annualProduct?.displayPrice ?? "$79.99",
                period: "/year",
                badge: "Save 33%",
                badgeColor: Color.onboardingAccent,
                subtitle: "$6.67/month"
            )
        }
        .opacity(appeared ? 1 : 0)
        .offset(y: appeared ? 0 : 15)
        .animation(.spring(response: 0.6).delay(0.2), value: appeared)
    }

    private func planCard(
        option: PlanOption,
        title: String,
        price: String,
        period: String,
        badge: String,
        badgeColor: Color,
        subtitle: String?
    ) -> some View {
        let isSelected = selectedPlan == option

        return Button {
            Haptics.selection()
            withAnimation(.spring(response: 0.35, dampingFraction: 0.7)) {
                selectedPlan = option
            }
        } label: {
            HStack(spacing: 16) {
                // Radio indicator
                ZStack {
                    Circle()
                        .strokeBorder(isSelected ? Color.onboardingAccent : Color.onboardingProgressTrack, lineWidth: 2)
                        .frame(width: 24, height: 24)

                    if isSelected {
                        Circle()
                            .fill(Color.onboardingAccent)
                            .frame(width: 14, height: 14)
                            .transition(.scale.combined(with: .opacity))
                    }
                }

                VStack(alignment: .leading, spacing: 4) {
                    HStack(spacing: 8) {
                        Text(title)
                            .font(.system(.headline, design: .rounded))
                            .fontWeight(.bold)
                            .foregroundStyle(Color.onboardingText)

                        Text(badge)
                            .font(.system(size: 10, weight: .black, design: .rounded))
                            .foregroundStyle(badgeColor)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 4)
                            .background(
                                Capsule()
                                    .fill(badgeColor.opacity(0.12))
                            )
                    }

                    if let subtitle {
                        Text(subtitle)
                            .font(.system(.caption, design: .rounded))
                            .fontWeight(.bold)
                            .foregroundStyle(.secondary)
                    }
                }

                Spacer()

                VStack(alignment: .trailing, spacing: 0) {
                    Text(price)
                        .font(.system(.title3, design: .rounded))
                        .fontWeight(.bold)
                        .foregroundStyle(Color.onboardingText)
                    Text(period)
                        .font(.system(.caption, design: .rounded))
                        .fontWeight(.bold)
                        .foregroundStyle(.secondary)
                        .textCase(.uppercase)
                }
            }
            .padding(20)
            .background(
                RoundedRectangle(cornerRadius: AppTheme.cornerRadiusMedium)
                    .fill(Color.onboardingCard)
                    .shadow(color: .black.opacity(isSelected ? 0.1 : 0.05), radius: isSelected ? 12 : 8, y: isSelected ? 6 : 3)
                    .overlay(
                        RoundedRectangle(cornerRadius: AppTheme.cornerRadiusMedium)
                            .strokeBorder(isSelected ? Color.onboardingAccent : Color.clear, lineWidth: 2)
                    )
            )
            .scaleEffect(isSelected ? 1.02 : 1.0)
            .animation(.spring(response: 0.35, dampingFraction: 0.7), value: isSelected)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(title) plan, \(price) \(period)")
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }

    // MARK: - Subscribe Button

    private var subscribeButton: some View {
        Button {
            Task { await performPurchase() }
        } label: {
            HStack(spacing: 8) {
                if isPurchasing {
                    ProgressView()
                        .tint(.white)
                } else {
                    Text("Subscribe")
                        .font(.headline)
                }
            }
            .foregroundStyle(.white)
            .frame(maxWidth: .infinity)
            .frame(height: 56)
            .background(
                RoundedRectangle(cornerRadius: 16)
                    .fill(Color.onboardingAccent)
            )
        }
        .disabled(isPurchasing)
        .opacity(isPurchasing ? 0.8 : 1.0)
        .opacity(appeared ? 1 : 0)
        .animation(.spring(response: 0.6).delay(0.3), value: appeared)
    }

    // MARK: - Restore

    private var restoreLink: some View {
        Button {
            Task {
                await subscriptionManager.restorePurchases()
                if subscriptionManager.subscriptionStatus == .active {
                    showSuccessAnimation()
                }
            }
        } label: {
            Text("Restore Purchases")
                .font(.subheadline.weight(.medium))
                .foregroundStyle(Color.onboardingAccent)
        }
    }

    // MARK: - Terms

    private var termsSection: some View {
        VStack(spacing: 6) {
            Text("Recurring billing. Cancel anytime in Settings.")
                .font(.caption2)
                .foregroundStyle(.tertiary)

            HStack(spacing: 16) {
                Button("Terms of Service") { /* Open URL */ }
                Button("Privacy Policy") { /* Open URL */ }
            }
            .font(.caption2)
            .foregroundStyle(Color.onboardingWarmGray)
        }
        .padding(.top, 4)
    }

    // MARK: - Success Overlay

    private var successOverlay: some View {
        ZStack {
            Color.black.opacity(0.4)
                .ignoresSafeArea()

            VStack(spacing: 20) {
                Image(systemName: "checkmark.circle.fill")
                    .font(.system(size: 64))
                    .foregroundStyle(Color.onboardingAccent)
                    .symbolEffect(.bounce, value: showSuccess)

                Text("You're all set!")
                    .font(.title2.weight(.bold))
                    .foregroundStyle(Color.onboardingText)

                Text("Your grocery autopilot is active.")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
            .padding(40)
            .background(
                RoundedRectangle(cornerRadius: 24)
                    .fill(Color.onboardingCard)
                    .shadow(color: .black.opacity(0.15), radius: 20, y: 8)
            )
            .transition(.scale.combined(with: .opacity))
        }
    }

    // MARK: - Actions

    private func performPurchase() async {
        let product: Product?
        switch selectedPlan {
        case .monthly: product = subscriptionManager.monthlyProduct
        case .annual:  product = subscriptionManager.annualProduct
        }

        guard let product else {
            purchaseError = "Product not available. Please try again."
            return
        }

        isPurchasing = true
        defer { isPurchasing = false }

        do {
            let success = try await subscriptionManager.purchase(product)
            if success {
                showSuccessAnimation()
            }
        } catch {
            purchaseError = error.localizedDescription
        }
    }

    private func showSuccessAnimation() {
        withAnimation(.spring(response: 0.5, dampingFraction: 0.7)) {
            showSuccess = true
        }

        Task {
            try? await Task.sleep(for: .seconds(1.8))
            withAnimation {
                showSuccess = false
            }
            try? await Task.sleep(for: .seconds(0.3))
            dismiss()
        }
    }
}

#Preview {
    PaywallView()
        .environment(SubscriptionManager())
}
