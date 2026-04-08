# HealthKit Swift PoC

Proof-of-concept Swift code for the iOS companion app that reads HealthKit data and pushes daily summaries to the `healthkit-server`.

## Architecture

```
Apple Watch / iPhone sensors
        |
        v
   HealthKit (on-device, encrypted)
        |
        v
   HealthSyncManager (queries daily metrics)
        |
        v
   DailySummary (Codable struct matching dailyHealthSchema)
        |
        v
   APIClient (HTTP POST to healthkit-server)
        |
        v
   healthkit-server (mcp/healthkit-server/index.ts)
        |
        v
   SQLite -> MCP tools -> nutrition planner agent
```

**Privacy model**: Raw HealthKit data never leaves the device. We query it locally, aggregate into a daily summary (a few numbers and workout labels), and push only that summary. The server never sees individual heart rate samples, GPS tracks, or other sensitive data.

## Files

| File | Purpose |
|------|---------|
| `DailySummary.swift` | Codable structs matching `schemas/health-summary.ts` (`dailyHealthSchema`, `workoutSchema`) |
| `HealthSyncManager.swift` | Singleton that authorizes HealthKit, runs HKStatisticsQuery/HKSampleQuery for each metric, assembles DailySummary |
| `APIClient.swift` | Actor-based HTTP client that POSTs to `/api/daily-summary` with auth and idempotency headers |
| `BackgroundDelivery.swift` | Registers HKObserverQuery + enableBackgroundDelivery for automatic syncs when new data arrives |

## Xcode Integration Steps

### 1. Add HealthKit capability

In your Xcode target:
- **Signing & Capabilities** -> **+ Capability** -> **HealthKit**
- Check "Background Delivery" under the HealthKit capability

### 2. Add Background Modes capability

- **Signing & Capabilities** -> **+ Capability** -> **Background Modes**
- Check **Background fetch**

### 3. Info.plist keys

Add these required usage descriptions. HealthKit will crash at runtime if these are missing:

```xml
<key>NSHealthShareUsageDescription</key>
<string>We read your activity and workout data to create personalized nutrition plans. Only daily summaries are sent to our server — never raw health data.</string>

<key>NSHealthUpdateUsageDescription</key>
<string>We do not write any data to HealthKit.</string>
```

Note: `NSHealthUpdateUsageDescription` is required even if you only read data. If you skip it and later add write permissions, the app will crash.

### 4. Entitlements file

Your `.entitlements` file should contain:

```xml
<key>com.apple.developer.healthkit</key>
<true/>
<key>com.apple.developer.healthkit.access</key>
<array/>
<key>com.apple.developer.healthkit.background-delivery</key>
<true/>
```

### 5. Wire up in AppDelegate / SwiftUI App

```swift
// UIKit
func application(_ application: UIApplication,
                 didFinishLaunchingWithOptions launchOptions: ...) -> Bool {
    BackgroundDeliveryManager.shared.configureBackgroundDelivery()
    return true
}

// SwiftUI
@main
struct NutritionApp: App {
    init() {
        BackgroundDeliveryManager.shared.configureBackgroundDelivery()
    }
    var body: some Scene {
        WindowGroup { ContentView() }
    }
}
```

### 6. Configure API connection

Set these UserDefaults (or replace `APIClient.Config.fromDefaults()` with your own config source):

```swift
UserDefaults.standard.set("https://your-server.example.com", forKey: "healthkit_server_url")
UserDefaults.standard.set("bearer-token-here", forKey: "healthkit_auth_token")
UserDefaults.standard.set("person-uuid-here", forKey: "healthkit_person_id")
```

## HealthKit Quirks and Gotchas

### Authorization is one-shot
The HealthKit authorization dialog is shown once per data type. If the user denies a type, you cannot re-prompt. The only recourse is to direct them to Settings > Health > Your App. After authorization, `authorizationStatus(for:)` only tells you if you *asked* — not if the user *granted*. The only way to know is to query and see if you get data.

### HKHealthStore is a singleton
Apple's docs explicitly say to create one instance and reuse it. Creating multiple instances causes undefined behavior with background delivery.

### Observer queries must be re-registered every launch
HealthKit remembers that your app wants background delivery, but the `HKObserverQuery` objects are in-process only. If the system terminates your app and later wakes it for a delivery, `application(_:didFinishLaunchingWithOptions:)` runs and you must re-register your queries there.

### Background execution time is limited
When woken for background delivery, you get approximately 30 seconds of execution time. The `completionHandler` passed to your observer callback MUST be called when you're done, or the system will stop delivering updates. Our sync (query HealthKit + one HTTP POST) should complete well within this window.

### Simulator limitations
The iOS Simulator includes HealthKit but has no real sensor data. You can add test data via the Health app in the simulator or programmatically using `HKHealthStore.save()`. Background delivery does not work reliably in the Simulator — test on a real device.

### Data freshness
HealthKit data is not instantaneous. Active energy and steps update throughout the day as the Apple Watch processes accelerometer data. Basal energy is often computed as a single daily estimate. A "daily summary" queried at 3 PM will have incomplete data. The hourly background delivery handles this naturally — each delivery overwrites the previous summary for that date (the server uses UPSERT).

### Units
HealthKit stores quantities in their canonical unit internally and converts on read. Always specify the unit you want when calling `doubleValue(for:)`. We use:
- `.kilocalorie()` for energy
- `.count()` for steps
- `.minute()` for exercise time
- `HKUnit.gramUnit(with: .kilo)` for weight (kg)

## Server Endpoint Reference

The `APIClient` targets the HTTP endpoints defined in `mcp/healthkit-server/index.ts`:

| Method | Path | Body | Purpose |
|--------|------|------|---------|
| POST | `/api/daily-summary` | `DailySummary` JSON | Upsert one day's data |
| POST | `/api/daily-summary/batch` | `[DailySummary]` JSON | Upsert multiple days |
| GET | `/health` | — | Server health check |

The server runs on port 7780 by default (`HEALTHKIT_HTTP_PORT` env var).
