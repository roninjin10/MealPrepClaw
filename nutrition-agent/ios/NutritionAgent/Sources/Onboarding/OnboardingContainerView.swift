import SwiftUI

struct OnboardingContainerView: View {
    @State private var state = OnboardingState()

    var body: some View {
        VStack(spacing: 0) {
            // Progress bar (hidden on welcome screen)
            if state.currentStep > 0 {
                OnboardingProgressBar(progress: state.progress, currentStep: state.currentStep, totalSteps: state.totalSteps)
                    .padding(.horizontal, 24)
                    .padding(.top, 8)
                    .transition(.opacity)
            }

            // Step content
            TabView(selection: $state.currentStep) {
                WelcomeView(state: state)
                    .tag(0)
                HouseholdView(state: state)
                    .tag(1)
                HealthConnectView(state: state)
                    .tag(2)
                GroceryConnectView(state: state)
                    .tag(3)
                PantryScanView(state: state)
                    .tag(4)
                CookingStyleView(state: state)
                    .tag(5)
                GoalsView(state: state)
                    .tag(6)
                BudgetView(state: state)
                    .tag(7)
                DietaryView(state: state)
                    .tag(8)
                PlanPreviewView(state: state)
                    .tag(9)
            }
            .tabViewStyle(.page(indexDisplayMode: .never))
            .animation(.easeInOut(duration: 0.35), value: state.currentStep)
        }
        .background(Color.onboardingBackground)
    }
}

// MARK: - Progress Bar

struct OnboardingProgressBar: View {
    let progress: Double
    let currentStep: Int
    let totalSteps: Int

    var body: some View {
        VStack(spacing: 6) {
            HStack {
                Button(action: {}) {
                    // Back button placeholder — actual back is handled per-view
                }
                Spacer()
                Text("Step \(currentStep) of \(totalSteps - 1)")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                Spacer()
                // Balancing spacer
                Color.clear.frame(width: 44, height: 1)
            }

            GeometryReader { geometry in
                ZStack(alignment: .leading) {
                    RoundedRectangle(cornerRadius: 4)
                        .fill(Color.onboardingProgressTrack)
                        .frame(height: 6)

                    RoundedRectangle(cornerRadius: 4)
                        .fill(Color.onboardingAccent)
                        .frame(width: geometry.size.width * progress, height: 6)
                        .animation(.easeInOut(duration: 0.4), value: progress)
                }
            }
            .frame(height: 6)
        }
    }
}

// MARK: - Shared Onboarding Components

struct OnboardingHeader: View {
    let title: String
    var subtitle: String? = nil

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title)
                .font(.system(size: 28, weight: .bold, design: .rounded))
                .foregroundStyle(Color.onboardingText)

            if let subtitle {
                Text(subtitle)
                    .font(.body)
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 24)
    }
}

struct OnboardingBackButton: View {
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 4) {
                Image(systemName: "chevron.left")
                    .font(.system(size: 14, weight: .semibold))
                Text("Back")
                    .font(.subheadline.weight(.medium))
            }
            .foregroundStyle(Color.onboardingAccent)
        }
        .padding(.horizontal, 24)
        .padding(.top, 4)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct OnboardingPrimaryButton: View {
    let title: String
    var isEnabled: Bool = true
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(title)
                .font(.headline)
                .foregroundStyle(.white)
                .frame(maxWidth: .infinity)
                .frame(height: 56)
                .background(
                    RoundedRectangle(cornerRadius: 16)
                        .fill(isEnabled ? Color.onboardingAccent : Color.gray.opacity(0.3))
                )
        }
        .disabled(!isEnabled)
        .padding(.horizontal, 24)
    }
}

struct OnboardingSecondaryButton: View {
    let title: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(title)
                .font(.subheadline.weight(.medium))
                .foregroundStyle(Color.onboardingAccent)
        }
        .padding(.top, 8)
    }
}

// MARK: - Preview

#Preview {
    OnboardingContainerView()
}
