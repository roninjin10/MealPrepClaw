import SwiftUI

struct GroceryConnectView: View {
    var state: OnboardingState

    @State private var showConnected = false

    private let daysOfWeek = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
    private let timeWindows = ["Morning", "Afternoon", "Evening"]

    var body: some View {
        VStack(spacing: 0) {
            OnboardingBackButton {
                state.previousStep()
            }

            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    OnboardingHeader(
                        title: "Connect Grocery Delivery",
                        subtitle: "We'll build your grocery cart on Instacart. You choose the store and complete checkout in the app."
                    )

                    // Store icon
                    HStack {
                        Spacer()
                        ZStack {
                            RoundedRectangle(cornerRadius: 20)
                                .fill(Color.onboardingCard)
                                .shadow(color: .black.opacity(0.06), radius: 10, y: 3)
                                .frame(width: 88, height: 88)

                            Image(systemName: "basket.fill")
                                .font(.system(size: 40))
                                .foregroundStyle(Color.onboardingAccent.gradient)
                        }
                        Spacer()
                    }

                    // ZIP code
                    VStack(alignment: .leading, spacing: 8) {
                        Text("Delivery ZIP code")
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(Color.onboardingText)

                        TextField("Enter ZIP code", text: $state.deliveryZipCode)
                            .keyboardType(.numberPad)
                            .font(.body)
                            .padding(14)
                            .background(
                                RoundedRectangle(cornerRadius: 12)
                                    .fill(Color.onboardingCard)
                                    .shadow(color: .black.opacity(0.04), radius: 4, y: 1)
                            )
                    }
                    .padding(.horizontal, 24)

                    // Preferred delivery day
                    VStack(alignment: .leading, spacing: 10) {
                        Text("Preferred delivery day")
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(Color.onboardingText)

                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 8) {
                                ForEach(daysOfWeek, id: \.self) { day in
                                    DayChip(
                                        label: String(day.prefix(3)),
                                        isSelected: state.preferredDeliveryDay == day
                                    ) {
                                        state.preferredDeliveryDay = day
                                    }
                                }
                            }
                            .padding(.horizontal, 24)
                        }
                    }

                    // Time window
                    VStack(alignment: .leading, spacing: 10) {
                        Text("Preferred time window")
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(Color.onboardingText)
                            .padding(.horizontal, 24)

                        HStack(spacing: 10) {
                            ForEach(timeWindows, id: \.self) { window in
                                TimeWindowCard(
                                    label: window,
                                    icon: iconForWindow(window),
                                    detail: detailForWindow(window),
                                    isSelected: state.preferredDeliveryWindow == window
                                ) {
                                    state.preferredDeliveryWindow = window
                                }
                            }
                        }
                        .padding(.horizontal, 24)
                    }

                    if showConnected {
                        HStack(spacing: 8) {
                            Image(systemName: "checkmark.circle.fill")
                                .foregroundStyle(Color.onboardingAccent)
                            Text("Instacart connected")
                                .font(.subheadline.weight(.medium))
                                .foregroundStyle(Color.onboardingAccent)
                        }
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 12)
                        .background(
                            Capsule()
                                .fill(Color.onboardingAccentLight)
                        )
                        .padding(.horizontal, 24)
                        .transition(.scale.combined(with: .opacity))
                    }

                    Spacer(minLength: 100)
                }
                .padding(.top, 16)
            }

            // Buttons
            VStack(spacing: 8) {
                Divider()

                if !showConnected {
                    OnboardingPrimaryButton(
                        title: "Connect Instacart",
                        isEnabled: state.deliveryZipCode.count >= 5
                    ) {
                        withAnimation(.spring(response: 0.4)) {
                            state.instacartConnected = true
                            showConnected = true
                        }
                    }
                    .padding(.top, 12)

                    OnboardingSecondaryButton(title: "I'll set this up later") {
                        state.instacartConnected = false
                        state.nextStep()
                    }
                    .padding(.bottom, 16)
                } else {
                    OnboardingPrimaryButton(title: "Continue") {
                        state.nextStep()
                    }
                    .padding(.vertical, 16)
                }
            }
            .background(Color.onboardingBackground)
        }
    }

    private func iconForWindow(_ window: String) -> String {
        switch window {
        case "Morning": return "sunrise.fill"
        case "Afternoon": return "sun.max.fill"
        case "Evening": return "sunset.fill"
        default: return "clock.fill"
        }
    }

    private func detailForWindow(_ window: String) -> String {
        switch window {
        case "Morning": return "8am - 12pm"
        case "Afternoon": return "12pm - 5pm"
        case "Evening": return "5pm - 9pm"
        default: return ""
        }
    }
}

// MARK: - Day Chip

struct DayChip: View {
    let label: String
    let isSelected: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(label)
                .font(.subheadline.weight(isSelected ? .bold : .medium))
                .foregroundStyle(isSelected ? .white : Color.onboardingText)
                .frame(width: 48, height: 40)
                .background(
                    RoundedRectangle(cornerRadius: 10)
                        .fill(isSelected ? Color.onboardingAccent : Color.onboardingCard)
                        .shadow(color: .black.opacity(isSelected ? 0 : 0.04), radius: 3, y: 1)
                )
        }
        .buttonStyle(.plain)
    }
}

// MARK: - Time Window Card

struct TimeWindowCard: View {
    let label: String
    let icon: String
    let detail: String
    let isSelected: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(spacing: 8) {
                Image(systemName: icon)
                    .font(.system(size: 22))
                    .foregroundStyle(isSelected ? Color.onboardingAccent : .secondary)

                Text(label)
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(Color.onboardingText)

                Text(detail)
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 14)
            .background(
                RoundedRectangle(cornerRadius: 14)
                    .fill(Color.onboardingCard)
                    .shadow(color: .black.opacity(0.05), radius: 6, y: 2)
                    .overlay(
                        RoundedRectangle(cornerRadius: 14)
                            .strokeBorder(isSelected ? Color.onboardingAccent : Color.clear, lineWidth: 2)
                    )
            )
        }
        .buttonStyle(.plain)
    }
}

#Preview {
    GroceryConnectView(state: OnboardingState())
        .background(Color.onboardingBackground)
}
