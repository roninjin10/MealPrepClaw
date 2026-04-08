import SwiftUI

struct CookingStyleView: View {
    var state: OnboardingState

    var body: some View {
        VStack(spacing: 0) {
            OnboardingBackButton {
                state.previousStep()
            }

            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    OnboardingHeader(
                        title: "How much cooking do you want to do?",
                        subtitle: "This shapes your meal plan strategy. You can always change it later."
                    )

                    VStack(spacing: 14) {
                        CookingStyleCard(
                            emoji: "fork.knife",
                            title: "I like cooking",
                            description: "3-4 batch cook sessions per week. More variety, lower cost.",
                            exampleDay: "Monday: Prep Mediterranean bowls + marinate chicken. Wednesday: Stir-fry night + prep overnight oats.",
                            style: .lovesCooking,
                            isSelected: state.cookingStyle == .lovesCooking
                        ) {
                            withAnimation(.spring(response: 0.35, dampingFraction: 0.7)) {
                                state.cookingStyle = .lovesCooking
                            }
                        }

                        CookingStyleCard(
                            emoji: "frying.pan",
                            title: "Minimal effort",
                            description: "1-2 easy batch cooks plus lots of grab-and-go options.",
                            exampleDay: "Sunday: Big prep session (1.5 hrs). Rest of week: reheat, assemble, grab-and-go.",
                            style: .minimalEffort,
                            isSelected: state.cookingStyle == .minimalEffort
                        ) {
                            withAnimation(.spring(response: 0.35, dampingFraction: 0.7)) {
                                state.cookingStyle = .minimalEffort
                            }
                        }

                        CookingStyleCard(
                            emoji: "takeoutbag.and.cup.and.straw",
                            title: "Zero cooking",
                            description: "All prepared foods, salad kits, rotisserie chicken. Maximum convenience.",
                            exampleDay: "Every day: Salad kits, deli items, pre-cooked proteins, fresh fruit. No cooking required.",
                            style: .zeroCooking,
                            isSelected: state.cookingStyle == .zeroCooking
                        ) {
                            withAnimation(.spring(response: 0.35, dampingFraction: 0.7)) {
                                state.cookingStyle = .zeroCooking
                            }
                        }
                    }
                    .padding(.horizontal, 24)

                    Spacer(minLength: 100)
                }
                .padding(.top, 16)
            }

            VStack(spacing: 0) {
                Divider()
                OnboardingPrimaryButton(title: "Continue") {
                    state.nextStep()
                }
                .padding(.vertical, 16)
            }
            .background(Color.onboardingBackground)
        }
    }
}

struct CookingStyleCard: View {
    let emoji: String
    let title: String
    let description: String
    let exampleDay: String
    let style: CookingStyle
    let isSelected: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 12) {
                HStack(spacing: 12) {
                    Image(systemName: emoji)
                        .font(.system(size: 28))
                        .foregroundStyle(isSelected ? Color.onboardingAccent : .secondary)
                        .frame(width: 40)

                    VStack(alignment: .leading, spacing: 2) {
                        Text(title)
                            .font(.headline)
                            .foregroundStyle(Color.onboardingText)

                        Text(description)
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                            .fixedSize(horizontal: false, vertical: true)
                    }

                    Spacer()

                    if isSelected {
                        Image(systemName: "checkmark.circle.fill")
                            .font(.system(size: 24))
                            .foregroundStyle(Color.onboardingAccent)
                            .transition(.scale.combined(with: .opacity))
                    }
                }

                // Example day
                if isSelected {
                    Divider()

                    HStack(alignment: .top, spacing: 8) {
                        Image(systemName: "lightbulb.fill")
                            .font(.system(size: 12))
                            .foregroundStyle(.orange)
                            .padding(.top, 2)

                        Text(exampleDay)
                            .font(.caption)
                            .foregroundStyle(.secondary)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .transition(.opacity.combined(with: .move(edge: .top)))
                }
            }
            .padding(18)
            .background(
                RoundedRectangle(cornerRadius: 16)
                    .fill(Color.onboardingCard)
                    .shadow(color: .black.opacity(0.05), radius: 8, y: 2)
                    .overlay(
                        RoundedRectangle(cornerRadius: 16)
                            .strokeBorder(isSelected ? Color.onboardingAccent : Color.clear, lineWidth: 2)
                    )
            )
        }
        .buttonStyle(.plain)
    }
}

#Preview {
    CookingStyleView(state: OnboardingState())
        .background(Color.onboardingBackground)
}
