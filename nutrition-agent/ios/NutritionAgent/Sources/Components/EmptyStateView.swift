import SwiftUI

struct EmptyStateView: View {
    let icon: String
    let title: String
    let message: String
    var actionLabel: String? = nil
    var action: (() -> Void)? = nil
    
    @State private var mascotOffset: CGFloat = 0

    var body: some View {
        VStack(spacing: 16) {
            // Mascot illustration
            ZStack {
                Circle()
                    .fill(Color.onboardingAccentLight)
                    .frame(width: 100, height: 100)
                
                // Friendly mascot (apple with a face)
                Text("🍎")
                    .font(.system(size: 60))
                    .offset(y: mascotOffset)
                    .overlay(alignment: .bottom) {
                        Text("⌣") // Smile
                            .font(.system(size: 20, weight: .bold))
                            .foregroundStyle(.black.opacity(0.6))
                            .offset(y: -15)
                    }
                    .overlay(alignment: .center) {
                        HStack(spacing: 16) {
                            Circle().fill(.black.opacity(0.6)).frame(width: 4, height: 4)
                            Circle().fill(.black.opacity(0.6)).frame(width: 4, height: 4)
                        }
                        .offset(y: -10)
                    }
            }
            .padding(.bottom, 8)
            .onAppear {
                withAnimation(.easeInOut(duration: 1.5).repeatForever(autoreverses: true)) {
                    mascotOffset = -10
                }
            }

            VStack(spacing: 8) {
                HStack(spacing: 8) {
                    Image(systemName: icon)
                        .font(.headline)
                        .foregroundStyle(Color.onboardingAccent)
                    Text(title)
                        .font(.headline)
                        .foregroundStyle(.primary)
                }

                Text(message)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 40)
                    .lineSpacing(4)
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
