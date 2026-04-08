import SwiftUI

struct DietaryView: View {
    @Bindable var state: OnboardingState

    @FocusState private var customFieldFocused: Bool

    private let dietaryTags: [(label: String, icon: String)] = [
        ("Dairy-free", "drop.fill"),
        ("Gluten-free", "leaf.fill"),
        ("Vegetarian", "carrot.fill"),
        ("Vegan", "tree.fill"),
        ("Nut allergy", "exclamationmark.triangle.fill"),
        ("Shellfish allergy", "exclamationmark.triangle.fill"),
        ("Kosher", "checkmark.seal.fill"),
        ("Halal", "checkmark.seal.fill"),
        ("Low-sodium", "minus.circle.fill"),
        ("Low-sugar", "minus.circle.fill"),
    ]

    var body: some View {
        VStack(spacing: 0) {
            OnboardingBackButton {
                state.previousStep()
            }

            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    OnboardingHeader(
                        title: "Any foods to avoid?",
                        subtitle: "We'll make sure your meal plan respects all dietary needs and preferences."
                    )

                    // Tag chips
                    VStack(alignment: .leading, spacing: 12) {
                        FlowLayout(spacing: 10) {
                            ForEach(dietaryTags, id: \.label) { tag in
                                DietaryTagChip(
                                    label: tag.label,
                                    icon: tag.icon,
                                    isSelected: state.selectedDietaryTags.contains(tag.label)
                                ) {
                                    withAnimation(.spring(response: 0.3, dampingFraction: 0.7)) {
                                        if state.selectedDietaryTags.contains(tag.label) {
                                            state.selectedDietaryTags.remove(tag.label)
                                        } else {
                                            state.selectedDietaryTags.insert(tag.label)
                                        }
                                    }
                                }
                            }
                        }
                    }
                    .padding(.horizontal, 24)

                    // Custom notes
                    VStack(alignment: .leading, spacing: 8) {
                        Text("Anything else?")
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(Color.onboardingText)

                        TextField("e.g. no cilantro, avoid nightshades, prefer organic...", text: $state.customDietaryNotes, axis: .vertical)
                            .focused($customFieldFocused)
                            .font(.body)
                            .lineLimit(3...5)
                            .padding(14)
                            .background(
                                RoundedRectangle(cornerRadius: 12)
                                    .fill(Color.onboardingCard)
                                    .shadow(color: .black.opacity(0.04), radius: 4, y: 1)
                            )
                    }
                    .padding(.horizontal, 24)

                    // Selected summary
                    if !state.selectedDietaryTags.isEmpty {
                        HStack(spacing: 6) {
                            Image(systemName: "checkmark.circle.fill")
                                .font(.system(size: 14))
                                .foregroundStyle(Color.onboardingAccent)

                            Text("\(state.selectedDietaryTags.count) restriction\(state.selectedDietaryTags.count == 1 ? "" : "s") selected")
                                .font(.caption.weight(.medium))
                                .foregroundStyle(Color.onboardingAccent)
                        }
                        .padding(.horizontal, 24)
                        .transition(.opacity)
                    }

                    Spacer(minLength: 100)
                }
                .padding(.top, 16)
            }

            // Buttons
            VStack(spacing: 8) {
                Divider()

                OnboardingPrimaryButton(title: "Continue") {
                    customFieldFocused = false
                    state.nextStep()
                }
                .padding(.top, 12)

                if state.selectedDietaryTags.isEmpty && state.customDietaryNotes.isEmpty {
                    OnboardingSecondaryButton(title: "No restrictions") {
                        state.nextStep()
                    }
                    .padding(.bottom, 16)
                } else {
                    Spacer().frame(height: 16)
                }
            }
            .background(Color.onboardingBackground)
        }
        .onTapGesture {
            customFieldFocused = false
        }
    }
}

struct DietaryTagChip: View {
    let label: String
    let icon: String
    let isSelected: Bool
    let action: () -> Void

    var body: some View {
        Button(action: {
            Haptics.selection()
            action()
        }) {
            HStack(spacing: 8) {
                Image(systemName: icon)
                    .font(.system(size: 14, weight: .bold))
                    .foregroundStyle(isSelected ? Color.onboardingAccent : .secondary)

                Text(label)
                    .font(.system(.subheadline, design: .rounded))
                    .fontWeight(.bold)
                    .foregroundStyle(isSelected ? Color.onboardingText : .secondary)

                if isSelected {
                    Image(systemName: "checkmark")
                        .font(.system(size: 10, weight: .black))
                        .foregroundStyle(Color.onboardingAccent)
                        .transition(.scale.combined(with: .opacity))
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
            .background(
                Capsule()
                    .fill(isSelected ? Color.onboardingTagSelected : Color.onboardingTagBackground)
                    .overlay(
                        Capsule()
                            .strokeBorder(isSelected ? Color.onboardingAccent.opacity(0.3) : Color.clear, lineWidth: 1.5)
                    )
            )
            .scaleEffect(isSelected ? 1.05 : 1.0)
            .animation(.spring(response: 0.3, dampingFraction: 0.7), value: isSelected)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }
}

#Preview {
    DietaryView(state: {
        let s = OnboardingState()
        s.selectedDietaryTags = ["Gluten-free", "Low-sugar"]
        return s
    }())
    .background(Color.onboardingBackground)
}
