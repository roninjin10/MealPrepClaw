import Foundation

enum OrderStatus: String, Codable, Sendable {
    case draft
    case placed
    case delivered
}

struct GroceryOrder: Codable, Sendable {
    var items: [GroceryItem]
    var estimatedTotal: Double
    var deliveryWindow: String
    var status: OrderStatus
}
