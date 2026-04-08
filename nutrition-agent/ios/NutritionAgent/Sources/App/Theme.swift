import SwiftUI
import UIKit

enum AppTheme {
    // MARK: - Colors
    
    static let background = Color(UIColor { traitCollection in
        traitCollection.userInterfaceStyle == .dark
            ? UIColor(red: 0.10, green: 0.10, blue: 0.09, alpha: 1.0)
            : UIColor(red: 0.98, green: 0.97, blue: 0.94, alpha: 1.0)
    })
    
    static let accent = Color(red: 0.33, green: 0.60, blue: 0.40)
    
    static let accentLight = Color(UIColor { traitCollection in
        traitCollection.userInterfaceStyle == .dark
            ? UIColor(red: 0.33, green: 0.60, blue: 0.40, alpha: 0.25)
            : UIColor(red: 0.33, green: 0.60, blue: 0.40, alpha: 0.12)
    })
    
    static let text = Color(UIColor { traitCollection in
        traitCollection.userInterfaceStyle == .dark
            ? .white
            : UIColor(red: 0.18, green: 0.16, blue: 0.14, alpha: 1.0)
    })
    
    static let card = Color(UIColor { traitCollection in
        traitCollection.userInterfaceStyle == .dark
            ? UIColor(red: 0.15, green: 0.15, blue: 0.14, alpha: 1.0)
            : .white
    })
    
    static let progressTrack = Color(UIColor { traitCollection in
        traitCollection.userInterfaceStyle == .dark
            ? UIColor(red: 0.25, green: 0.24, blue: 0.22, alpha: 1.0)
            : UIColor(red: 0.90, green: 0.88, blue: 0.84, alpha: 1.0)
    })
    
    static let warmGray = Color(UIColor { traitCollection in
        traitCollection.userInterfaceStyle == .dark
            ? UIColor(red: 0.75, green: 0.72, blue: 0.68, alpha: 1.0)
            : UIColor(red: 0.55, green: 0.52, blue: 0.48, alpha: 1.0)
    })
    
    static let tagBackground = Color(UIColor { traitCollection in
        traitCollection.userInterfaceStyle == .dark
            ? UIColor(red: 0.22, green: 0.21, blue: 0.19, alpha: 1.0)
            : UIColor(red: 0.94, green: 0.92, blue: 0.88, alpha: 1.0)
    })
    
    static let tagSelected = Color(UIColor { traitCollection in
        traitCollection.userInterfaceStyle == .dark
            ? UIColor(red: 0.33, green: 0.60, blue: 0.40, alpha: 0.30)
            : UIColor(red: 0.33, green: 0.60, blue: 0.40, alpha: 0.18)
    })

    // MARK: - Visual Constants
    
    static let cornerRadiusLarge: CGFloat = 20
    static let cornerRadiusMedium: CGFloat = 16
    static let cornerRadiusSmall: CGFloat = 12
    
    static let shadowRadius: CGFloat = 8
    static let shadowOpacity: Double = 0.06
    
    static let premiumGradient = LinearGradient(
        colors: [accent, Color(red: 0.45, green: 0.75, blue: 0.55)],
        startPoint: .topLeading,
        endPoint: .bottomTrailing
    )
}

// MARK: - Haptics

enum Haptics {
    static func selection() {
        UISelectionFeedbackGenerator().selectionChanged()
    }
    
    static func success() {
        UINotificationFeedbackGenerator().notificationOccurred(.success)
    }
    
    static func impact(_ style: UIImpactFeedbackGenerator.FeedbackStyle = .medium) {
        UIImpactFeedbackGenerator(style: style).impactOccurred()
    }
}

// MARK: - Color Extensions for Onboarding Compatibility

extension Color {
    static let onboardingBackground = AppTheme.background
    static let onboardingAccent = AppTheme.accent
    static let onboardingAccentLight = AppTheme.accentLight
    static let onboardingText = AppTheme.text
    static let onboardingCard = AppTheme.card
    static let onboardingProgressTrack = AppTheme.progressTrack
    static let onboardingWarmGray = AppTheme.warmGray
    static let onboardingTagBackground = AppTheme.tagBackground
    static let onboardingTagSelected = AppTheme.tagSelected
}
