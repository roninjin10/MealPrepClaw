import SwiftUI

struct MealCard: View {
    let meal: PlannedMeal
    var onEaten: () -> Void = {}
    var onSkip: () -> Void = {}

    @State private var offset: CGFloat = 0
    @State private var isEaten = false
    @State private var isSkipped = false

    private var mealIcon: String {
        let name = meal.name.lowercased()
        if name.contains("chicken") { return "🍗" }
        if name.contains("salad") || name.contains("bowl") { return "🥗" }
        if name.contains("egg") || name.contains("breakfast") { return "🍳" }
        if name.contains("smoothie") || name.contains("shake") { return "🥤" }
        if name.contains("pasta") { return "🍝" }
        if name.contains("fish") || name.contains("salmon") { return "🐟" }
        if name.contains("beef") || name.contains("steak") { return "🥩" }
        if name.contains("fruit") || name.contains("apple") { return "🍎" }
        
        switch meal.slot.lowercased() {
        case "breakfast": return "☀️"
        case "lunch": return "🌤️"
        case "dinner": return "🌙"
        case "snack": return "🍏"
        default: return "🍴"
        }
    }

    private var mealIconColor: Color {
        switch meal.slot.lowercased() {
        case "breakfast": return .orange
        case "lunch": return .yellow
        case "dinner": return .indigo
        case "snack": return .green
        default: return .gray
        }
    }

    var body: some View {
        ZStack {
            // Background actions
            HStack {
                // Skip action (left side when swiping right)
                ZStack {
                    RoundedRectangle(cornerRadius: AppTheme.cornerRadiusMedium)
                        .fill(.red)
                    Label("Skip", systemImage: "xmark")
                        .font(.headline)
                        .foregroundStyle(.white)
                        .padding(.leading, 20)
                }
                .opacity(offset > 0 ? 1 : 0)

                Spacer()

                // Eaten action (right side when swiping left)
                ZStack {
                    RoundedRectangle(cornerRadius: AppTheme.cornerRadiusMedium)
                        .fill(.green)
                    Label("Eaten", systemImage: "checkmark")
                        .font(.headline)
                        .foregroundStyle(.white)
                        .padding(.trailing, 20)
                }
                .opacity(offset < 0 ? 1 : 0)
            }

            // Foreground card
            HStack(spacing: 12) {
                // Meal type icon
                Text(mealIcon)
                    .font(.system(size: 24))
                    .frame(width: 44, height: 44)
                    .background(mealIconColor.opacity(0.12))
                    .clipShape(RoundedRectangle(cornerRadius: AppTheme.cornerRadiusSmall))

                // Meal info
                VStack(alignment: .leading, spacing: 4) {
                    Text(meal.name)
                        .font(.headline)
                        .fontWeight(.semibold)
                        .lineLimit(1)
                        .strikethrough(isEaten)
                        .opacity(isEaten || isSkipped ? 0.6 : 1.0)

                    HStack(spacing: 8) {
                        SourceBadge(source: meal.source)

                        if meal.prepMinutes > 0 {
                            HStack(spacing: 2) {
                                Image(systemName: "clock")
                                    .font(.system(size: 10, weight: .semibold))
                                Text("\(meal.prepMinutes)m")
                                    .font(.caption2.weight(.bold))
                            }
                            .foregroundStyle(.secondary)
                        }
                    }
                }

                Spacer()

                // Calories
                VStack(alignment: .trailing, spacing: 0) {
                    Text("\(meal.calories)")
                        .font(.subheadline)
                        .fontWeight(.bold)
                        .foregroundStyle(isEaten ? .green : (isSkipped ? .secondary : .primary))
                    Text("cal")
                        .font(.system(size: 10))
                        .fontWeight(.bold)
                        .foregroundStyle(.tertiary)
                        .textCase(.uppercase)
                }
            }
            .padding(14)
            .background(Color(.secondarySystemGroupedBackground))
            .clipShape(RoundedRectangle(cornerRadius: AppTheme.cornerRadiusMedium))
            .shadow(color: .black.opacity(AppTheme.shadowOpacity), radius: AppTheme.shadowRadius, y: 2)
            .offset(x: offset)
            .gesture(
                DragGesture()
                    .onChanged { gesture in
                        offset = gesture.translation.width
                    }
                    .onEnded { _ in
                        if offset > 80 {
                            // Swiped right -> Skip
                            handleSkip()
                        } else if offset < -80 {
                            // Swiped left -> Eaten
                            handleEaten()
                        } else {
                            withAnimation(.spring()) {
                                offset = 0
                            }
                        }
                    }
            )
        }
        .accessibilityElement(children: .combine)
        .accessibilityHint("Swipe right to skip, left to mark as eaten")
    }

    private func handleEaten() {
        Haptics.success()
        withAnimation(.spring()) {
            offset = -500
            isEaten = true
        }
        onEaten()
    }

    private func handleSkip() {
        Haptics.selection()
        withAnimation(.spring()) {
            offset = 500
            isSkipped = true
        }
        onSkip()
    }
}

#Preview {
    VStack(spacing: 8) {
        MealCard(meal: PlannedMeal(
            id: "1", slot: "Breakfast", day: "Monday",
            name: "Greek Yogurt & Granola", source: .noPrep,
            calories: 380, prepMinutes: 0
        ))
        MealCard(meal: PlannedMeal(
            id: "2", slot: "Dinner", day: "Monday",
            name: "Herb Roast Chicken & Vegetables", source: .batchCook,
            calories: 680, prepMinutes: 75
        ))
        MealCard(meal: PlannedMeal(
            id: "3", slot: "Lunch", day: "Monday",
            name: "Chicken Grain Bowl", source: .reuseLeftover,
            calories: 520, prepMinutes: 5
        ))
    }
    .padding()
    .background(Color(.systemGroupedBackground))
}
