import Foundation

enum ItemCategory: String, Codable, Sendable {
    case rawIngredient
    case preparedFood
    case readyToHeat
    case snack
    case staple
}

struct GroceryItem: Codable, Identifiable, Hashable, Sendable {
    var id: String { name }
    var name: String
    var quantity: String
    var category: ItemCategory
    var estimatedPrice: Double
    var usedIn: [String]
}
