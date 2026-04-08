import Foundation

struct WeekStatus: Sendable {
    var currentPlan: MealPlan?
    var currentOrder: GroceryOrder?
    var todayMeals: [PlannedMeal]
    var caloriesConsumed: Int
    var calorieTarget: Int
    var budgetUsed: Double
    var budgetTotal: Double
}
