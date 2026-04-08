import Foundation

enum MealSource: String, Codable, Sendable {
    case batchCook
    case reuseLeftover
    case noPrep
    case readyToHeat
}

struct PlannedMeal: Codable, Identifiable, Sendable {
    var id: String
    var slot: String
    var day: String
    var name: String
    var source: MealSource
    var calories: Int
    var prepMinutes: Int
}
