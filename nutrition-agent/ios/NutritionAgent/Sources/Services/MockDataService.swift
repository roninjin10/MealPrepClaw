import Foundation
import Observation

enum ApprovalType: Sendable {
    case mealPlanChoice(count: Int)
    case groceryOrder(total: Double)
}

struct PendingApproval: Sendable {
    var type: ApprovalType
    var timestamp: Date
}

@Observable
final class MockDataService: @unchecked Sendable {
    static let shared = MockDataService()

    var weekStatus: WeekStatus
    var weekMeals: [PlannedMeal]
    var userProfile: UserProfile
    var pendingApproval: PendingApproval?

    private init() {
        let meals: [PlannedMeal] = [
            // Monday
            PlannedMeal(id: "mon-b", slot: "Breakfast", day: "Monday", name: "Greek Yogurt & Granola", source: .noPrep, calories: 380, prepMinutes: 0),
            PlannedMeal(id: "mon-l", slot: "Lunch", day: "Monday", name: "Chicken Grain Bowl", source: .reuseLeftover, calories: 520, prepMinutes: 5),
            PlannedMeal(id: "mon-d", slot: "Dinner", day: "Monday", name: "Herb Roast Chicken & Vegetables", source: .batchCook, calories: 680, prepMinutes: 75),
            PlannedMeal(id: "mon-s", slot: "Snack", day: "Monday", name: "Apple & Almond Butter", source: .noPrep, calories: 210, prepMinutes: 0),

            // Tuesday
            PlannedMeal(id: "tue-b", slot: "Breakfast", day: "Tuesday", name: "Overnight Oats", source: .noPrep, calories: 350, prepMinutes: 0),
            PlannedMeal(id: "tue-l", slot: "Lunch", day: "Tuesday", name: "Chicken Tacos", source: .reuseLeftover, calories: 480, prepMinutes: 10),
            PlannedMeal(id: "tue-d", slot: "Dinner", day: "Tuesday", name: "Salmon & Roasted Broccoli", source: .readyToHeat, calories: 590, prepMinutes: 20),
            PlannedMeal(id: "tue-s", slot: "Snack", day: "Tuesday", name: "Hummus & Carrots", source: .noPrep, calories: 180, prepMinutes: 0),

            // Wednesday
            PlannedMeal(id: "wed-b", slot: "Breakfast", day: "Wednesday", name: "Fruit & Nut Mix", source: .noPrep, calories: 320, prepMinutes: 0),
            PlannedMeal(id: "wed-l", slot: "Lunch", day: "Wednesday", name: "Mediterranean Salad Kit", source: .noPrep, calories: 440, prepMinutes: 0),
            PlannedMeal(id: "wed-d", slot: "Dinner", day: "Wednesday", name: "Beef Chili", source: .batchCook, calories: 720, prepMinutes: 60),
            PlannedMeal(id: "wed-s", slot: "Snack", day: "Wednesday", name: "String Cheese & Crackers", source: .noPrep, calories: 190, prepMinutes: 0),

            // Thursday
            PlannedMeal(id: "thu-b", slot: "Breakfast", day: "Thursday", name: "Greek Yogurt & Berries", source: .noPrep, calories: 340, prepMinutes: 0),
            PlannedMeal(id: "thu-l", slot: "Lunch", day: "Thursday", name: "Chili Loaded Sweet Potato", source: .reuseLeftover, calories: 510, prepMinutes: 8),
            PlannedMeal(id: "thu-d", slot: "Dinner", day: "Thursday", name: "Stir-fry with Rice", source: .readyToHeat, calories: 620, prepMinutes: 15),
            PlannedMeal(id: "thu-s", slot: "Snack", day: "Thursday", name: "Trail Mix", source: .noPrep, calories: 200, prepMinutes: 0),

            // Friday
            PlannedMeal(id: "fri-b", slot: "Breakfast", day: "Friday", name: "Avocado Toast", source: .noPrep, calories: 360, prepMinutes: 5),
            PlannedMeal(id: "fri-l", slot: "Lunch", day: "Friday", name: "Chili Quesadilla", source: .reuseLeftover, calories: 490, prepMinutes: 10),
            PlannedMeal(id: "fri-d", slot: "Dinner", day: "Friday", name: "Pizza Night (Instacart)", source: .readyToHeat, calories: 700, prepMinutes: 0),
            PlannedMeal(id: "fri-s", slot: "Snack", day: "Friday", name: "Dark Chocolate & Almonds", source: .noPrep, calories: 220, prepMinutes: 0),

            // Saturday
            PlannedMeal(id: "sat-b", slot: "Breakfast", day: "Saturday", name: "Pancakes & Fruit", source: .batchCook, calories: 450, prepMinutes: 20),
            PlannedMeal(id: "sat-l", slot: "Lunch", day: "Saturday", name: "Rotisserie Chicken Salad", source: .noPrep, calories: 470, prepMinutes: 5),
            PlannedMeal(id: "sat-d", slot: "Dinner", day: "Saturday", name: "Pasta Bolognese", source: .batchCook, calories: 710, prepMinutes: 45),
            PlannedMeal(id: "sat-s", slot: "Snack", day: "Saturday", name: "Fruit Bowl", source: .noPrep, calories: 160, prepMinutes: 0),

            // Sunday
            PlannedMeal(id: "sun-b", slot: "Breakfast", day: "Sunday", name: "Bagel & Cream Cheese", source: .noPrep, calories: 400, prepMinutes: 0),
            PlannedMeal(id: "sun-l", slot: "Lunch", day: "Sunday", name: "Bolognese Grain Bowl", source: .reuseLeftover, calories: 530, prepMinutes: 5),
            PlannedMeal(id: "sun-d", slot: "Dinner", day: "Sunday", name: "Sheet Pan Fajitas", source: .readyToHeat, calories: 610, prepMinutes: 25),
            PlannedMeal(id: "sun-s", slot: "Snack", day: "Sunday", name: "Yogurt Parfait", source: .noPrep, calories: 230, prepMinutes: 0),
        ]

        let plan = MealPlan(
            id: "plan-week-15",
            label: "The Balanced",
            strategy: "2 batch cooks, leftover reuse, no-prep fillers",
            meals: meals,
            batchCookCount: 3,
            noPrepCount: 12,
            estimatedCost: 134.20,
            estimatedPrepHours: 4.5,
            calorieAdherenceP1: 0.97,
            calorieAdherenceP2: 0.94
        )

        let order = GroceryOrder(
            items: [
                GroceryItem(name: "Whole Chicken", quantity: "1", category: .rawIngredient, estimatedPrice: 12.99, usedIn: ["Herb Roast Chicken", "Chicken Grain Bowl", "Chicken Tacos"]),
                GroceryItem(name: "Greek Yogurt (32oz)", quantity: "2", category: .preparedFood, estimatedPrice: 6.49, usedIn: ["Greek Yogurt & Granola", "Greek Yogurt & Berries"]),
                GroceryItem(name: "Salmon Fillets", quantity: "2", category: .rawIngredient, estimatedPrice: 14.99, usedIn: ["Salmon & Roasted Broccoli"]),
                GroceryItem(name: "Ground Beef", quantity: "2 lbs", category: .rawIngredient, estimatedPrice: 11.98, usedIn: ["Beef Chili", "Pasta Bolognese"]),
            ],
            estimatedTotal: 134.20,
            deliveryWindow: "Saturday 10am-12pm",
            status: .delivered
        )

        // "Today" is Monday for mock purposes
        let todayMeals = meals.filter { $0.day == "Monday" }

        self.weekStatus = WeekStatus(
            currentPlan: plan,
            currentOrder: order,
            todayMeals: todayMeals,
            caloriesConsumed: 1847,
            calorieTarget: 2200,
            budgetUsed: 134.20,
            budgetTotal: 150.00
        )

        self.weekMeals = meals

        self.userProfile = UserProfile(
            personId: "p1",
            name: "Will",
            healthKitConnected: true,
            instacartConnected: true,
            deliveryZipCode: "94110",
            preferredDeliveryDay: "Saturday",
            preferredDeliveryWindow: "10am-12pm",
            cookingStyle: .minimalEffort,
            goals: "Lose 5 lbs, more energy",
            weeklyBudget: 150,
            dietaryConstraints: ["No shellfish"],
            pantryItems: [
                PantryItem(name: "Olive Oil", quantity: "1 bottle", category: "Staple"),
                PantryItem(name: "Rice", quantity: "3 lbs", category: "Staple"),
                PantryItem(name: "Salt", quantity: "1 container", category: "Staple"),
            ]
        )

        self.pendingApproval = PendingApproval(
            type: .mealPlanChoice(count: 3),
            timestamp: Date()
        )
    }

    func mealsForDay(_ day: String) -> [PlannedMeal] {
        weekMeals.filter { $0.day == day }
    }

    static let daysOfWeek = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
    static let shortDays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
    static let mealSlots = ["Breakfast", "Lunch", "Dinner", "Snack"]
}
