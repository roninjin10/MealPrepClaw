# Ticket 05: Companion App Design

`Depends on:` `01-healthkit-mcp-server-completion.md`  
`External prerequisites:` Apple developer account, physical iPhone for background delivery validation, optional Apple Watch for status UX.

## Goal

Design and scaffold the Swift iOS/Watch companion app that owns HealthKit authorization, background summary export, per-person identity, and the minimum viable UI for sync status and manual recovery.

## Files to Create or Modify

- Create `companion/ios/NutritionAgentApp.swift`
- Create `companion/ios/App/RootView.swift`
- Create `companion/ios/App/AppRouter.swift`
- Create `companion/ios/HealthKit/HealthStoreClient.swift`
- Create `companion/ios/HealthKit/DailySummaryExporter.swift`
- Create `companion/ios/HealthKit/AuthorizationCoordinator.swift`
- Create `companion/ios/Background/HealthObserverCoordinator.swift`
- Create `companion/ios/Background/BackgroundRefreshCoordinator.swift`
- Create `companion/ios/Networking/HealthkitServerClient.swift`
- Create `companion/ios/Identity/PersonIdentityStore.swift`
- Create `companion/ios/Storage/QueuedPayloadStore.swift`
- Create `companion/ios/Models/HealthSummaryPayload.swift`
- Create `companion/ios/Config/NutritionAgent.entitlements`
- Create `companion/ios/Config/Info.plist`
- Create `companion/watch/NutritionAgentWatchApp.swift`
- Create `companion/watch/Views/SyncStatusView.swift`
- Create `docs/companion-app-architecture.md`
- Modify `README.md`

## API Contracts and Interfaces

- The app must implement the HTTP contract from Ticket 01 exactly.
- Key client interfaces:
  - `HealthStoreClient.requestAuthorization()`
  - `DailySummaryExporter.export(dateRange) -> [HealthSummaryPayload]`
  - `HealthkitServerClient.push(payloads, idempotencyKey)`
  - `QueuedPayloadStore.enqueue/dequeue/retry`
  - `PersonIdentityStore.load/save person_id, device_token, server_base_url`
- HealthKit scopes:
  - Read active energy, basal energy, step count, exercise minutes, workouts, body mass.
  - No raw sample mirroring beyond what the server contract explicitly accepts.

## Data Flow and State Management

- On first launch:
  - user enters household person label / token / server URL
  - app requests HealthKit authorization
  - stable `person_id` and `device_token` are stored in Keychain
- Background:
  - iPhone runs `HKObserverQuery` per sample type and enables background delivery
  - changed data triggers daily summary export, not raw sample sync
  - failed uploads queue locally for retry
- Watch:
  - minimal status surface only
  - do not make the watch app the source of truth for uploads

## Integration Points

- Ticket 01 defines the server payload and auth contract.
- Ticket 09 can later add gateway approvals and websocket status into the same app shell.
- README architecture docs must be updated so the repo reflects the new `companion/` subtree.

## Implementation Tasks

1. Scaffold an iPhone-first SwiftUI app and a lightweight watch companion.
2. Add HealthKit entitlements and authorization flow.
3. Implement a daily-summary projection layer so only normalized metrics leave the device.
4. Add background delivery plus a retry queue for offline/network failures.
5. Build the minimal UI:
   - authorization status
   - last successful sync
   - queued payload count
   - manual sync button

## Testing Strategy

- Unit tests for HealthKit-to-payload mapping and queue retry logic.
- Networking tests with `URLProtocol` fakes against Ticket 01 response envelopes.
- Device QA checklist for:
  - first-run authorization
  - denied authorization recovery
  - background delivery wake-up
  - offline queue replay

## Done When

- One household member can install the app, authorize HealthKit, and push daily summaries reliably.
- Failed uploads survive app restarts.
- The app has a clear path to host future approval UI without redesigning the shell.
