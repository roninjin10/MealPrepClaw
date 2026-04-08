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
        Button(action: {
            Haptics.selection()
            action()
        }) {
            VStack(alignment: .leading, spacing: 14) {
                HStack(spacing: 14) {
                    Image(systemName: emoji)
                        .font(.system(size: 28))
                        .foregroundStyle(isSelected ? Color.onboardingAccent : .secondary)
                        .frame(width: 44, height: 44)
                        .background(isSelected ? Color.onboardingAccentLight : Color(.systemGray6))
                        .clipShape(Circle())

                    VStack(alignment: .leading, spacing: 4) {
                        Text(title)
                            .font(.system(.headline, design: .rounded))
                            .fontWeight(.bold)
                            .foregroundStyle(Color.onboardingText)

                        Text(description)
                            .font(.system(.subheadline, design: .rounded))
                            .foregroundStyle(.secondary)
                            .fixedSize(horizontal: false, vertical: true)
                            .lineSpacing(2)
                    }

                    Spacer()

                    if isSelected {
                        Image(systemName: "checkmark.circle.fill")
                            .font(.system(size: 26))
                            .foregroundStyle(Color.onboardingAccent.gradient)
                            .transition(.scale.combined(with: .opacity))
                    }
                }

                // Example day
                if isSelected {
                    VStack(alignment: .leading, spacing: 10) {
                        Divider()

                        HStack(alignment: .top, spacing: 10) {
                            Image(systemName: "lightbulb.fill")
                                .font(.system(size: 14))
                                .foregroundStyle(.orange)
                                .padding(.top, 2)

                            VStack(alignment: .leading, spacing: 4) {
                                Text("A TYPICAL DAY")
                                    .font(.system(size: 10, weight: .bold, design: .rounded))
                                    .foregroundStyle(.orange)
                                    .tracking(0.5)
                                
                                Text(exampleDay)
                                    .font(.system(.caption, design: .rounded))
                                    .fontWeight(.medium)
                                    .foregroundStyle(.secondary)
                                    .fixedSize(horizontal: false, vertical: true)
                                    .lineSpacing(2)
                            }
                        }
                    }
                    .transition(.move(edge: .top).combined(with: .opacity))
                }
            }
            .padding(20)
            .background(
                RoundedRectangle(cornerRadius: AppTheme.cornerRadiusLarge)
                    .fill(Color.onboardingCard)
                    .shadow(color: .black.opacity(isSelected ? 0.08 : 0.04), radius: isSelected ? 12 : 8, y: isSelected ? 4 : 2)
                    .overlay(
                        RoundedRectangle(cornerRadius: AppTheme.cornerRadiusLarge)
                            .strokeBorder(isSelected ? Color.onboardingAccent : Color.clear, lineWidth: 2)
                    )
            )
            .scaleEffect(isSelected ? 1.02 : 1.0)
            .animation(.spring(response: 0.35, dampingFraction: 0.7), value: isSelected)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(title) cooking style")
        .accessibilityValue(isSelected ? "Selected" : "")
        .accessibilityHint(description)
    }
}

#Preview {
    CookingStyleView(state: OnboardingState())
        .background(Color.onboardingBackground)
}
