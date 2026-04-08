import SwiftUI

struct MealCard: View {
    let meal: PlannedMeal

    private var mealIcon: String {
        switch meal.slot.lowercased() {
        case "breakfast": "sun.horizon.fill"
        case "lunch": "sun.max.fill"
        case "dinner": "moon.stars.fill"
        case "snack": "leaf.fill"
        default: "fork.knife"
        }
    }

    private var mealIconColor: Color {
        switch meal.slot.lowercased() {
        case "breakfast": .orange
        case "lunch": .yellow
        case "dinner": .indigo
        case "snack": .green
        default: .gray
        }
    }

    var body: some View {
        HStack(spacing: 12) {
            // Meal type icon
            Image(systemName: mealIcon)
                .font(.title3)
                .foregroundStyle(mealIconColor)
                .frame(width: 40, height: 40)
                .background(mealIconColor.opacity(0.12))
                .clipShape(RoundedRectangle(cornerRadius: AppTheme.cornerRadiusSmall))

            // Meal info
            VStack(alignment: .leading, spacing: 4) {
                Text(meal.name)
                    .font(.headline)
                    .fontWeight(.semibold)
                    .lineLimit(1)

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
                    .foregroundStyle(.primary)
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
        .accessibilityElement(children: .combine)
        .accessibilityHint("Shows meal details and recipe")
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
