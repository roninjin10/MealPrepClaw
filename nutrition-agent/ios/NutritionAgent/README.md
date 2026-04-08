# NutritionAgent iOS App

A SwiftUI iOS app for automated weekly meal planning, grocery ordering, and nutrition tracking.

## Requirements

- Xcode 16.0+
- iOS 17.0+
- Swift 5.9+

## Opening the Project

### Option A: Use the included Xcode project (recommended)

1. Double-click `NutritionAgent.xcodeproj` to open in Xcode
2. Select a development team under **Signing & Capabilities** (or use a personal team)
3. Change the bundle identifier from `com.example.NutritionAgent` to your own
4. Select an iOS Simulator or connected device
5. Press **Cmd+R** to build and run

### Option B: Create a fresh Xcode project manually

If the `.xcodeproj` does not load correctly:

1. Open Xcode > **File > New > Project > iOS App**
2. Product Name: `NutritionAgent`
3. Interface: **SwiftUI**, Language: **Swift**
4. Minimum Deployments: **iOS 17.0**
5. Delete the generated `ContentView.swift`
6. Drag the `Sources/` folder into the project navigator (choose "Create groups")
7. Drag `Assets.xcassets` into the project (replace if prompted)
8. Copy `Info.plist` and `NutritionAgent.entitlements` into the project root
9. In build settings:
   - Set **Info.plist File** to `Info.plist`
   - Set **Code Signing Entitlements** to `NutritionAgent.entitlements`
   - Set **Generate Info.plist File** to **No**
10. Add capabilities:
    - **HealthKit** (with Background Delivery)
    - **Background Modes** (Background fetch, Background processing)

## Project Structure

```
NutritionAgent/
  Sources/
    App/                  # App entry point (@main)
    Models/               # Data models (UserProfile, MealPlan, etc.)
    Services/             # MockDataService, OnboardingState
    Onboarding/           # 10-step onboarding flow
    Dashboard/            # Main tab views (Today, Plan, Settings)
    Components/           # Reusable UI components
  Assets.xcassets/        # Colors and app icon
  Info.plist              # Privacy descriptions and background modes
  NutritionAgent.entitlements  # HealthKit entitlements
```

## Features

- **Onboarding flow**: Household setup, HealthKit connect, grocery delivery, pantry scan, cooking style, goals, budget, dietary preferences, and meal plan preview
- **Dashboard**: Today's meals, calorie ring, budget progress, pending approvals
- **Week Plan**: Day-by-day meal schedule with slot grouping
- **Settings**: Profile, preferences, autonomy mode, connections

## Privacy Permissions

The app requests the following permissions (configured in Info.plist):

- **HealthKit** (read/write): Activity data and calorie targets
- **Camera**: Pantry scanning and meal logging
- **Photo Library**: Selecting meal/pantry photos
- **Background Modes**: Fetch and processing for plan updates
