import SwiftUI

struct HouseholdView: View {
    @Bindable var state: OnboardingState

    @State private var showAddAnimation = false

    var body: some View {
        VStack(spacing: 0) {
            OnboardingBackButton {
                state.previousStep()
            }

            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    OnboardingHeader(
                        title: "Who's eating?",
                        subtitle: "We'll personalize calorie targets and portions for each person."
                    )

                    // Household member cards
                    VStack(spacing: 12) {
                        ForEach($state.householdMembers) { $member in
                            let index = state.householdMembers.firstIndex(where: { $0.id == member.id }) ?? 0
                            HouseholdMemberCard(
                                member: $member,
                                personNumber: index + 1,
                                canRemove: index > 0,
                                onRemove: {
                                    withAnimation(.spring(response: 0.3)) {
                                        state.householdMembers.removeAll { $0.id == member.id }
                                    }
                                }
                            )
                            .transition(.asymmetric(
                                insertion: .move(edge: .trailing).combined(with: .opacity),
                                removal: .move(edge: .leading).combined(with: .opacity)
                            ))
                        }
                    }
                    .padding(.horizontal, 24)

                    // Add person button
                    if state.householdMembers.count < 6 {
                        Button {
                            withAnimation(.spring(response: 0.4, dampingFraction: 0.75)) {
                                state.householdMembers.append(HouseholdMember(name: ""))
                                showAddAnimation = true
                            }
                        } label: {
                            HStack(spacing: 8) {
                                Image(systemName: "plus.circle.fill")
                                    .font(.system(size: 20))
                                Text("Add another person")
                                    .font(.subheadline.weight(.medium))
                            }
                            .foregroundStyle(Color.onboardingAccent)
                            .frame(maxWidth: .infinity)
                            .frame(height: 52)
                            .background(
                                RoundedRectangle(cornerRadius: 14)
                                    .strokeBorder(Color.onboardingAccent.opacity(0.3), style: StrokeStyle(lineWidth: 1.5, dash: [6, 4]))
                            )
                        }
                        .padding(.horizontal, 24)
                    }

                    Spacer(minLength: 100)
                }
                .padding(.top, 16)
            }

            // Continue button
            VStack(spacing: 0) {
                Divider()
                OnboardingPrimaryButton(
                    title: "Continue",
                    isEnabled: state.householdMembers.allSatisfy { !$0.name.trimmingCharacters(in: .whitespaces).isEmpty }
                ) {
                    state.nextStep()
                }
                .padding(.vertical, 16)
            }
            .background(Color.onboardingBackground)
        }
    }
}

struct HouseholdMemberCard: View {
    @Binding var member: HouseholdMember
    let personNumber: Int
    let canRemove: Bool
    let onRemove: () -> Void

    var body: some View {
        HStack(spacing: 16) {
            // Avatar circle
            ZStack {
                Circle()
                    .fill(Color.onboardingAccentLight)
                    .frame(width: 48, height: 48)

                Image(systemName: "person.fill")
                    .font(.system(size: 20))
                    .foregroundStyle(Color.onboardingAccent)
            }

            VStack(alignment: .leading, spacing: 2) {
                Text("Person \(personNumber)")
                    .font(.system(.caption, design: .rounded))
                    .fontWeight(.bold)
                    .foregroundStyle(.secondary)
                    .textCase(.uppercase)
                    .tracking(0.5)

                TextField("Name", text: $member.name)
                    .font(.system(.body, design: .rounded).weight(.bold))
                    .foregroundStyle(Color.onboardingText)
                    .textInputAutocapitalization(.words)
            }

            Spacer()

            if canRemove {
                Button(action: {
                    Haptics.impact(.light)
                    onRemove()
                }) {
                    Image(systemName: "xmark.circle.fill")
                        .font(.system(size: 24))
                        .foregroundStyle(.secondary.opacity(0.4))
                }
                .accessibilityLabel("Remove person \(personNumber)")
            }
        }
        .padding(16)
        .background(
            RoundedRectangle(cornerRadius: AppTheme.cornerRadiusMedium)
                .fill(Color.onboardingCard)
                .shadow(color: .black.opacity(0.05), radius: 8, y: 3)
        )
    }
}

#Preview {
    HouseholdView(state: OnboardingState())
        .background(Color.onboardingBackground)
}
