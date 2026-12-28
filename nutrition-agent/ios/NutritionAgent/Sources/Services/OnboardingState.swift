import SwiftUI

struct HouseholdMember: Identifiable {
    let id = UUID()
    var name: String
}

@Observable
final class OnboardingState {
    var currentStep: Int = 0
    var isComplete: Bool = false

    let totalSteps = 10

    // Step 1: Household
    var householdMembers: [HouseholdMember] = [HouseholdMember(name: "Me")]

    // Step 2: Health Connect
    var healthKitConnected: Bool = false

    // Step 3: Grocery Delivery (Instacart)
    var instacartConnected: Bool = false
    var deliveryZipCode: String = ""
    var preferredDeliveryDay: String = "Saturday"
    var preferredDeliveryWindow: String = "Morning"

    // Step 4: Pantry
    var pantryDescription: String = ""
    var parsedPantryItems: [PantryItem] = []

    // Step 5: Cooking Style
    var cookingStyle: CookingStyle = .minimalEffort

    // Step 6: Goals
    var goalsText: String = ""

    // Step 7: Budget
    var weeklyBudget: Double = 150

    // Step 8: Dietary
    var selectedDietaryTags: Set<String> = []
    var customDietaryNotes: String = ""

    // Step 9: Plan Preview
    var selectedPlanId: String? = nil
    var generatedPlans: [MealPlan] = []

    var progress: Double {
        Double(currentStep) / Double(totalSteps - 1)
    }

    func nextStep() {
        guard currentStep < totalSteps - 1 else { return }
        withAnimation(.easeInOut(duration: 0.3)) {
            currentStep += 1
        }
    }

    func previousStep() {
        guard currentStep > 0 else { return }
        withAnimation(.easeInOut(duration: 0.3)) {
            currentStep -= 1
        }
    }

    var canCompleteOnboarding: Bool {
        !isComplete && generatedPlans.contains { $0.id == selectedPlanId }
    }

    func completeOnboarding(_ completion: () -> Void) {
        guard canCompleteOnboarding else { return }
        isComplete = true
        completion()
    }

    func buildProfile() -> UserProfile {
        UserProfile(
            personId: UUID().uuidString,
            name: householdMembers.first?.name ?? "User",
            healthKitConnected: healthKitConnected,
            instacartConnected: instacartConnected,
            deliveryZipCode: deliveryZipCode,
            preferredDeliveryDay: preferredDeliveryDay,
            preferredDeliveryWindow: preferredDeliveryWindow,
            cookingStyle: cookingStyle,
            goals: goalsText,
            weeklyBudget: Int(weeklyBudget),
            dietaryConstraints: Array(selectedDietaryTags) + (customDietaryNotes.isEmpty ? [] : [customDietaryNotes]),
            pantryItems: parsedPantryItems
        )
    }

    static let mockPlans: [MealPlan] = [
        MealPlan(
            id: "balanced",
            label: "The Balanced Week",
            strategy: "A mix of batch cooking and easy no-prep meals. Cook twice, eat all week.",
            meals: [
                PlannedMeal(id: "1", slot: "Lunch", day: "Monday", name: "Mediterranean Chicken Bowl", source: .batchCook, calories: 520, prepMinutes: 45),
                PlannedMeal(id: "2", slot: "Dinner", day: "Monday", name: "Salmon with Roasted Vegetables", source: .batchCook, calories: 580, prepMinutes: 35),
                PlannedMeal(id: "3", slot: "Lunch", day: "Tuesday", name: "Leftover Chicken Bowl", source: .reuseLeftover, calories: 520, prepMinutes: 0),
                PlannedMeal(id: "4", slot: "Dinner", day: "Wednesday", name: "Turkey & Avocado Wrap", source: .noPrep, calories: 450, prepMinutes: 5),
            ],
            batchCookCount: 2,
            noPrepCount: 8,
            estimatedCost: 142.50,
            estimatedPrepHours: 2.5,
            calorieAdherenceP1: 0.95,
            calorieAdherenceP2: 0.92
        ),
        MealPlan(
            id: "minimal",
            label: "Minimal Effort",
            strategy: "One big Sunday prep, then coast through the week with grab-and-go options.",
            meals: [
                PlannedMeal(id: "5", slot: "Lunch", day: "Monday", name: "Pre-made Greek Salad Kit", source: .noPrep, calories: 380, prepMinutes: 2),
                PlannedMeal(id: "6", slot: "Dinner", day: "Monday", name: "Rotisserie Chicken + Rice", source: .noPrep, calories: 620, prepMinutes: 5),
                PlannedMeal(id: "7", slot: "Lunch", day: "Tuesday", name: "Overnight Oats (prepped Sunday)", source: .batchCook, calories: 420, prepMinutes: 0),
                PlannedMeal(id: "8", slot: "Dinner", day: "Tuesday", name: "Stir-fry with Frozen Veggies", source: .readyToHeat, calories: 510, prepMinutes: 10),
            ],
            batchCookCount: 1,
            noPrepCount: 12,
            estimatedCost: 165.00,
            estimatedPrepHours: 1.5,
            calorieAdherenceP1: 0.90,
            calorieAdherenceP2: 0.88
        ),
        MealPlan(
            id: "adventurous",
            label: "The Foodie Week",
            strategy: "More variety, more flavors. Three cooking sessions with globally-inspired meals.",
            meals: [
                PlannedMeal(id: "9", slot: "Lunch", day: "Monday", name: "Thai Basil Chicken", source: .batchCook, calories: 490, prepMinutes: 40),
                PlannedMeal(id: "10", slot: "Dinner", day: "Monday", name: "Shakshuka with Crusty Bread", source: .batchCook, calories: 550, prepMinutes: 30),
                PlannedMeal(id: "11", slot: "Lunch", day: "Wednesday", name: "Japanese Curry (batch)", source: .batchCook, calories: 580, prepMinutes: 50),
                PlannedMeal(id: "12", slot: "Dinner", day: "Thursday", name: "Leftover Curry + Fresh Salad", source: .reuseLeftover, calories: 540, prepMinutes: 5),
            ],
            batchCookCount: 3,
            noPrepCount: 5,
            estimatedCost: 135.00,
            estimatedPrepHours: 3.5,
            calorieAdherenceP1: 0.97,
            calorieAdherenceP2: 0.94
        )
    ]
}
