import SwiftUI

struct BudgetView: View {
    var state: OnboardingState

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
                    VStack(spacing: 4) {
                        Text("$\(Int(state.weeklyBudget))")
                            .font(.system(size: 64, weight: .bold, design: .rounded))
                            .foregroundStyle(Color.onboardingAccent)
                            .contentTransition(.numericText())
                            .animation(.snappy, value: Int(state.weeklyBudget))

                        Text("per week")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                    }
                    .padding(.top, 8)

                    // Slider
                    VStack(spacing: 8) {
                        Slider(
                            value: $state.weeklyBudget,
                            in: 75...400,
                            step: 5
                        )
                        .tint(Color.onboardingAccent)
                        .padding(.horizontal, 24)

                        HStack {
                            Text("$75")
                                .font(.caption)
                                .foregroundStyle(.tertiary)
                            Spacer()
                            Text("$400")
                                .font(.caption)
                                .foregroundStyle(.tertiary)
                        }
                        .padding(.horizontal, 24)
                    }

                    // Contextual info card
                    VStack(spacing: 16) {
                        // Per person breakdown
                        HStack(spacing: 12) {
                            Image(systemName: "person.fill")
                                .font(.system(size: 16))
                                .foregroundStyle(Color.onboardingAccent)
                                .frame(width: 28)

                            VStack(alignment: .leading, spacing: 2) {
                                Text("$\(String(format: "%.2f", perPersonPerDay))/person/day")
                                    .font(.subheadline.weight(.medium))
                                    .foregroundStyle(Color.onboardingText)
                                    .contentTransition(.numericText())
                                    .animation(.snappy, value: Int(state.weeklyBudget))

                                Text("for \(personCount) \(personCount == 1 ? "person" : "people")")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }

                            Spacer()
                        }

                        Divider()

                        // What this covers
                        HStack(spacing: 12) {
                            Image(systemName: budgetTier.icon)
                                .font(.system(size: 16))
                                .foregroundStyle(budgetTier.color)
                                .frame(width: 28)

                            VStack(alignment: .leading, spacing: 2) {
                                Text(budgetTier.title)
                                    .font(.subheadline.weight(.medium))
                                    .foregroundStyle(Color.onboardingText)

                                Text(budgetTier.description)
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                                    .fixedSize(horizontal: false, vertical: true)
                            }

                            Spacer()
                        }
                    }
                    .padding(18)
                    .background(
                        RoundedRectangle(cornerRadius: 16)
                            .fill(Color.onboardingCard)
                            .shadow(color: .black.opacity(0.05), radius: 8, y: 2)
                    )
                    .padding(.horizontal, 24)
                    .animation(.easeInOut(duration: 0.25), value: budgetTier)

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
