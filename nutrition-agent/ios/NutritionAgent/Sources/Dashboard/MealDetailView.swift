import SwiftUI

struct MealDetailView: View {
    @Environment(APIClient.self) private var apiClient
    let meal: PlannedMeal

    @State private var showLogMeal = false

    // Mock macro data based on calorie count
    private var protein: Double { Double(meal.calories) * 0.30 / 4.0 }
    private var carbs: Double { Double(meal.calories) * 0.45 / 4.0 }
    private var fat: Double { Double(meal.calories) * 0.25 / 9.0 }

    // Mock ingredients based on meal name
    private var ingredients: [String] {
        let name = meal.name.lowercased()
        if name.contains("chicken") {
            return ["Chicken breast", "Olive oil", "Garlic", "Mixed vegetables", "Salt & pepper", "Herbs"]
        } else if name.contains("salmon") {
            return ["Salmon fillet", "Lemon", "Broccoli", "Olive oil", "Garlic", "Dill"]
        } else if name.contains("yogurt") || name.contains("granola") {
            return ["Greek yogurt", "Granola", "Mixed berries", "Honey"]
        } else if name.contains("oats") {
            return ["Rolled oats", "Milk", "Chia seeds", "Banana", "Honey"]
        } else if name.contains("chili") {
            return ["Ground beef", "Kidney beans", "Diced tomatoes", "Onion", "Chili powder", "Cumin"]
        } else if name.contains("pasta") || name.contains("bolognese") {
            return ["Pasta", "Ground beef", "Tomato sauce", "Onion", "Garlic", "Parmesan"]
        } else if name.contains("salad") {
            return ["Mixed greens", "Cherry tomatoes", "Cucumber", "Feta cheese", "Olive oil", "Balsamic vinegar"]
        } else if name.contains("tacos") || name.contains("fajitas") {
            return ["Tortillas", "Protein", "Bell peppers", "Onion", "Lime", "Cilantro", "Salsa"]
        } else if name.contains("stir") || name.contains("rice") {
            return ["Rice", "Mixed vegetables", "Soy sauce", "Sesame oil", "Ginger", "Garlic"]
        } else if name.contains("toast") || name.contains("avocado") {
            return ["Bread", "Avocado", "Lemon juice", "Red pepper flakes", "Salt"]
        } else if name.contains("pancake") {
            return ["Flour", "Eggs", "Milk", "Butter", "Maple syrup", "Mixed fruit"]
        } else {
            return ["See recipe for full ingredients list"]
        }
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 20) {
                // Hero header
                heroHeader

                // Macros card
                macrosCard

                // Prep info
                if meal.prepMinutes > 0 {
                    prepCard
                }

                // Ingredients
                ingredientsCard

                // Instructions placeholder
                instructionsCard

                // Log this meal button
                Button {
                    Haptics.impact(.medium)
                    showLogMeal = true
                } label: {
                    HStack(spacing: 8) {
                        Image(systemName: "camera.fill")
                            .font(.system(size: 16, weight: .bold))
                        Text("Log this meal")
                            .font(.system(.headline, design: .rounded))
                            .fontWeight(.bold)
                    }
                    .foregroundStyle(.white)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 16)
                    .background(
                        RoundedRectangle(cornerRadius: AppTheme.cornerRadiusMedium)
                            .fill(Color.onboardingAccent.gradient)
                    )
                }
                .padding(.horizontal)
                .padding(.bottom, 32)
            }
        }
        .navigationTitle(meal.slot)
        .navigationBarTitleDisplayMode(.inline)
        .background(Color(.systemGroupedBackground))
        .sheet(isPresented: $showLogMeal) {
            LogMealView()
                .environment(apiClient)
        }
    }

    // MARK: - Hero Header

    private var heroHeader: some View {
        VStack(spacing: 14) {
            // Meal icon
            ZStack {
                Circle()
                    .fill(sourceColor.opacity(0.12))
                    .frame(width: 80, height: 80)
                Image(systemName: "fork.knife.circle.fill")
                    .font(.system(size: 40))
                    .foregroundStyle(sourceColor)
            }

            Text(meal.name)
                .font(.system(.title2, design: .rounded))
                .fontWeight(.bold)
                .multilineTextAlignment(.center)
                .padding(.horizontal)

            SourceBadge(source: meal.source)

            Text("\(meal.calories) calories")
                .font(.title3)
                .fontWeight(.semibold)
                .foregroundStyle(.secondary)
        }
        .padding(.top, 12)
        .padding(.bottom, 4)
    }

    // MARK: - Macros Card

    private var macrosCard: some View {
        VStack(spacing: 14) {
            HStack {
                Image(systemName: "chart.bar.fill")
                    .font(.title3)
                    .foregroundStyle(.orange)
                    .frame(width: 32, height: 32)
                    .background(.orange.opacity(0.12))
                    .clipShape(Circle())

                Text("Macros")
                    .font(.system(.headline, design: .rounded))
                Spacer()
            }

            HStack(spacing: 0) {
                macroColumn(value: "\(meal.calories)", label: "kcal", color: .orange)
                Divider().frame(height: 40)
                macroColumn(value: String(format: "%.0f", protein), label: "protein (g)", color: .blue)
                Divider().frame(height: 40)
                macroColumn(value: String(format: "%.0f", carbs), label: "carbs (g)", color: .green)
                Divider().frame(height: 40)
                macroColumn(value: String(format: "%.0f", fat), label: "fat (g)", color: .yellow)
            }
        }
        .padding(18)
        .background(Color(.secondarySystemGroupedBackground))
        .clipShape(RoundedRectangle(cornerRadius: AppTheme.cornerRadiusLarge))
        .shadow(color: .black.opacity(AppTheme.shadowOpacity), radius: AppTheme.shadowRadius, y: 4)
        .padding(.horizontal)
    }

    private func macroColumn(value: String, label: String, color: Color) -> some View {
        VStack(spacing: 4) {
            Text(value)
                .font(.system(.title3, design: .rounded))
                .fontWeight(.bold)
                .foregroundStyle(color)
            Text(label)
                .font(.caption2)
                .fontWeight(.medium)
                .foregroundStyle(.secondary)
                .textCase(.uppercase)
        }
        .frame(maxWidth: .infinity)
    }

    // MARK: - Prep Card

    private var prepCard: some View {
        HStack(spacing: 12) {
            Image(systemName: "clock.fill")
                .font(.title3)
                .foregroundStyle(.blue)
                .frame(width: 32, height: 32)
                .background(.blue.opacity(0.12))
                .clipShape(Circle())

            VStack(alignment: .leading, spacing: 2) {
                Text("Prep Time")
                    .font(.system(.headline, design: .rounded))
                Text("\(meal.prepMinutes) minutes")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
            Spacer()
        }
        .padding(18)
        .background(Color(.secondarySystemGroupedBackground))
        .clipShape(RoundedRectangle(cornerRadius: AppTheme.cornerRadiusLarge))
        .shadow(color: .black.opacity(AppTheme.shadowOpacity), radius: AppTheme.shadowRadius, y: 4)
        .padding(.horizontal)
    }

    // MARK: - Ingredients Card

    private var ingredientsCard: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                Image(systemName: "list.bullet")
                    .font(.title3)
                    .foregroundStyle(.green)
                    .frame(width: 32, height: 32)
                    .background(.green.opacity(0.12))
                    .clipShape(Circle())

                Text("Ingredients")
                    .font(.system(.headline, design: .rounded))
                Spacer()
                Text("\(ingredients.count) items")
                    .font(.caption.weight(.bold))
                    .foregroundStyle(.tertiary)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background(Color(.systemGray6))
                    .clipShape(Capsule())
            }

            ForEach(ingredients, id: \.self) { ingredient in
                HStack(spacing: 10) {
                    Image(systemName: "circle.fill")
                        .font(.system(size: 5))
                        .foregroundStyle(.secondary)
                    Text(ingredient)
                        .font(.subheadline)
                        .foregroundStyle(.primary)
                }
            }
        }
        .padding(18)
        .background(Color(.secondarySystemGroupedBackground))
        .clipShape(RoundedRectangle(cornerRadius: AppTheme.cornerRadiusLarge))
        .shadow(color: .black.opacity(AppTheme.shadowOpacity), radius: AppTheme.shadowRadius, y: 4)
        .padding(.horizontal)
    }

    // MARK: - Instructions Card

    private var instructionsCard: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                Image(systemName: "text.book.closed.fill")
                    .font(.title3)
                    .foregroundStyle(.purple)
                    .frame(width: 32, height: 32)
                    .background(.purple.opacity(0.12))
                    .clipShape(Circle())

                Text("Instructions")
                    .font(.system(.headline, design: .rounded))
                Spacer()
            }

            Text("Full step-by-step instructions will appear here when your plan is generated by the agent. For now, use the ingredients list above as a guide.")
                .font(.subheadline)
                .foregroundStyle(.tertiary)
                .lineSpacing(4)
        }
        .padding(18)
        .background(Color(.secondarySystemGroupedBackground))
        .clipShape(RoundedRectangle(cornerRadius: AppTheme.cornerRadiusLarge))
        .shadow(color: .black.opacity(AppTheme.shadowOpacity), radius: AppTheme.shadowRadius, y: 4)
        .padding(.horizontal)
    }

    // MARK: - Helpers

    private var sourceColor: Color {
        switch meal.source {
        case .batchCook: .orange
        case .reuseLeftover: .green
        case .noPrep: .blue
        case .readyToHeat: .purple
        }
    }
}

#Preview {
    NavigationStack {
        MealDetailView(meal: PlannedMeal(
            id: "preview-1",
            slot: "Dinner",
            day: "Monday",
            name: "Herb Roast Chicken & Vegetables",
            source: .batchCook,
            calories: 680,
            prepMinutes: 75
        ))
    }
    .environment(APIClient())
}
