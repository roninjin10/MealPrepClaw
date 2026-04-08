import SwiftUI

struct GoalsView: View {
    @Bindable var state: OnboardingState

    @FocusState private var isFocused: Bool

    private var characterCount: Int {
        state.goalsText.count
    }

    private var hasEnoughText: Bool {
        characterCount >= 10
    }

    var body: some View {
        VStack(spacing: 0) {
            OnboardingBackButton {
                state.previousStep()
            }

            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    OnboardingHeader(
                        title: "What are your goals?",
                        subtitle: "Tell us in your own words. Our AI will build a plan around what matters to you."
                    )

                    // Sparkle hint
                    HStack(spacing: 6) {
                        Image(systemName: "sparkles")
                            .font(.system(size: 12))
                            .foregroundStyle(Color.onboardingAccent)
                        Text("Be as specific or general as you like")
                            .font(.caption.weight(.medium))
                            .foregroundStyle(Color.onboardingAccent)
                    }
                    .padding(.horizontal, 24)

                    // Text editor
                    VStack(alignment: .trailing, spacing: 6) {
                        TextEditor(text: $state.goalsText)
                            .focused($isFocused)
                            .font(.body)
                            .frame(minHeight: 150)
                            .padding(12)
                            .scrollContentBackground(.hidden)
                            .background(
                                RoundedRectangle(cornerRadius: 14)
                                    .fill(Color.onboardingCard)
                                    .shadow(color: .black.opacity(0.05), radius: 6, y: 2)
                            )
                            .overlay(alignment: .topLeading) {
                                if state.goalsText.isEmpty {
                                    Text("Tell us what you're trying to achieve...")
                                        .font(.body)
                                        .foregroundStyle(.tertiary)
                                        .padding(.horizontal, 17)
                                        .padding(.vertical, 20)
                                        .allowsHitTesting(false)
                                }
                            }

                        // Character indicator
                        HStack(spacing: 4) {
                            if hasEnoughText {
                                Image(systemName: "checkmark.circle.fill")
                                    .font(.system(size: 12))
                                    .foregroundStyle(Color.onboardingAccent)
                                    .transition(.scale.combined(with: .opacity))
                            }

                            Text("\(characterCount) characters")
                                .font(.caption)
                                .foregroundStyle(hasEnoughText ? AnyShapeStyle(Color.onboardingAccent) : AnyShapeStyle(.tertiary))
                        }
                        .animation(.easeInOut(duration: 0.2), value: hasEnoughText)
                    }
                    .padding(.horizontal, 24)

                    // Suggestions
                    VStack(alignment: .leading, spacing: 10) {
                        Text("Ideas to get you started:")
                            .font(.caption.weight(.medium))
                            .foregroundStyle(.secondary)

                        FlowLayout(spacing: 8) {
                            ForEach(goalSuggestions, id: \.self) { suggestion in
                                GoalSuggestionChip(text: suggestion) {
                                    if state.goalsText.isEmpty {
                                        state.goalsText = suggestion
                                    } else {
                                        state.goalsText += ", " + suggestion.lowercased()
                                    }
                                }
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
                OnboardingPrimaryButton(
                    title: "Continue",
                    isEnabled: hasEnoughText
                ) {
                    isFocused = false
                    state.nextStep()
                }
                .padding(.vertical, 16)
            }
            .background(Color.onboardingBackground)
        }
        .onTapGesture {
            isFocused = false
        }
    }

    private var goalSuggestions: [String] {
        [
            "Lose 10 lbs",
            "More energy",
            "Eat healthier",
            "Build muscle",
            "Train for a marathon",
            "Spend less on food",
            "Eat more protein",
            "Reduce sugar",
            "Meal prep consistently",
        ]
    }
}

struct GoalSuggestionChip: View {
    let text: String
    let action: () -> Void

    var body: some View {
        Button(action: {
            Haptics.selection()
            action()
        }) {
            Text(text)
                .font(.system(.caption, design: .rounded))
                .fontWeight(.bold)
                .foregroundStyle(Color.onboardingWarmGray)
                .padding(.horizontal, 14)
                .padding(.vertical, 10)
                .background(
                    Capsule()
                        .fill(Color.onboardingTagBackground)
                )
        }
        .buttonStyle(OnboardingButtonStyle())
        .accessibilityLabel("Suggestion: \(text)")
    }
}

#Preview {
    GoalsView(state: OnboardingState())
        .background(Color.onboardingBackground)
}
