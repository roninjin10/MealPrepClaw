import SwiftUI

struct EmptyStateView: View {
    let icon: String
    let title: String
    let message: String
    var actionLabel: String? = nil
    var action: (() -> Void)? = nil

    var body: some View {
        VStack(spacing: 16) {
            ZStack {
                Circle()
                    .fill(Color.onboardingAccentLight)
                    .frame(width: 80, height: 80)

                Image(systemName: icon)
                    .font(.system(size: 36))
                    .foregroundStyle(Color.onboardingAccent)
            }
            .padding(.bottom, 8)

            VStack(spacing: 6) {
                Text(title)
                    .font(.headline)
                    .foregroundStyle(.primary)

                Text(message)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 40)
            }

            if let actionLabel, let action {
                Button(action: action) {
                    Text(actionLabel)
                        .font(.subheadline)
                        .fontWeight(.bold)
                        .foregroundStyle(.white)
                        .padding(.horizontal, 24)
                        .padding(.vertical, 12)
                        .background(Color.onboardingAccent)
                        .clipShape(Capsule())
                }
                .padding(.top, 8)
            }
        }
        .padding(.vertical, 40)
        .frame(maxWidth: .infinity)
        .background(Color(.secondarySystemGroupedBackground))
        .clipShape(RoundedRectangle(cornerRadius: AppTheme.cornerRadiusLarge))
    }
}

#Preview {
    VStack(spacing: 20) {
        EmptyStateView(
            icon: "cart.badge.minus",
            title: "No orders yet",
            message: "When you approve a meal plan, your grocery orders will appear here.",
            actionLabel: "Plan my week",
            action: {}
        )
        
        EmptyStateView(
            icon: "camera.fill",
            title: "No logs found",
            message: "Start logging your meals to track your nutrition progress."
        )
    }
    .padding()
    .background(Color(.systemGroupedBackground))
}
