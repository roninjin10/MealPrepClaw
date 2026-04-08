import Foundation

struct PantryItem: Codable, Identifiable, Hashable, Sendable {
    var id: String { name }
    var name: String
    var quantity: String
    var category: String
}
