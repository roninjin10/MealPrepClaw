import SwiftUI

struct WelcomeView: View {
    var state: OnboardingState

    @State private var animate = false

    var body: some View {
        VStack(spacing: 0) {
            Spacer()

            // Hero illustration area
            ZStack {
                Circle()
                    .fill(Color.onboardingAccentLight)
                    .frame(width: 200, height: 200)
                    .scaleEffect(animate ? 1.05 : 1.0)
                    .animation(.easeInOut(duration: 2.0).repeatForever(autoreverses: true), value: animate)

                Image(systemName: "fork.knife.circle.fill")
                    .font(.system(size: 100))
                    .foregroundStyle(Color.onboardingAccent)
                    .symbolRenderingMode(.hierarchical)
            }
            .padding(.bottom, 40)

            // Title
            Text("Let's set up your weekly\ngrocery autopilot.")
                .font(.system(size: 30, weight: .bold, design: .rounded))
                .foregroundStyle(Color.onboardingText)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 32)
                .padding(.bottom, 16)

            // Tagline
            Text("We'll plan your meals, order your groceries, and make sure nothing goes to waste.")
                .font(.body)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 40)
                .padding(.bottom, 12)

            // Feature pills
            VStack(spacing: 10) {
                FeaturePill(icon: "calendar", text: "Personalized meal plans")
                FeaturePill(icon: "cart.fill", text: "Automatic grocery orders")
                FeaturePill(icon: "leaf.fill", text: "Zero food waste")
            }
            .padding(.top, 8)

            Spacer()
            Spacer()

            // Get Started button
            OnboardingPrimaryButton(title: "Get Started") {
                state.nextStep()
            }
            .padding(.bottom, 16)

            Text("Takes about 3 minutes")
                .font(.caption)
                .foregroundStyle(.tertiary)
                .padding(.bottom, 40)
        }
        .onAppear {
            animate = true
        }
    }
}

struct FeaturePill: View {
    let icon: String
    let text: String

    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: icon)
                .font(.system(size: 14))
                .foregroundStyle(Color.onboardingAccent)
                .frame(width: 24)

            Text(text)
                .font(.subheadline)
                .foregroundStyle(Color.onboardingText)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .background(
            Capsule()
                .fill(Color.onboardingCard)
                .shadow(color: .black.opacity(0.04), radius: 4, y: 2)
        )
    }
}

#Preview {
    WelcomeView(state: OnboardingState())
        .background(Color.onboardingBackground)
}
