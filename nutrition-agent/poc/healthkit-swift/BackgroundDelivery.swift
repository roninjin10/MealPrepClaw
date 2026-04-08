import Foundation
import HealthKit

// MARK: - Background Delivery

/// Configures HealthKit background delivery so the app is woken up when new
/// health data arrives, even if the app is suspended or terminated.
///
/// How HealthKit background delivery works:
///  1. You register an HKObserverQuery per data type.
///  2. You call enableBackgroundDelivery(for:frequency:) for each type.
///  3. When new samples are written (by Apple Watch, another app, etc.),
///     HealthKit wakes your app in the background and fires the observer's
///     updateHandler.
///  4. You MUST call the completionHandler that HealthKit passes you, or the
///     system will stop delivering updates.
///
/// Frequency options:
///  - .immediate: woken up as soon as new data arrives (high battery cost)
///  - .hourly: batched, woken up at most once per hour
///  - .daily: woken up at most once per day
///
/// We use .hourly as a balance: we want reasonably fresh data for the daily
/// summary but don't need sub-minute latency.
///
/// IMPORTANT: Background delivery requires TWO entitlements/capabilities:
///  1. HealthKit capability in the target's Signing & Capabilities
///  2. "Background Modes" capability with "Background fetch" enabled
///
/// Without both, enableBackgroundDelivery will succeed but the observer will
/// never fire in the background.

final class BackgroundDeliveryManager {

    static let shared = BackgroundDeliveryManager()

    private let healthStore = HKHealthStore()

    /// Tracks active observer queries so we can invalidate them if needed.
    /// HKObserverQuery continues running until you call healthStore.stop(query).
    private var activeObservers: [HKObserverQuery] = []

    /// Whether we've already set up observers (guard against double-registration).
    private var isConfigured = false

    private init() {}

    // MARK: - Setup

    /// Call this once, early in the app lifecycle — typically in
    /// `application(_:didFinishLaunchingWithOptions:)` or the SwiftUI App init.
    ///
    /// It must be called every app launch because observer queries do not
    /// persist across app terminations. HealthKit remembers that your app
    /// wants background delivery, but the actual query objects must be
    /// re-registered each launch.
    func configureBackgroundDelivery() {
        guard !isConfigured else { return }
        guard HKHealthStore.isHealthDataAvailable() else {
            print("[BackgroundDelivery] HealthKit not available on this device")
            return
        }

        isConfigured = true

        // Register observers for each type we care about.
        // When any of these types gets new samples, we re-sync today's summary.
        let monitoredTypes: [(HKSampleType, HKUpdateFrequency)] = [
            // Active energy: updated frequently by Apple Watch throughout the day
            (HKQuantityType.quantityType(forIdentifier: .activeEnergyBurned)!, .hourly),

            // Basal energy: typically computed once daily by HealthKit
            (HKQuantityType.quantityType(forIdentifier: .basalEnergyBurned)!, .daily),

            // Steps: updated frequently
            (HKQuantityType.quantityType(forIdentifier: .stepCount)!, .hourly),

            // Exercise time: updated as workouts progress
            (HKQuantityType.quantityType(forIdentifier: .appleExerciseTime)!, .hourly),

            // Body mass: updated rarely (when user weighs themselves)
            (HKQuantityType.quantityType(forIdentifier: .bodyMass)!, .daily),

            // Workouts: updated when a workout session ends
            (HKObjectType.workoutType(), .hourly),
        ]

        for (sampleType, frequency) in monitoredTypes {
            enableDelivery(for: sampleType, frequency: frequency)
        }
    }

    // MARK: - Per-type observer registration

    private func enableDelivery(for sampleType: HKSampleType, frequency: HKUpdateFrequency) {
        // Step 1: Create the observer query.
        // The updateHandler fires:
        //  - Once immediately when the query is first executed (initial anchor)
        //  - Again whenever new samples of this type appear
        let observerQuery = HKObserverQuery(
            sampleType: sampleType,
            predicate: nil  // nil = observe ALL samples of this type
        ) { [weak self] query, completionHandler, error in

            if let error = error {
                print("[BackgroundDelivery] Observer error for \(sampleType.identifier): \(error.localizedDescription)")
                // MUST call completionHandler even on error, or HealthKit stops delivering
                completionHandler()
                return
            }

            print("[BackgroundDelivery] New data for \(sampleType.identifier)")

            // Trigger a sync. We dispatch this as a Task because the observer
            // callback is on an arbitrary queue, not an async context.
            Task {
                await self?.handleBackgroundUpdate()
                // CRITICAL: Call completionHandler AFTER your work is done.
                // If you're doing async work (network, etc.), you need to call
                // it when finished. HealthKit gives you ~30 seconds of
                // background execution time.
                completionHandler()
            }
        }

        // Step 2: Execute the observer query on the health store.
        // This must happen before enableBackgroundDelivery.
        healthStore.execute(observerQuery)
        activeObservers.append(observerQuery)

        // Step 3: Enable background delivery for this type.
        // This tells HealthKit "wake my app when new samples of this type arrive."
        healthStore.enableBackgroundDelivery(
            for: sampleType,
            frequency: frequency
        ) { success, error in
            if let error = error {
                print("[BackgroundDelivery] Failed to enable background delivery for \(sampleType.identifier): \(error.localizedDescription)")
            } else if success {
                print("[BackgroundDelivery] Enabled background delivery for \(sampleType.identifier) (frequency: \(frequency.rawValue))")
            }
        }
    }

    // MARK: - Handle background update

    /// Called when any monitored type receives new data. Re-syncs today's
    /// summary to the server.
    ///
    /// We debounce this implicitly because:
    ///  1. HealthKit batches updates per the frequency we specified
    ///  2. The server does UPSERT on (person_id, date), so rapid updates are safe
    ///  3. The APIClient sends an Idempotency-Key header for extra safety
    private func handleBackgroundUpdate() async {
        guard let config = APIClient.Config.fromDefaults() else {
            print("[BackgroundDelivery] No API config found — skipping sync")
            return
        }

        let apiClient = APIClient(config: config)

        do {
            try await HealthSyncManager.shared.syncToday(
                personId: config.personId,
                apiClient: apiClient
            )
            print("[BackgroundDelivery] Successfully synced today's summary")
        } catch {
            // In production, queue this for retry via BGTaskScheduler.
            // For now, just log it. The next background delivery will retry.
            print("[BackgroundDelivery] Sync failed: \(error.localizedDescription)")
        }
    }

    // MARK: - Teardown

    /// Stops all observer queries and disables background delivery.
    /// You typically don't need to call this — observers should run for the
    /// app's entire lifetime. But it's here for logout/account-switching.
    func disableAll() {
        for query in activeObservers {
            healthStore.stop(query)
        }
        activeObservers.removeAll()
        isConfigured = false

        // Disable background delivery for all types
        healthStore.disableAllBackgroundDelivery { success, error in
            if let error = error {
                print("[BackgroundDelivery] Failed to disable: \(error.localizedDescription)")
            } else if success {
                print("[BackgroundDelivery] All background delivery disabled")
            }
        }
    }
}

// MARK: - App lifecycle integration example

/// Example of how to wire this into a UIKit AppDelegate.
/// For SwiftUI, you'd do the equivalent in your @main App struct's init.
///
///     @UIApplicationMain
///     class AppDelegate: UIResponder, UIApplicationDelegate {
///
///         func application(
///             _ application: UIApplication,
///             didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
///         ) -> Bool {
///
///             // Register background delivery EVERY launch.
///             // HealthKit remembers our registration, but observer query objects
///             // don't survive app termination — they must be recreated.
///             BackgroundDeliveryManager.shared.configureBackgroundDelivery()
///
///             return true
///         }
///     }
///
/// For SwiftUI:
///
///     @main
///     struct NutritionApp: App {
///         init() {
///             BackgroundDeliveryManager.shared.configureBackgroundDelivery()
///         }
///
///         var body: some Scene {
///             WindowGroup {
///                 ContentView()
///             }
///         }
///     }
