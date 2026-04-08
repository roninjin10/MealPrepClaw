import SwiftUI

struct HealthConnectView: View {
    var state: OnboardingState

    @State private var showConnected = false

    var body: some View {
        VStack(spacing: 0) {
            OnboardingBackButton {
                state.previousStep()
            }

            ScrollView {
                VStack(spacing: 28) {
                    OnboardingHeader(
                        title: "Connect Apple Health",
                        subtitle: "We use your activity data to calculate the right calorie targets for each person."
                    )

                    // Apple Health icon
                    ZStack {
                        RoundedRectangle(cornerRadius: 24)
                            .fill(Color.onboardingCard)
                            .shadow(color: .black.opacity(0.06), radius: 12, y: 4)
                            .frame(width: 100, height: 100)

                        Image(systemName: "heart.fill")
                            .font(.system(size: 44))
                            .foregroundStyle(.red.gradient)
                    }
                    .padding(.top, 8)

                    // What we read
                    VStack(alignment: .leading, spacing: 16) {
                        Text("What we'll read")
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(Color.onboardingText)

                        HealthDataRow(
                            icon: "figure.walk",
                            title: "Daily Activity",
                            description: "Steps and active calories to adjust your meal plan"
                        )

                        HealthDataRow(
                            icon: "flame.fill",
                            title: "Calories Burned",
                            description: "Total energy expenditure for accurate calorie targets"
                        )

                        HealthDataRow(
                            icon: "scalemass.fill",
                            title: "Weight",
                            description: "Track progress toward your goals over time"
                        )
                    }
                    .padding(20)
                    .background(
                        RoundedRectangle(cornerRadius: 16)
                            .fill(Color.onboardingCard)
                            .shadow(color: .black.opacity(0.04), radius: 8, y: 2)
                    )
                    .padding(.horizontal, 24)

                    // Privacy note
                    HStack(spacing: 8) {
                        Image(systemName: "lock.shield.fill")
                            .font(.system(size: 14))
                            .foregroundStyle(Color.onboardingAccent)

                        Text("Your health data stays on your device. We never upload raw health records.")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                    .padding(.horizontal, 24)

                    if showConnected {
                        // Connected state
                        HStack(spacing: 8) {
                            Image(systemName: "checkmark.circle.fill")
                                .foregroundStyle(Color.onboardingAccent)
                            Text("Apple Health connected")
                                .font(.subheadline.weight(.medium))
                                .foregroundStyle(Color.onboardingAccent)
                        }
                        .padding(.vertical, 12)
                        .padding(.horizontal, 20)
                        .background(
                            Capsule()
                                .fill(Color.onboardingAccentLight)
                        )
                        .transition(.scale.combined(with: .opacity))
                    }

                    Spacer(minLength: 100)
                }
                .padding(.top, 16)
            }

            // Buttons
            VStack(spacing: 8) {
                Divider()

                if !showConnected {
                    OnboardingPrimaryButton(title: "Connect Apple Health") {
                        withAnimation(.spring(response: 0.4)) {
                            state.healthKitConnected = true
                            showConnected = true
                        }
                        // Auto-advance after a moment
                        DispatchQueue.main.asyncAfter(deadline: .now() + 1.0) {
                            state.nextStep()
                        }
                    }
                    .padding(.top, 12)

                    OnboardingSecondaryButton(title: "Skip for now") {
                        state.healthKitConnected = false
                        state.nextStep()
                    }
                    .padding(.bottom, 16)
                } else {
                    OnboardingPrimaryButton(title: "Continue") {
                        state.nextStep()
                    }
                    .padding(.vertical, 16)
                }
            }
            .background(Color.onboardingBackground)
        }
    }
}

struct HealthDataRow: View {
    let icon: String
    let title: String
    let description: String

    var body: some View {
        HStack(alignment: .top, spacing: 16) {
            Image(systemName: icon)
                .font(.system(size: 20, weight: .bold))
                .foregroundStyle(Color.onboardingAccent)
                .frame(width: 40, height: 40)
                .background(Color.onboardingAccentLight)
                .clipShape(Circle())

            VStack(alignment: .leading, spacing: 4) {
                Text(title)
                    .font(.system(.subheadline, design: .rounded))
                    .fontWeight(.bold)
                    .foregroundStyle(Color.onboardingText)

                Text(description)
                    .font(.system(.caption, design: .rounded))
                    .fontWeight(.medium)
                    .foregroundStyle(.secondary)
                    .lineSpacing(2)
            }
        }
        .accessibilityElement(children: .combine)
    }
}

#Preview {
    HealthConnectView(state: OnboardingState())
        .background(Color.onboardingBackground)
}
