import Foundation
import HealthKit

// MARK: - HealthSyncManager

/// Central coordinator that:
///  1. Requests HealthKit authorization
///  2. Queries daily metrics (active energy, basal energy, steps, exercise time, weight, workouts)
///  3. Aggregates them into a `DailySummary` matching our schema
///  4. Hands the summary to `APIClient` for upload
///
/// Thread-safety: HealthKit queries call back on an arbitrary serial queue.
/// We bridge to Swift concurrency via checked continuations so callers can
/// just `await` the results.
///
/// IMPORTANT HealthKit quirks documented inline:
///  - HKHealthStore must be a long-lived singleton (do NOT recreate per query)
///  - Authorization status is per-type and read-only after the first prompt
///  - Statistics queries use .cumulativeSum for additive types, .discreteAverage/
///    .discreteMin/.discreteMax for body measurements
///  - Workout queries return HKWorkout objects that already contain duration/energy
///  - All HealthKit timestamps are in the user's local calendar, not UTC

final class HealthSyncManager {

    // MARK: - Singleton

    /// Shared instance. HealthKit docs recommend keeping one HKHealthStore alive
    /// for the lifetime of the app rather than creating new instances.
    static let shared = HealthSyncManager()

    // MARK: - Properties

    private let healthStore = HKHealthStore()

    /// The set of HealthKit types we read. We never write to HealthKit.
    private let readTypes: Set<HKObjectType> = {
        var types = Set<HKObjectType>()
        // Quantity types (energy, steps, weight)
        let quantityIdentifiers: [HKQuantityTypeIdentifier] = [
            .activeEnergyBurned,
            .basalEnergyBurned,
            .stepCount,
            .appleExerciseTime,
            .bodyMass,
        ]
        for id in quantityIdentifiers {
            if let qt = HKQuantityType.quantityType(forIdentifier: id) {
                types.insert(qt)
            }
        }
        // Workout type (for workout sessions)
        types.insert(HKObjectType.workoutType())
        return types
    }()

    private init() {}

    // MARK: - Authorization

    /// Requests read-only authorization for all required HealthKit types.
    ///
    /// HealthKit quirk: the authorization sheet is shown at most once per type.
    /// If the user previously denied a type, this method will NOT re-prompt —
    /// it just returns. You must check individual authorization status if you
    /// need to guide the user to Settings.
    ///
    /// Call this early in the app lifecycle (e.g. on first launch or onboarding).
    func requestAuthorization() async throws {
        guard HKHealthStore.isHealthDataAvailable() else {
            throw HealthSyncError.healthDataNotAvailable
        }

        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
            healthStore.requestAuthorization(
                toShare: nil,    // We never write to HealthKit
                read: readTypes
            ) { success, error in
                if let error = error {
                    continuation.resume(throwing: error)
                } else if !success {
                    // success == false means the user dismissed the sheet without
                    // making a choice. We can still proceed — individual queries
                    // will simply return no data for denied types.
                    continuation.resume()
                } else {
                    continuation.resume()
                }
            }
        }
    }

    // MARK: - Build daily summary

    /// Queries all metrics for the given date and assembles a `DailySummary`.
    ///
    /// The `personId` comes from the app's user configuration (not HealthKit —
    /// HealthKit has no concept of a person identifier we can send to our server).
    func buildDailySummary(for date: Date, personId: String) async throws -> DailySummary {
        // Calendar-aware start/end of day in the user's local time zone.
        // HealthKit stores timestamps in local time, so this matches correctly.
        let calendar = Calendar.current
        let startOfDay = calendar.startOfDay(for: date)
        guard let endOfDay = calendar.date(byAdding: .day, value: 1, to: startOfDay) else {
            throw HealthSyncError.dateCalculationFailed
        }

        // Fire all queries concurrently with structured concurrency.
        // Each query is independent so we can run them in parallel.
        async let activeKcal = queryCumulativeSum(
            typeIdentifier: .activeEnergyBurned,
            unit: .kilocalorie(),
            start: startOfDay,
            end: endOfDay
        )
        async let basalKcal = queryCumulativeSum(
            typeIdentifier: .basalEnergyBurned,
            unit: .kilocalorie(),
            start: startOfDay,
            end: endOfDay
        )
        async let steps = queryCumulativeSum(
            typeIdentifier: .stepCount,
            unit: .count(),
            start: startOfDay,
            end: endOfDay
        )
        async let exerciseMinutes = queryCumulativeSum(
            typeIdentifier: .appleExerciseTime,
            unit: .minute(),
            start: startOfDay,
            end: endOfDay
        )
        async let weightKg = queryDiscreteAverage(
            typeIdentifier: .bodyMass,
            unit: HKUnit.gramUnit(with: .kilo),
            start: startOfDay,
            end: endOfDay
        )
        async let workouts = queryWorkouts(start: startOfDay, end: endOfDay)

        // Await all results
        let resolvedActiveKcal = try await activeKcal
        let resolvedBasalKcal = try await basalKcal
        let resolvedSteps = try await steps
        let resolvedExerciseMinutes = try await exerciseMinutes
        let resolvedWeightKg = try await weightKg
        let resolvedWorkouts = try await workouts

        // Format date as YYYY-MM-DD to match the schema's z.string().date()
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withFullDate, .withDashSeparatorInDate]
        // ISO8601DateFormatter with .withFullDate gives "2026-04-07" format
        let dateString = formatter.string(from: startOfDay)

        return DailySummary(
            personId: personId,
            date: dateString,
            activeKcal: resolvedActiveKcal,
            basalKcal: resolvedBasalKcal,
            steps: Int(resolvedSteps),
            exerciseMinutes: resolvedExerciseMinutes,
            workouts: resolvedWorkouts,
            weightKg: resolvedWeightKg
        )
    }

    // MARK: - Sync (query + upload)

    /// Convenience: builds the summary for today and uploads it.
    func syncToday(personId: String, apiClient: APIClient) async throws {
        let summary = try await buildDailySummary(for: Date(), personId: personId)
        _ = try await apiClient.postDailySummary(summary)
    }

    /// Backfill: queries the last N days and uploads them as a batch.
    /// Useful after initial authorization when the user grants access to
    /// historical data.
    func backfill(days: Int, personId: String, apiClient: APIClient) async throws {
        let calendar = Calendar.current
        var summaries: [DailySummary] = []

        for dayOffset in 0..<days {
            guard let date = calendar.date(byAdding: .day, value: -dayOffset, to: Date()) else {
                continue
            }
            let summary = try await buildDailySummary(for: date, personId: personId)
            summaries.append(summary)
        }

        if !summaries.isEmpty {
            try await apiClient.postBatch(summaries)
        }
    }

    // MARK: - HealthKit queries (private)

    /// Queries a cumulative-sum statistic (energy burned, steps, exercise time).
    ///
    /// HealthKit quirk: `.cumulativeSum` only works with quantity types whose
    /// aggregation style is `.cumulative`. Using it with `.discrete` types
    /// (like body mass) will return nil and log a console warning.
    private func queryCumulativeSum(
        typeIdentifier: HKQuantityTypeIdentifier,
        unit: HKUnit,
        start: Date,
        end: Date
    ) async throws -> Double {
        guard let quantityType = HKQuantityType.quantityType(forIdentifier: typeIdentifier) else {
            throw HealthSyncError.unknownQuantityType(typeIdentifier.rawValue)
        }

        let predicate = HKQuery.predicateForSamples(
            withStart: start,
            end: end,
            options: .strictStartDate
        )

        return try await withCheckedThrowingContinuation { continuation in
            let query = HKStatisticsQuery(
                quantityType: quantityType,
                quantitySamplePredicate: predicate,
                options: .cumulativeSum
            ) { _, statistics, error in
                if let error = error {
                    continuation.resume(throwing: error)
                    return
                }

                // If there's no data for this type (e.g. user denied permission
                // or no samples recorded), sumQuantity() returns nil. We treat
                // that as zero rather than failing.
                let value = statistics?.sumQuantity()?.doubleValue(for: unit) ?? 0.0
                continuation.resume(returning: value)
            }

            healthStore.execute(query)
        }
    }

    /// Queries the most recent discrete-average statistic (body mass).
    ///
    /// For body mass we want the latest recorded value for the day, not a sum.
    /// We use `.discreteAverage` which averages all samples in the window.
    /// Returns nil if no weight was recorded that day.
    private func queryDiscreteAverage(
        typeIdentifier: HKQuantityTypeIdentifier,
        unit: HKUnit,
        start: Date,
        end: Date
    ) async throws -> Double? {
        guard let quantityType = HKQuantityType.quantityType(forIdentifier: typeIdentifier) else {
            throw HealthSyncError.unknownQuantityType(typeIdentifier.rawValue)
        }

        let predicate = HKQuery.predicateForSamples(
            withStart: start,
            end: end,
            options: .strictStartDate
        )

        return try await withCheckedThrowingContinuation { continuation in
            let query = HKStatisticsQuery(
                quantityType: quantityType,
                quantitySamplePredicate: predicate,
                options: .discreteAverage
            ) { _, statistics, error in
                if let error = error {
                    continuation.resume(throwing: error)
                    return
                }

                // nil means no weight samples recorded in this window
                let value = statistics?.averageQuantity()?.doubleValue(for: unit)
                continuation.resume(returning: value)
            }

            healthStore.execute(query)
        }
    }

    /// Queries workout sessions for the given time window.
    ///
    /// HealthKit quirk: HKWorkout is a subclass of HKSample, so we use
    /// HKSampleQuery with workoutType(). Each HKWorkout object already has
    /// `duration` (seconds) and `totalEnergyBurned` (HKQuantity).
    ///
    /// Some third-party apps record workouts without energy data, in which case
    /// totalEnergyBurned is nil. We default to 0 kcal in that case.
    private func queryWorkouts(start: Date, end: Date) async throws -> [Workout] {
        let workoutType = HKObjectType.workoutType()

        let predicate = HKQuery.predicateForSamples(
            withStart: start,
            end: end,
            options: .strictStartDate
        )

        // Sort by start date so the workout list is chronological
        let sortDescriptor = NSSortDescriptor(
            key: HKSampleSortIdentifierStartDate,
            ascending: true
        )

        return try await withCheckedThrowingContinuation { continuation in
            let query = HKSampleQuery(
                sampleType: workoutType,
                predicate: predicate,
                limit: HKObjectQueryNoLimit,
                sortDescriptors: [sortDescriptor]
            ) { _, samples, error in
                if let error = error {
                    continuation.resume(throwing: error)
                    return
                }

                let workouts: [Workout] = (samples as? [HKWorkout] ?? []).map { hkWorkout in
                    let typeName = WorkoutTypeMapper.name(
                        forActivityType: hkWorkout.workoutActivityType.rawValue
                    )
                    let minutes = hkWorkout.duration / 60.0
                    let kcal = hkWorkout.totalEnergyBurned?
                        .doubleValue(for: .kilocalorie()) ?? 0.0

                    return Workout(
                        type: typeName,
                        minutes: (minutes * 10).rounded() / 10,  // round to 1 decimal
                        estimatedKcal: kcal.rounded()              // round to whole kcal
                    )
                }

                continuation.resume(returning: workouts)
            }

            healthStore.execute(query)
        }
    }

    // MARK: - Errors

    enum HealthSyncError: Error, LocalizedError {
        case healthDataNotAvailable
        case dateCalculationFailed
        case unknownQuantityType(String)

        var errorDescription: String? {
            switch self {
            case .healthDataNotAvailable:
                return "HealthKit is not available on this device (iPad or simulator without HealthKit)"
            case .dateCalculationFailed:
                return "Could not compute start/end of day — likely a Calendar issue"
            case .unknownQuantityType(let id):
                return "Unknown HKQuantityTypeIdentifier: \(id)"
            }
        }
    }
}
