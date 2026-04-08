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
            showPaywall = true
        } label: {
            HStack(spacing: 12) {
                // Clock icon
                Image(systemName: isUrgent ? "exclamationmark.clock.fill" : "clock.fill")
                    .font(.system(size: 18))
                    .foregroundStyle(textColor)
                    .symbolRenderingMode(.hierarchical)

                VStack(alignment: .leading, spacing: 6) {
                    Text("\(daysRemaining) day\(daysRemaining == 1 ? "" : "s") left in free trial")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(textColor)

                    // Progress bar
                    GeometryReader { geometry in
                        ZStack(alignment: .leading) {
                            RoundedRectangle(cornerRadius: 3)
                                .fill(progressTrackColor)
                                .frame(height: 5)

                            RoundedRectangle(cornerRadius: 3)
                                .fill(progressFillColor)
                                .frame(
                                    width: geometry.size.width * (1.0 - subscriptionManager.trialProgress),
                                    height: 5
                                )
                        }
                    }
                    .frame(height: 5)
                }

                Spacer()

                // Dismiss button
                Button {
                    withAnimation(.easeOut(duration: 0.3)) {
                        subscriptionManager.dismissTrialBanner()
                    }
                } label: {
                    Image(systemName: "xmark")
                        .font(.caption.weight(.bold))
                        .foregroundStyle(textColor.opacity(0.6))
                        .frame(width: 28, height: 28)
                        .background(textColor.opacity(0.1))
                        .clipShape(Circle())
                }
            }
            .padding(14)
            .background(
                RoundedRectangle(cornerRadius: 14)
                    .fill(bannerBackground)
                    .shadow(color: bannerBackground.opacity(0.3), radius: 6, y: 3)
            )
        }
        .buttonStyle(.plain)
        .sheet(isPresented: $showPaywall) {
            PaywallView()
                .environment(subscriptionManager)
        }
    }
}

#Preview("Normal") {
    let manager = SubscriptionManager()
    TrialBannerView()
        .padding()
        .environment(manager)
}
