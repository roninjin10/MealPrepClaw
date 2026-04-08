import Foundation

enum CookingStyle: String, Codable, Sendable {
    case lovesCooking
    case minimalEffort
    case zeroCooking
}

struct UserProfile: Codable, Sendable {
    var personId: String
    var name: String
    var healthKitConnected: Bool
    var instacartConnected: Bool
    var deliveryZipCode: String
    var preferredDeliveryDay: String
    var preferredDeliveryWindow: String
    var cookingStyle: CookingStyle
    var goals: String
    var weeklyBudget: Int
    var dietaryConstraints: [String]
    var pantryItems: [PantryItem]

    enum CodingKeys: String, CodingKey {
        case personId = "person_id"
        case name
        case healthKitConnected
        case instacartConnected
        case deliveryZipCode
        case preferredDeliveryDay
        case preferredDeliveryWindow
        case cookingStyle
        case goals
        case weeklyBudget
        case dietaryConstraints
        case pantryItems
    }

    static let empty = UserProfile(
        personId: "",
        name: "",
        healthKitConnected: false,
        instacartConnected: false,
        deliveryZipCode: "",
        preferredDeliveryDay: "Saturday",
        preferredDeliveryWindow: "10am-12pm",
        cookingStyle: .minimalEffort,
        goals: "",
        weeklyBudget: 150,
        dietaryConstraints: [],
        pantryItems: []
    )
}
