import SwiftUI

struct PantryScanView: View {
    @Bindable var state: OnboardingState

    @State private var isTyping = false
    @FocusState private var textFieldFocused: Bool

    var body: some View {
        VStack(spacing: 0) {
            OnboardingBackButton {
                state.previousStep()
            }

            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    OnboardingHeader(
                        title: "What do you already have at home?",
                        subtitle: "Tell us what's in your kitchen so we don't order things you already have."
                    )

                    // AI-guided text field
                    VStack(alignment: .leading, spacing: 8) {
                        HStack(spacing: 6) {
                            Image(systemName: "sparkles")
                                .font(.system(size: 12))
                                .foregroundStyle(Color.onboardingAccent)
                            Text("Describe in your own words")
                                .font(.caption.weight(.medium))
                                .foregroundStyle(Color.onboardingAccent)
                        }

                        TextEditor(text: $state.pantryDescription)
                            .focused($textFieldFocused)
                            .font(.body)
                            .frame(minHeight: 120)
                            .padding(12)
                            .scrollContentBackground(.hidden)
                            .background(
                                RoundedRectangle(cornerRadius: 14)
                                    .fill(Color.onboardingCard)
                                    .shadow(color: .black.opacity(0.05), radius: 6, y: 2)
                            )
                            .overlay(alignment: .topLeading) {
                                if state.pantryDescription.isEmpty {
                                    Text("I have rice, olive oil, some chicken in the freezer, eggs, basic spices...")
                                        .font(.body)
                                        .foregroundStyle(.tertiary)
                                        .padding(.horizontal, 17)
                                        .padding(.vertical, 20)
                                        .allowsHitTesting(false)
                                }
                            }
                            .onChange(of: state.pantryDescription) { _, newValue in
                                parsePantryItems(from: newValue)
                            }
                    }
                    .padding(.horizontal, 24)

                    // Snap a photo button
                    Button {
                        // Mock: camera action
                    } label: {
                        HStack(spacing: 10) {
                            Image(systemName: "camera.fill")
                                .font(.system(size: 16))
                            Text("Snap a photo of your fridge")
                                .font(.subheadline.weight(.medium))
                        }
                        .foregroundStyle(Color.onboardingAccent)
                        .frame(maxWidth: .infinity)
                        .frame(height: 48)
                        .background(
                            RoundedRectangle(cornerRadius: 12)
                                .fill(Color.onboardingAccentLight)
                        )
                    }
                    .padding(.horizontal, 24)

                    // Parsed items
                    if !state.parsedPantryItems.isEmpty {
                        VStack(alignment: .leading, spacing: 10) {
                            HStack(spacing: 6) {
                                Image(systemName: "checkmark.circle.fill")
                                    .font(.system(size: 14))
                                    .foregroundStyle(Color.onboardingAccent)
                                Text("Found \(state.parsedPantryItems.count) items")
                                    .font(.subheadline.weight(.medium))
                                    .foregroundStyle(Color.onboardingText)
                            }

                            FlowLayout(spacing: 8) {
                                ForEach(state.parsedPantryItems) { item in
                                    PantryItemChip(item: item) {
                                        withAnimation(.spring(response: 0.3)) {
                                            state.parsedPantryItems.removeAll { $0.name == item.name }
                                        }
                                    }
                                }
                            }
                        }
                        .padding(.horizontal, 24)
                        .transition(.opacity.combined(with: .move(edge: .top)))
                    }

                    Spacer(minLength: 100)
                }
                .padding(.top, 16)
            }

            // Buttons
            VStack(spacing: 8) {
                Divider()

                OnboardingPrimaryButton(
                    title: "Continue",
                    isEnabled: !state.parsedPantryItems.isEmpty
                ) {
                    state.nextStep()
                }
                .padding(.top, 12)

                OnboardingSecondaryButton(title: "I'm starting fresh") {
                    state.pantryDescription = ""
                    state.parsedPantryItems = []
                    state.nextStep()
                }
                .padding(.bottom, 16)
            }
            .background(Color.onboardingBackground)
        }
    }

    private func parsePantryItems(from text: String) {
        // Mock parsing: split by commas and common separators
        let separators = CharacterSet(charactersIn: ",\n")
        let components = text.components(separatedBy: separators)
            .map { $0.trimmingCharacters(in: .whitespaces) }
            .filter { !$0.isEmpty && $0.count >= 2 }

        withAnimation(.spring(response: 0.3)) {
            state.parsedPantryItems = components.map { component in
                PantryItem(
                    name: component.lowercased(),
                    quantity: "some",
                    category: guessCategory(component)
                )
            }
        }
    }

    private func guessCategory(_ item: String) -> String {
        let lower = item.lowercased()
        if ["chicken", "beef", "pork", "salmon", "fish", "turkey", "shrimp"].contains(where: { lower.contains($0) }) {
            return "Protein"
        } else if ["rice", "pasta", "bread", "oats", "flour", "cereal"].contains(where: { lower.contains($0) }) {
            return "Grains"
        } else if ["oil", "butter", "salt", "pepper", "spice", "garlic", "onion", "sauce", "vinegar"].contains(where: { lower.contains($0) }) {
            return "Pantry Staple"
        } else if ["eggs", "milk", "cheese", "yogurt", "cream"].contains(where: { lower.contains($0) }) {
            return "Dairy"
        } else {
            return "Other"
        }
    }
}

struct PantryItemChip: View {
    let item: PantryItem
    let onRemove: () -> Void

    var body: some View {
        HStack(spacing: 8) {
            Text(item.name)
                .font(.system(.subheadline, design: .rounded))
                .fontWeight(.bold)
                .foregroundStyle(Color.onboardingText)

            Button(action: {
                Haptics.impact(.light)
                onRemove()
            }) {
                Image(systemName: "xmark.circle.fill")
                    .font(.system(size: 14))
                    .foregroundStyle(.secondary.opacity(0.6))
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .background(
            Capsule()
                .fill(Color.onboardingTagBackground)
                .shadow(color: .black.opacity(0.03), radius: 3, y: 1)
        )
        .transition(.scale.combined(with: .opacity))
    }
}

// Simple flow layout for wrapping chips
struct FlowLayout: Layout {
    var spacing: CGFloat = 8

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let result = layout(subviews: subviews, proposal: proposal)
        return result.size
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let result = layout(subviews: subviews, proposal: proposal)
        for (index, position) in result.positions.enumerated() {
            subviews[index].place(at: CGPoint(x: bounds.minX + position.x, y: bounds.minY + position.y), proposal: .unspecified)
        }
    }

    private func layout(subviews: Subviews, proposal: ProposedViewSize) -> (size: CGSize, positions: [CGPoint]) {
        let maxWidth = proposal.width ?? .infinity
        var positions: [CGPoint] = []
        var currentX: CGFloat = 0
        var currentY: CGFloat = 0
        var lineHeight: CGFloat = 0
        var totalHeight: CGFloat = 0

        for subview in subviews {
            let size = subview.sizeThatFits(.unspecified)

            if currentX + size.width > maxWidth && currentX > 0 {
                currentX = 0
                currentY += lineHeight + spacing
                lineHeight = 0
            }

            positions.append(CGPoint(x: currentX, y: currentY))
            lineHeight = max(lineHeight, size.height)
            currentX += size.width + spacing
            totalHeight = currentY + lineHeight
        }

        return (CGSize(width: maxWidth, height: totalHeight), positions)
    }
}

#Preview {
    PantryScanView(state: {
        let s = OnboardingState()
        s.pantryDescription = "rice, olive oil, chicken, eggs"
        s.parsedPantryItems = [
            PantryItem(name: "rice", quantity: "some", category: "Grains"),
            PantryItem(name: "olive oil", quantity: "some", category: "Pantry Staple"),
            PantryItem(name: "chicken", quantity: "some", category: "Protein"),
            PantryItem(name: "eggs", quantity: "some", category: "Dairy"),
        ]
        return s
    }())
    .background(Color.onboardingBackground)
}
