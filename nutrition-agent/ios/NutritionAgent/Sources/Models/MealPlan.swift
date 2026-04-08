import Foundation

struct MealPlan: Codable, Identifiable, Sendable {
    var id: String
    var label: String
    var strategy: String
    var meals: [PlannedMeal]
    var batchCookCount: Int
    var noPrepCount: Int
    var estimatedCost: Double
    var estimatedPrepHours: Double
    var calorieAdherenceP1: Double
    var calorieAdherenceP2: Double
}
