import SwiftUI

struct BudgetView: View {
    @Bindable var state: OnboardingState

    private var personCount: Int {
        max(state.householdMembers.count, 1)
    }

    private var perPersonPerDay: Double {
        state.weeklyBudget / Double(personCount) / 7.0
    }

    private var budgetTier: BudgetTier {
        switch state.weeklyBudget {
        case ..<100: return .tight
        case ..<175: return .moderate
        case ..<275: return .comfortable
        default: return .premium
        }
    }

    var body: some View {
        VStack(spacing: 0) {
            OnboardingBackButton {
                state.previousStep()
            }

            ScrollView {
                VStack(spacing: 28) {
                    OnboardingHeader(
                        title: "What's your weekly grocery budget?",
                        subtitle: "We'll optimize your meal plan to get the best nutrition within your budget."
                    )

                    // Big number display
                    VStack(spacing: 8) {
                        ZStack {
                            Circle()
                                .fill(budgetTier.color.opacity(0.1))
                                .frame(width: 120, height: 120)
                                .scaleEffect(1.0 + CGFloat((state.weeklyBudget - 75) / 325) * 0.5)
                            
                            Text(budgetTier.illustration)
                                .font(.system(size: 60))
                                .transition(.scale.combined(with: .opacity))
                                .id(budgetTier.illustration)
                        }
                        .padding(.bottom, 10)

                        Text("$\(Int(state.weeklyBudget))")
                            .font(.system(size: 72, weight: .bold, design: .rounded))
                            .foregroundStyle(budgetTier.color.gradient)
                            .contentTransition(.numericText())
                            .animation(.spring(response: 0.35, dampingFraction: 0.7), value: Int(state.weeklyBudget))

                        Text("per week")
                            .font(.system(.subheadline, design: .rounded))
                            .fontWeight(.bold)
                            .foregroundStyle(.secondary)
                            .textCase(.uppercase)
                            .tracking(1.0)
                    }
                    .padding(.top, 8)

                    // Slider
                    VStack(spacing: 12) {
                        Slider(
                            value: $state.weeklyBudget,
                            in: 75...400,
                            step: 1
                        )
                        .tint(budgetTier.color)
                        .padding(.horizontal, 24)
                        .onChange(of: state.weeklyBudget) { old, new in
                            let snapped = round(new / 25.0) * 25.0
                            let oldSnapped = round(old / 25.0) * 25.0
                            
                            if snapped != oldSnapped {
                                Haptics.impact(.light)
                            }
                        }
                        .accessibilityLabel("Weekly budget slider")
                        .accessibilityValue("$\(Int(state.weeklyBudget)) per week")

                        HStack {
                            Text("$75")
                                .font(.system(.caption, design: .rounded).weight(.bold))
                                .foregroundStyle(.tertiary)
                            Spacer()
                            Text("$400")
                                .font(.system(.caption, design: .rounded).weight(.bold))
                                .foregroundStyle(.tertiary)
                        }
                        .padding(.horizontal, 24)
                    }

                    // Contextual info card
                    VStack(spacing: 16) {
                        // Per person breakdown
                        HStack(spacing: 14) {
                            Image(systemName: "person.fill")
                                .font(.system(size: 18))
                                .foregroundStyle(Color.onboardingAccent)
                                .frame(width: 32, height: 32)
                                .background(Color.onboardingAccentLight)
                                .clipShape(Circle())

                            VStack(alignment: .leading, spacing: 2) {
                                Text("$\(String(format: "%.2f", perPersonPerDay))/person/day")
                                    .font(.system(.subheadline, design: .rounded).weight(.bold))
                                    .foregroundStyle(Color.onboardingText)
                                    .contentTransition(.numericText())

                                Text("for \(personCount) \(personCount == 1 ? "person" : "people")")
                                    .font(.system(.caption, design: .rounded))
                                    .foregroundStyle(.secondary)
                            }

                            Spacer()
                        }

                        Divider()

                        // What this covers
                        HStack(spacing: 14) {
                            Image(systemName: budgetTier.icon)
                                .font(.system(size: 18))
                                .foregroundStyle(budgetTier.color)
                                .frame(width: 32, height: 32)
                                .background(budgetTier.color.opacity(0.12))
                                .clipShape(Circle())

                            VStack(alignment: .leading, spacing: 2) {
                                Text(budgetTier.title)
                                    .font(.system(.subheadline, design: .rounded).weight(.bold))
                                    .foregroundStyle(Color.onboardingText)

                                Text(budgetTier.description)
                                    .font(.system(.caption, design: .rounded))
                                    .foregroundStyle(.secondary)
                                    .fixedSize(horizontal: false, vertical: true)
                                    .lineSpacing(2)
                            }

                            Spacer()
                        }
                    }
                    .padding(20)
                    .background(
                        RoundedRectangle(cornerRadius: AppTheme.cornerRadiusLarge)
                            .fill(Color.onboardingCard)
                            .shadow(color: .black.opacity(0.06), radius: 10, y: 5)
                    )
                    .padding(.horizontal, 24)
                    .animation(.spring(response: 0.4, dampingFraction: 0.8), value: budgetTier)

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

enum BudgetTier: Equatable {
    case tight
    case moderate
    case comfortable
    case premium

    var illustration: String {
        switch self {
        case .tight: return "🍜"
        case .moderate: return "🥗"
        case .comfortable: return "🥩"
        case .premium: return "🦞"
        }
    }

    var icon: String {
        switch self {
        case .tight: return "leaf.fill"
        case .moderate: return "cart.fill"
        case .comfortable: return "star.fill"
        case .premium: return "crown.fill"
        }
    }

    var color: Color {
        switch self {
        case .tight: return .orange
        case .moderate: return Color.onboardingAccent
        case .comfortable: return .blue
        case .premium: return .purple
        }
    }

    var title: String {
        switch self {
        case .tight: return "Budget-friendly"
        case .moderate: return "Well-balanced"
        case .comfortable: return "Comfortable"
        case .premium: return "Premium"
        }
    }

    var description: String {
        switch self {
        case .tight:
            return "Focuses on batch cooking, seasonal produce, and pantry staples. Great nutrition, smart shopping."
        case .moderate:
            return "Mix of batch cooking and convenience items. Good variety with room for treats."
        case .comfortable:
            return "More premium proteins, organic options, and prepared foods. Less cooking required."
        case .premium:
            return "Top-quality ingredients, prepared meals, specialty items. Maximum convenience and variety."
        }
    }
}

#Preview {
    BudgetView(state: OnboardingState())
        .background(Color.onboardingBackground)
}
