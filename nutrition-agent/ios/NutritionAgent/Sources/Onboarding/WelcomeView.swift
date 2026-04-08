import SwiftUI

struct WelcomeView: View {
    var state: OnboardingState

    @State private var animate = false
    @State private var showPills = false

    var body: some View {
        VStack(spacing: 0) {
            Spacer()

            // Hero illustration area
            ZStack {
                Circle()
                    .fill(Color.onboardingAccentLight)
                    .frame(width: 220, height: 220)
                    .scaleEffect(animate ? 1.05 : 0.95)
                    .animation(.easeInOut(duration: 3.0).repeatForever(autoreverses: true), value: animate)

                Image(systemName: "fork.knife.circle.fill")
                    .font(.system(size: 110))
                    .foregroundStyle(Color.onboardingAccent.gradient)
                    .symbolRenderingMode(.hierarchical)
                    .shadow(color: Color.onboardingAccent.opacity(0.2), radius: 10, y: 5)
            }
            .padding(.bottom, 48)

            // Title
            Text("Let's set up your weekly\ngrocery autopilot.")
                .font(.system(size: 32, weight: .bold, design: .rounded))
                .foregroundStyle(Color.onboardingText)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 32)
                .padding(.bottom, 20)
                .opacity(animate ? 1 : 0)
                .offset(y: animate ? 0 : 20)

            // Tagline
            Text("We'll plan your meals, order your groceries, and make sure nothing goes to waste.")
                .font(.system(.body, design: .rounded))
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 40)
                .padding(.bottom, 32)
                .opacity(animate ? 1 : 0)
                .offset(y: animate ? 0 : 20)

            // Feature pills
            VStack(spacing: 12) {
                FeaturePill(icon: "calendar", text: "Personalized meal plans")
                    .offset(x: showPills ? 0 : -20, y: 0)
                    .opacity(showPills ? 1 : 0)
                FeaturePill(icon: "cart.fill", text: "Automatic grocery orders")
                    .offset(x: showPills ? 0 : 20, y: 0)
                    .opacity(showPills ? 1 : 0)
                FeaturePill(icon: "leaf.fill", text: "Zero food waste")
                    .offset(x: showPills ? 0 : -20, y: 0)
                    .opacity(showPills ? 1 : 0)
            }
            .padding(.top, 8)

            Spacer()
            Spacer()

            // Get Started button
            OnboardingPrimaryButton(title: "Get Started") {
                state.nextStep()
            }
            .padding(.bottom, 16)
            .opacity(animate ? 1 : 0)

            Text("Takes about 3 minutes")
                .font(.system(.caption, design: .rounded))
                .fontWeight(.semibold)
                .foregroundStyle(.tertiary)
                .padding(.bottom, 40)
        }
        .onAppear {
            withAnimation(.spring(response: 0.8, dampingFraction: 0.7).delay(0.2)) {
                animate = true
            }
            withAnimation(.spring(response: 0.8, dampingFraction: 0.7).delay(0.5)) {
                showPills = true
            }
        }
        .accessibilityElement(children: .combine)
    }
}

struct FeaturePill: View {
    let icon: String
    let text: String

    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: icon)
                .font(.system(size: 14, weight: .bold))
                .foregroundStyle(Color.onboardingAccent)
                .frame(width: 24)

            Text(text)
                .font(.system(.subheadline, design: .rounded))
                .fontWeight(.bold)
                .foregroundStyle(Color.onboardingText)
        }
        .padding(.horizontal, 20)
        .padding(.vertical, 12)
        .background(
            Capsule()
                .fill(Color.onboardingCard)
                .shadow(color: .black.opacity(0.04), radius: 6, y: 3)
        )
    }
}

#Preview {
    WelcomeView(state: OnboardingState())
        .background(Color.onboardingBackground)
}
