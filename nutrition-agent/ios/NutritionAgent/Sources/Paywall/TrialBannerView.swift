import SwiftUI

struct TrialBannerView: View {
    @Environment(SubscriptionManager.self) private var subscriptionManager

    @State private var showPaywall = false

    private var daysRemaining: Int {
        subscriptionManager.trialDaysRemaining ?? 0
    }

    private var isUrgent: Bool {
        daysRemaining <= 3
    }

    private var bannerBackground: Color {
        isUrgent
            ? Color(red: 0.90, green: 0.65, blue: 0.35)   // warm orange
            : Color(red: 0.92, green: 0.87, blue: 0.68)    // subtle warm yellow
    }

    private var textColor: Color {
        isUrgent ? .white : Color.onboardingText
    }

    private var progressTrackColor: Color {
        isUrgent
            ? Color.white.opacity(0.3)
            : Color.onboardingProgressTrack
    }

    private var progressFillColor: Color {
        isUrgent
            ? Color.white
            : Color.onboardingAccent
    }

    var body: some View {
        Button {
            Haptics.impact(.medium)
            showPaywall = true
        } label: {
            HStack(spacing: 16) {
                // Clock icon
                Image(systemName: isUrgent ? "exclamationmark.clock.fill" : "clock.fill")
                    .font(.system(size: 20))
                    .foregroundStyle(textColor)
                    .symbolRenderingMode(.hierarchical)
                    .symbolEffect(.pulse, options: .repeating, value: isUrgent)

                VStack(alignment: .leading, spacing: 8) {
                    Text("\(daysRemaining) day\(daysRemaining == 1 ? "" : "s") left in free trial")
                        .font(.system(.subheadline, design: .rounded))
                        .fontWeight(.bold)
                        .foregroundStyle(textColor)

                    // Progress bar
                    GeometryReader { geometry in
                        ZStack(alignment: .leading) {
                            RoundedRectangle(cornerRadius: 3)
                                .fill(progressTrackColor)
                                .frame(height: 6)

                            RoundedRectangle(cornerRadius: 3)
                                .fill(progressFillColor.gradient)
                                .frame(
                                    width: geometry.size.width * (1.0 - subscriptionManager.trialProgress),
                                    height: 6
                                )
                        }
                    }
                    .frame(height: 6)
                }

                Spacer()

                // Dismiss button
                Button {
                    Haptics.selection()
                    withAnimation(.spring(response: 0.4, dampingFraction: 0.8)) {
                        subscriptionManager.dismissTrialBanner()
                    }
                } label: {
                    Image(systemName: "xmark")
                        .font(.system(size: 10, weight: .black))
                        .foregroundStyle(textColor.opacity(0.8))
                        .frame(width: 28, height: 28)
                        .background(textColor.opacity(0.15))
                        .clipShape(Circle())
                }
                .accessibilityLabel("Dismiss trial banner")
            }
            .padding(16)
            .background(
                RoundedRectangle(cornerRadius: AppTheme.cornerRadiusMedium)
                    .fill(bannerBackground.gradient)
                    .shadow(color: bannerBackground.opacity(0.3), radius: 8, y: 4)
            )
        }
        .buttonStyle(OnboardingButtonStyle())
        .sheet(isPresented: $showPaywall) {
            PaywallView()
                .environment(subscriptionManager)
        }
        .accessibilityLabel("\(daysRemaining) days left in free trial")
        .accessibilityHint("Tap to see subscription options")
    }
}

#Preview("Normal") {
    let manager = SubscriptionManager()
    TrialBannerView()
        .padding()
        .environment(manager)
}
