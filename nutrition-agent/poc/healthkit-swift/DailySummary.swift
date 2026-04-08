import Foundation

// MARK: - Data models matching schemas/health-summary.ts

/// Matches `workoutSchema` from health-summary.ts:
///   { type: string, minutes: number, estimated_kcal: number }
struct Workout: Codable, Sendable {
    let type: String
    let minutes: Double
    let estimatedKcal: Double

    enum CodingKeys: String, CodingKey {
        case type
        case minutes
        case estimatedKcal = "estimated_kcal"
    }
}

/// Matches `dailyHealthSchema` from health-summary.ts:
///   { person_id, date, active_kcal, basal_kcal, steps, exercise_minutes,
///     workouts: Workout[], weight_kg?: number }
///
/// The server endpoint POST /api/daily-summary expects this exact shape.
struct DailySummary: Codable, Sendable {
    let personId: String
    let date: String               // "YYYY-MM-DD"
    let activeKcal: Double
    let basalKcal: Double
    let steps: Int
    let exerciseMinutes: Double
    let workouts: [Workout]
    let weightKg: Double?

    enum CodingKeys: String, CodingKey {
        case personId       = "person_id"
        case date
        case activeKcal     = "active_kcal"
        case basalKcal      = "basal_kcal"
        case steps
        case exerciseMinutes = "exercise_minutes"
        case workouts
        case weightKg       = "weight_kg"
    }
}

// MARK: - Server response types

/// Successful POST response from healthkit-server.
struct StoredResponse: Codable, Sendable {
    let status: String
    let personId: String
    let date: String

    enum CodingKeys: String, CodingKey {
        case status
        case personId = "person_id"
        case date
    }
}

/// Error response from healthkit-server (validation or server error).
struct ErrorResponse: Codable, Sendable {
    let status: String
    let message: String?
    // Validation errors come as a separate shape, but we treat them opaquely
}

// MARK: - HealthKit workout type mapping

/// Maps HKWorkoutActivityType raw values to human-readable strings that match
/// what the nutrition agent expects. HealthKit defines ~80 activity types;
/// we map the common ones and fall back to "Other".
enum WorkoutTypeMapper {
    static func name(forActivityType rawValue: UInt) -> String {
        // HKWorkoutActivityType raw values (from HealthKit headers)
        switch rawValue {
        case 1:  return "American Football"
        case 2:  return "Archery"
        case 3:  return "Australian Football"
        case 4:  return "Badminton"
        case 5:  return "Baseball"
        case 6:  return "Basketball"
        case 7:  return "Bowling"
        case 8:  return "Boxing"
        case 9:  return "Climbing"
        case 10: return "Cricket"
        case 13: return "Cycling"
        case 16: return "Elliptical"
        case 20: return "Functional Strength Training"
        case 21: return "Golf"
        case 24: return "Hiking"
        case 25: return "Hockey"
        case 27: return "Lacrosse"
        case 30: return "Martial Arts"
        case 33: return "Pilates"
        case 35: return "Rowing"
        case 37: return "Running"
        case 38: return "Sailing"
        case 46: return "Soccer"
        case 47: return "Softball"
        case 50: return "Stair Climbing"
        case 52: return "Swimming"
        case 56: return "Tennis"
        case 57: return "Track and Field"
        case 58: return "Traditional Strength Training"
        case 59: return "Volleyball"
        case 60: return "Walking"
        case 62: return "Wrestling"
        case 63: return "Yoga"
        case 73: return "HIIT"
        case 74: return "Core Training"
        case 76: return "Dance"
        case 77: return "Cooldown"
        default: return "Other"
        }
    }
}
