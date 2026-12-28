import Foundation

// MARK: - Auth

struct RegisterRequest: Codable, Sendable {
    var householdName: String
    var members: [RegisterMember]

    enum CodingKeys: String, CodingKey {
        case householdName = "household_name"
        case members
    }
}

struct RegisterMember: Codable, Sendable {
    var name: String
    var email: String?
    var role: String = "member"
}

struct AuthResponse: Codable, Sendable {
    var householdId: String
    var householdName: String
    var members: [AuthMemberToken]
    var subscription: ServerSubscriptionStatus

    enum CodingKeys: String, CodingKey {
        case householdId = "household_id"
        case householdName = "household_name"
        case members
        case subscription
    }
}

struct AuthMemberToken: Codable, Sendable {
    var name: String
    var userId: String
    var token: String

    enum CodingKeys: String, CodingKey {
        case name
        case userId = "user_id"
        case token
    }
}

struct LoginRequest: Codable, Sendable {
    var email: String
}

struct LoginResponse: Codable, Sendable {
    var token: String
    var userId: String
    var householdId: String
    var name: String
    var role: String
    var subscription: ServerSubscriptionStatus

    enum CodingKeys: String, CodingKey {
        case token
        case userId = "user_id"
        case householdId = "household_id"
        case name
        case role
        case subscription
    }
}

// MARK: - Server Subscription Status

/// Matches the SubscriptionStatus interface from server/db.ts.
struct ServerSubscriptionStatus: Codable, Sendable {
    var status: String // "none" | "trial" | "active" | "expired" | "cancelled"
    var productId: String?
    var isTrial: Bool
    var trialDaysRemaining: Int
    var expiresAt: String?
    var autoRenew: Bool

    enum CodingKeys: String, CodingKey {
        case status
        case productId = "product_id"
        case isTrial = "is_trial"
        case trialDaysRemaining = "trial_days_remaining"
        case expiresAt = "expires_at"
        case autoRenew = "auto_renew"
    }
}

// MARK: - Calorie Estimate

/// Matches mealEstimateSchema from schemas/calorie-estimate.ts.
struct CalorieEstimate: Codable, Sendable {
    var isFood: Bool
    var source: String // "home_inventory" | "restaurant" | "event" | "takeout" | "other"
    var items: [FoodItemEstimate]
    var totalCalories: Int
    var totalProteinG: Double
    var totalCarbsG: Double
    var totalFatG: Double
    var overallConfidence: Double
    var restaurantName: String?
    var clarificationNeeded: Bool
    var clarificationQuestion: String?

    enum CodingKeys: String, CodingKey {
        case isFood = "is_food"
        case source
        case items
        case totalCalories = "total_calories"
        case totalProteinG = "total_protein_g"
        case totalCarbsG = "total_carbs_g"
        case totalFatG = "total_fat_g"
        case overallConfidence = "overall_confidence"
        case restaurantName = "restaurant_name"
        case clarificationNeeded = "clarification_needed"
        case clarificationQuestion = "clarification_question"
    }
}

struct FoodItemEstimate: Codable, Sendable, Identifiable {
    var id: String { name }
    var name: String
    var portionDescription: String
    var calories: Int
    var proteinG: Double
    var carbsG: Double
    var fatG: Double
    var confidence: Double

    enum CodingKeys: String, CodingKey {
        case name
        case portionDescription = "portion_description"
        case calories
        case proteinG = "protein_g"
        case carbsG = "carbs_g"
        case fatG = "fat_g"
        case confidence
    }
}

// MARK: - Photo Logs

struct PhotoUploadResponse: Codable, Sendable {
    var photoId: String
    var filename: String
    var status: String
    var personId: String
    var estimate: CalorieEstimate?

    enum CodingKeys: String, CodingKey {
        case photoId = "photo_id"
        case filename
        case status
        case personId = "person_id"
        case estimate
    }
}

struct PhotoLog: Codable, Sendable, Identifiable {
    var id: String { photoId }
    var photoId: String
    var userId: String
    var filename: String
    var status: String
    var estimate: CalorieEstimate?
    var createdAt: String

    enum CodingKeys: String, CodingKey {
        case photoId = "photo_id"
        case userId = "user_id"
        case filename
        case status
        case estimate
        case createdAt = "created_at"
    }
}

struct PhotoLogsResponse: Codable, Sendable {
    var count: Int
    var logs: [PhotoLog]
}

// MARK: - Meal Log Response

/// Response from POST /api/meals/log and POST /api/meals/log/:id/clarify.
struct MealLogResponse: Codable, Sendable {
    var mealLogId: String
    var inputType: String?
    var filename: String?
    var status: String
    var personId: String?
    var estimate: CalorieEstimate
    var pantryDeduction: PantryDeductionInfo?

    enum CodingKeys: String, CodingKey {
        case mealLogId = "meal_log_id"
        case inputType = "input_type"
        case filename
        case status
        case personId = "person_id"
        case estimate
        case pantryDeduction = "pantry_deduction"
    }
}

struct PantryDeductionInfo: Codable, Sendable {
    var deducted: Bool
    var itemsDeducted: [DeductedItem]

    enum CodingKeys: String, CodingKey {
        case deducted
        case itemsDeducted = "items_deducted"
    }
}

struct DeductedItem: Codable, Sendable {
    var name: String
    var qty: Int
    var unit: String
}

struct MealLogsListResponse: Codable, Sendable {
    var count: Int
    var logs: [MealLogEntry]
}

struct MealLogEntry: Codable, Sendable, Identifiable {
    var id: String { mealLogId }
    var mealLogId: String
    var personId: String
    var inputType: String
    var status: String
    var estimate: CalorieEstimate?
    var createdAt: String

    enum CodingKeys: String, CodingKey {
        case mealLogId = "meal_log_id"
        case personId = "person_id"
        case inputType = "input_type"
        case status
        case estimate
        case createdAt = "created_at"
    }
}

// MARK: - Daily Health Summary

/// Matches dailyHealthSchema from schemas/health-summary.ts.
struct DailySummary: Codable, Sendable {
    var personId: String
    var date: String
    var activeKcal: Double
    var basalKcal: Double
    var steps: Int
    var exerciseMinutes: Int
    var workouts: [Workout]
    var weightKg: Double?

    enum CodingKeys: String, CodingKey {
        case personId = "person_id"
        case date
        case activeKcal = "active_kcal"
        case basalKcal = "basal_kcal"
        case steps
        case exerciseMinutes = "exercise_minutes"
        case workouts
        case weightKg = "weight_kg"
    }
}

struct Workout: Codable, Sendable {
    var type: String
    var minutes: Double
    var estimatedKcal: Double

    enum CodingKeys: String, CodingKey {
        case type
        case minutes
        case estimatedKcal = "estimated_kcal"
    }
}

// MARK: - Pantry Responses

struct PantryResponse: Codable, Sendable {
    var householdId: String
    var itemCount: Int
    var items: [PantryItemResponse]

    enum CodingKeys: String, CodingKey {
        case householdId = "household_id"
        case itemCount = "item_count"
        case items
    }
}

struct PantryItemResponse: Codable, Sendable, Identifiable {
    var id: String
    var item: String
    var qty: Double
    var unit: String
    var category: String
    var expiry: String?
    var opened: Bool
    var createdAt: String?
    var updatedAt: String?

    enum CodingKeys: String, CodingKey {
        case id, item, qty, unit, category, expiry, opened
        case createdAt = "created_at"
        case updatedAt = "updated_at"
    }
}

struct PantryAddRequest: Codable, Sendable {
    var items: [PantryAddItem]
}

struct PantryAddItem: Codable, Sendable {
    var item: String
    var qty: Double
    var unit: String
    var category: String
    var expiry: String?
    var opened: Bool
}

struct PantryScanRequest: Codable, Sendable {
    var description: String
}

struct PantryScanResponse: Codable, Sendable {
    var status: String
    var parsedCount: Int
    var addedCount: Int
    var items: [PantryCreatedItem]
    var rawParse: [[String: AnyCodableValue]]?

    enum CodingKeys: String, CodingKey {
        case status
        case parsedCount = "parsed_count"
        case addedCount = "added_count"
        case items
        case rawParse = "raw_parse"
    }
}

struct PantryCreatedItem: Codable, Sendable {
    var id: String
    var item: String
}

// MARK: - Meal Plans

struct CurrentPlanResponse: Codable, Sendable {
    var planId: String?
    var householdId: String?
    var weekStart: String?
    var label: String?
    var strategy: String?
    var status: String?
    var plan: MealPlanData?
    var createdAt: String?
    // When no plan exists:
    var message: String?

    enum CodingKeys: String, CodingKey {
        case planId = "plan_id"
        case householdId = "household_id"
        case weekStart = "week_start"
        case label, strategy, status, plan
        case createdAt = "created_at"
        case message
    }
}

struct MealPlanData: Codable, Sendable {
    // The server plan_json is flexible; decode what we can.
    var meals: [PlannedMealResponse]?

    // Allow unknown keys to pass through without failing decode.
    init(from decoder: Decoder) throws {
        let container = try? decoder.container(keyedBy: DynamicCodingKey.self)
        meals = try? container?.decodeIfPresent([PlannedMealResponse].self, forKey: DynamicCodingKey(stringValue: "meals")!)
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: DynamicCodingKey.self)
        try container.encodeIfPresent(meals, forKey: DynamicCodingKey(stringValue: "meals")!)
    }
}

struct PlannedMealResponse: Codable, Sendable {
    var id: String?
    var slot: String?
    var day: String?
    var name: String?
    var source: String?
    var calories: Int?
    var prepMinutes: Int?

    enum CodingKeys: String, CodingKey {
        case id, slot, day, name, source, calories
        case prepMinutes = "prep_minutes"
    }
}

// MARK: - Orders

struct OrdersResponse: Codable, Sendable {
    var count: Int
    var orders: [OrderSummary]
}

struct OrderSummary: Codable, Sendable, Identifiable {
    var id: String { orderId }
    var orderId: String
    var planId: String?
    var status: String
    var estimatedTotal: Double?
    var finalTotal: Double?
    var instacartLink: String?
    var retailerName: String?
    var deliveryWindow: String?
    var itemCount: Int?
    var createdAt: String?
    var updatedAt: String?

    enum CodingKeys: String, CodingKey {
        case orderId = "order_id"
        case planId = "plan_id"
        case status
        case estimatedTotal = "estimated_total"
        case finalTotal = "final_total"
        case instacartLink = "instacart_link"
        case retailerName = "retailer_name"
        case deliveryWindow = "delivery_window"
        case itemCount = "item_count"
        case createdAt = "created_at"
        case updatedAt = "updated_at"
    }
}

// MARK: - Subscription Verify

struct SubscriptionVerifyRequest: Codable, Sendable {
    var originalTransactionId: String
    var productId: String
    var expiresAt: String?

    enum CodingKeys: String, CodingKey {
        case originalTransactionId = "original_transaction_id"
        case productId = "product_id"
        case expiresAt = "expires_at"
    }
}

struct SubscriptionVerifyResponse: Codable, Sendable {
    var status: String
    var subscription: ServerSubscriptionStatus
}

// MARK: - Pending Approval (WebSocket)

struct ApprovalPlan: Codable, Sendable, Identifiable, Equatable {
    struct Meal: Codable, Sendable, Equatable {
        let meal_name: String
        let calories: Double
    }

    let plan_id: String
    let label: String
    let strategy: String
    let meals: [Meal]
    let estimated_cost: Double
    let estimated_prep_hours: Double
    let calorie_adherence_p1: Double
    var id: String { plan_id }
}

struct ApprovalOrder: Codable, Sendable, Equatable {
    struct Item: Codable, Sendable, Equatable {
        let name: String
        let qty: Double
        let unit: String
        let estimated_price: Double
    }

    let order_id: String?
    let items: [Item]
    let estimated_total: Double
}

struct PendingApprovalWS: Codable, Sendable, Identifiable, Equatable {
    struct ID: Hashable, Identifiable, Sendable, Decodable {
        let runId: String
        let approvalId: String
        var id: Self { self }

        enum CodingKeys: String, CodingKey {
            case runId = "run_id"
            case approvalId = "approval_id"
        }
    }

    var id: ID { ID(runId: runId, approvalId: approvalId) }
    var runId: String
    var approvalId: String
    var title: String
    var summary: String
    var plans: [ApprovalPlan]?
    var order: ApprovalOrder?

    enum CodingKeys: String, CodingKey {
        case runId = "run_id"
        case approvalId = "approval_id"
        case title, summary, plans, order
    }

    var hasDetails: Bool {
        if let plans, order == nil {
            return !plans.isEmpty && Set(plans.map(\.id)).count == plans.count &&
                plans.allSatisfy { !$0.id.isEmpty && !$0.label.isEmpty && $0.estimated_cost >= 0 }
        }
        if let order, plans == nil {
            return !order.items.isEmpty && order.estimated_total >= 0 &&
                order.items.allSatisfy { !$0.name.isEmpty && $0.qty > 0 && $0.estimated_price >= 0 }
        }
        return false
    }

    func decision(approved: Bool, selectedPlanId: String?) -> ApprovalDecision? {
        guard hasDetails else { return nil }
        var data: [String: AnyCodableValue]?
        if let plans {
            guard let selectedPlanId, plans.contains(where: { $0.id == selectedPlanId }) else { return nil }
            data = ["selectedPlanId": .string(selectedPlanId)]
        } else if let orderId = order?.order_id {
            data = ["orderId": .string(orderId)]
        }
        return ApprovalDecision(runId: runId, approvalId: approvalId, approved: approved, data: data)
    }
}

extension PendingApprovalWS {
    init(from decoder: Decoder) throws {
        let fields = try decoder.container(keyedBy: CodingKeys.self)
        runId = try fields.decode(String.self, forKey: .runId)
        approvalId = try fields.decode(String.self, forKey: .approvalId)
        title = try fields.decode(String.self, forKey: .title)
        summary = try fields.decode(String.self, forKey: .summary)
        do {
            plans = try fields.decodeIfPresent([ApprovalPlan].self, forKey: .plans)
            order = try fields.decodeIfPresent(ApprovalOrder.self, forKey: .order)
        } catch {
            // Keep the request available for retry without showing partial details.
            plans = nil
            order = nil
        }
    }
}

struct ApprovalDecision: Codable, Sendable {
    var type: String = "approval.respond"
    var runId: String
    var approvalId: String
    var approved: Bool
    var data: [String: AnyCodableValue]?

    enum CodingKeys: String, CodingKey {
        case type
        case runId = "run_id"
        case approvalId = "approval_id"
        case approved
        case data
    }
}

// MARK: - API Error

struct APIErrorResponse: Codable, Sendable {
    var error: String
    var details: [APIErrorDetail]?
}

struct APIErrorDetail: Codable, Sendable {
    var message: String?
    var path: [String]?
}

// MARK: - Profile Responses

struct ProfileResponse: Codable, Sendable {
    var userId: String
    var userName: String?
    var email: String?
    var householdId: String
    var profile: ProfileData?
    var message: String?

    enum CodingKeys: String, CodingKey {
        case userId = "user_id"
        case userName = "user_name"
        case email
        case householdId = "household_id"
        case profile
        case message
    }
}

struct ProfileData: Codable, Sendable {
    var calorieGoal: Int?
    var proteinG: Int?
    var carbsG: Int?
    var fatG: Int?
    var activityLevel: String?
    var cookingStyle: String?
    var dietaryNotes: String?
    var budgetWeekly: Int?
    var goals: [String: AnyCodableValue]?
    var updatedAt: String?

    enum CodingKeys: String, CodingKey {
        case calorieGoal = "calorie_goal"
        case proteinG = "protein_g"
        case carbsG = "carbs_g"
        case fatG = "fat_g"
        case activityLevel = "activity_level"
        case cookingStyle = "cooking_style"
        case dietaryNotes = "dietary_notes"
        case budgetWeekly = "budget_weekly"
        case goals
        case updatedAt = "updated_at"
    }
}

struct CreateProfileRequest: Codable, Sendable {
    var calorieGoal: Int?
    var proteinG: Int?
    var carbsG: Int?
    var fatG: Int?
    var activityLevel: String?
    var cookingStyle: String?
    var dietaryNotes: String?
    var budgetWeekly: Int?
    var goals: [String: AnyCodableValue]?

    enum CodingKeys: String, CodingKey {
        case calorieGoal = "calorie_goal"
        case proteinG = "protein_g"
        case carbsG = "carbs_g"
        case fatG = "fat_g"
        case activityLevel = "activity_level"
        case cookingStyle = "cooking_style"
        case dietaryNotes = "dietary_notes"
        case budgetWeekly = "budget_weekly"
        case goals
    }
}

// MARK: - WebSocket Event Frame

struct EventFrame: Codable, Sendable {
    var type: String
    // Remaining fields are type-dependent; decoded on demand.
}

// MARK: - Generic Status Response

struct StatusResponse: Codable, Sendable {
    var status: String
    var message: String?
}

// MARK: - Dynamic Coding Key

struct DynamicCodingKey: CodingKey {
    var stringValue: String
    var intValue: Int?

    init?(stringValue: String) { self.stringValue = stringValue; self.intValue = nil }
    init?(intValue: Int) { self.intValue = intValue; self.stringValue = "\(intValue)" }
}

// MARK: - AnyCodableValue

/// A type-erased Codable wrapper for JSON values of unknown shape.
enum AnyCodableValue: Codable, Sendable {
    case string(String)
    case int(Int)
    case double(Double)
    case bool(Bool)
    case null
    case array([AnyCodableValue])
    case dictionary([String: AnyCodableValue])

    init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if container.decodeNil() {
            self = .null
        } else if let val = try? container.decode(Bool.self) {
            self = .bool(val)
        } else if let val = try? container.decode(Int.self) {
            self = .int(val)
        } else if let val = try? container.decode(Double.self) {
            self = .double(val)
        } else if let val = try? container.decode(String.self) {
            self = .string(val)
        } else if let val = try? container.decode([AnyCodableValue].self) {
            self = .array(val)
        } else if let val = try? container.decode([String: AnyCodableValue].self) {
            self = .dictionary(val)
        } else {
            throw DecodingError.dataCorruptedError(in: container, debugDescription: "Cannot decode AnyCodableValue")
        }
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .string(let v): try container.encode(v)
        case .int(let v): try container.encode(v)
        case .double(let v): try container.encode(v)
        case .bool(let v): try container.encode(v)
        case .null: try container.encodeNil()
        case .array(let v): try container.encode(v)
        case .dictionary(let v): try container.encode(v)
        }
    }
}
