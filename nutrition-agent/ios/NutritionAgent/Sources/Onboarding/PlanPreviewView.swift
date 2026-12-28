import SwiftUI

struct PlanPreviewView: View {
    @Environment(\.onboardingCompletion) private var onboardingCompletion
    var state: OnboardingState

    @State private var selectedPlan: MealPlan? = nil
    @State private var showDetail: Bool = false
    @State private var appeared = false

    private var plans: [MealPlan] {
        state.generatedPlans.isEmpty ? OnboardingState.mockPlans : state.generatedPlans
    }

    var body: some View {
        VStack(spacing: 0) {
            OnboardingBackButton {
                state.previousStep()
            }

            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    OnboardingHeader(
                        title: "Here's your first week!",
                        subtitle: "We generated 3 different plans based on your preferences. Tap to explore."
                    )

                    // Plan cards - horizontal scroll
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 16) {
                            ForEach(Array(plans.enumerated()), id: \.element.id) { index, plan in
                                PlanCard(
                                    plan: plan,
                                    isSelected: state.selectedPlanId == plan.id,
                                    colorIndex: index,
                                    onTapDetail: {
                                        selectedPlan = plan
                                        showDetail = true
                                    },
                                    onSelect: {
                                        withAnimation(.spring(response: 0.35, dampingFraction: 0.7)) {
                                            state.selectedPlanId = plan.id
                                        }
                                    }
                                )
                                .opacity(appeared ? 1 : 0)
                                .offset(y: appeared ? 0 : 20)
                                .animation(.spring(response: 0.5).delay(Double(index) * 0.15), value: appeared)
                            }
                        }
                        .padding(.horizontal, 24)
                    }

                    // Reassurance
                    HStack(spacing: 8) {
                        Image(systemName: "arrow.triangle.2.circlepath")
                            .font(.system(size: 14))
                            .foregroundStyle(.secondary)
                        Text("You can always change your plan later. We'll regenerate each week.")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                    .padding(.horizontal, 24)

                    Spacer(minLength: 100)
                }
                .padding(.top, 16)
            }

            // Choose button
            VStack(spacing: 4) {
                Divider()
                OnboardingPrimaryButton(
                    title: state.selectedPlanId != nil ? "Start Free Trial" : "Choose This Plan",
                    isEnabled: state.canCompleteOnboarding
                ) {
                    state.completeOnboarding(onboardingCompletion)
                }
                .padding(.vertical, 16)

                if state.selectedPlanId != nil {
                    Text("Free for 14 days, then $9.99/month")
                        .font(.caption)
                        .foregroundStyle(Color.onboardingWarmGray)
                        .padding(.bottom, 12)
                }
            }
            .background(Color.onboardingBackground)
        }
        .onAppear {
            if state.generatedPlans.isEmpty {
                state.generatedPlans = OnboardingState.mockPlans
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) {
                appeared = true
            }
        }
        .sheet(isPresented: $showDetail) {
            if let plan = selectedPlan {
                PlanDetailSheet(plan: plan, isSelected: state.selectedPlanId == plan.id) {
                    withAnimation(.spring(response: 0.35, dampingFraction: 0.7)) {
                        state.selectedPlanId = plan.id
                    }
                    showDetail = false
                }
            }
        }
    }
}

struct PlanCard: View {
    let plan: MealPlan
    let isSelected: Bool
    let colorIndex: Int
    let onTapDetail: () -> Void
    let onSelect: () -> Void

    private var accentColor: Color {
        switch colorIndex {
        case 0: return Color.onboardingAccent
        case 1: return Color(red: 0.40, green: 0.50, blue: 0.70)
        default: return Color(red: 0.72, green: 0.45, blue: 0.30)
        }
    }

    var body: some View {
        GeometryReader { geometry in
            let minX = geometry.frame(in: .global).minX
            let diff = minX - 24 // 24 is the horizontal padding
            let parallax = diff / 10

            VStack(alignment: .leading, spacing: 16) {
                // Header
                HStack {
                    Text(plan.label)
                        .font(.system(.headline, design: .rounded))
                        .fontWeight(.bold)
                        .foregroundStyle(Color.onboardingText)
                        .offset(x: parallax * 0.5)

                    Spacer()

                    if isSelected {
                        Image(systemName: "checkmark.circle.fill")
                            .font(.system(size: 26))
                            .foregroundStyle(accentColor.gradient)
                            .transition(.scale.combined(with: .opacity))
                    }
                }

                Text(plan.strategy)
                    .font(.system(.subheadline, design: .rounded))
                    .fontWeight(.medium)
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
                    .lineLimit(2)
                    .offset(x: parallax * 0.3)

                Divider()

                // Key meals
                VStack(alignment: .leading, spacing: 10) {
                    Text("HIGHLIGHTS")
                        .font(.system(size: 10, weight: .bold, design: .rounded))
                        .foregroundStyle(accentColor)
                        .tracking(1.0)
                        .offset(x: parallax * 0.2)

                    ForEach(plan.meals.prefix(3)) { meal in
                        HStack(spacing: 10) {
                            Image(systemName: iconForSource(meal.source))
                                .font(.system(size: 12, weight: .bold))
                                .foregroundStyle(accentColor)
                                .frame(width: 20, height: 20)
                                .background(accentColor.opacity(0.12))
                                .clipShape(Circle())

                            Text(meal.name)
                                .font(.system(.caption, design: .rounded))
                                .fontWeight(.bold)
                                .foregroundStyle(Color.onboardingText)
                                .lineLimit(1)
                        }
                        .offset(x: parallax * 0.15)
                    }
                }

                Divider()

                // Stats row
                HStack(spacing: 0) {
                    StatBadge(icon: "clock.fill", value: "\(String(format: "%.1f", plan.estimatedPrepHours))h", label: "prep")
                        .frame(maxWidth: .infinity)
                    StatBadge(icon: "dollarsign.circle.fill", value: "$\(Int(plan.estimatedCost))", label: "cost")
                        .frame(maxWidth: .infinity)
                    StatBadge(icon: "flame.fill", value: "\(Int(plan.calorieAdherenceP1 * 100))%", label: "fit")
                        .frame(maxWidth: .infinity)
                }
                .offset(x: parallax * 0.1)

                // Tap to see detail
                Button(action: {
                    Haptics.selection()
                    onTapDetail()
                }) {
                    Text("See full meal plan")
                        .font(.system(.caption, design: .rounded))
                        .fontWeight(.bold)
                        .foregroundStyle(accentColor)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 10)
                        .background(
                            RoundedRectangle(cornerRadius: 10)
                                .fill(accentColor.opacity(0.12))
                        )
                }

                // Select button
                Button(action: {
                    Haptics.success()
                    onSelect()
                }) {
                    Text(isSelected ? "Selected" : "Choose This Plan")
                        .font(.system(.subheadline, design: .rounded))
                        .fontWeight(.bold)
                        .foregroundStyle(isSelected ? accentColor : .white)
                        .frame(maxWidth: .infinity)
                        .frame(height: 48)
                        .background(
                            RoundedRectangle(cornerRadius: AppTheme.cornerRadiusSmall)
                                .fill(isSelected ? AnyShapeStyle(accentColor.opacity(0.12)) : AnyShapeStyle(accentColor.gradient))
                        )
                }
            }
            .padding(20)
            .background(
                ZStack {
                    RoundedRectangle(cornerRadius: AppTheme.cornerRadiusLarge)
                        .fill(Color.onboardingCard)
                        .shadow(color: .black.opacity(isSelected ? 0.2 : 0.08), radius: isSelected ? 20 : 10, y: isSelected ? 12 : 4)
                    
                    if isSelected {
                        RoundedRectangle(cornerRadius: AppTheme.cornerRadiusLarge)
                            .stroke(accentColor.opacity(0.5), lineWidth: 2)
                            .blur(radius: 4)
                        
                        GlowEffect(color: accentColor)
                    }
                }
            )
            .scaleEffect(isSelected ? 1.05 : 1.0)
            .rotation3DEffect(
                .degrees(Double(-parallax / 5)),
                axis: (x: 0, y: 1, z: 0)
            )
            .animation(.spring(response: 0.4, dampingFraction: 0.7), value: isSelected)
        }
        .frame(width: 290, height: 420)
        .accessibilityLabel("\(plan.label) meal plan")
        .accessibilityValue(isSelected ? "Selected" : "")
    }

    private func iconForSource(_ source: MealSource) -> String {
        switch source {
        case .batchCook: return "flame.fill"
        case .reuseLeftover: return "arrow.uturn.left"
        case .noPrep: return "hand.raised.fill"
        case .readyToHeat: return "microwave.fill"
        }
    }
}

struct GlowEffect: View {
    let color: Color
    @State private var opacity: Double = 0.3

    var body: some View {
        RoundedRectangle(cornerRadius: AppTheme.cornerRadiusLarge)
            .stroke(color, lineWidth: 4)
            .blur(radius: 12)
            .opacity(opacity)
            .onAppear {
                withAnimation(.easeInOut(duration: 2.0).repeatForever(autoreverses: true)) {
                    opacity = 0.6
                }
            }
    }
}

struct StatBadge: View {
    let icon: String
    let value: String
    let label: String

    var body: some View {
        VStack(spacing: 4) {
            HStack(spacing: 4) {
                Image(systemName: icon)
                    .font(.system(size: 11, weight: .bold))
                Text(value)
                    .font(.system(.caption, design: .rounded))
                    .fontWeight(.bold)
            }
            .foregroundStyle(Color.onboardingText)

            Text(label.uppercased())
                .font(.system(size: 9, weight: .black, design: .rounded))
                .foregroundStyle(.tertiary)
                .tracking(0.5)
        }
    }
}

// MARK: - Plan Detail Sheet

struct PlanDetailSheet: View {
    let plan: MealPlan
    let isSelected: Bool
    let onChoose: () -> Void

    @Environment(\.dismiss) private var dismiss

    // Group meals by day
    private var mealsByDay: [(day: String, meals: [PlannedMeal])] {
        let grouped = Dictionary(grouping: plan.meals, by: \.day)
        let dayOrder = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
        return dayOrder.compactMap { day in
            guard let meals = grouped[day] else { return nil }
            return (day: day, meals: meals)
        }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    // Header
                    VStack(alignment: .leading, spacing: 6) {
                        Text(plan.label)
                            .font(.title2.weight(.bold))
                            .foregroundStyle(Color.onboardingText)

                        Text(plan.strategy)
                            .font(.body)
                            .foregroundStyle(.secondary)
                    }
                    .padding(.horizontal, 20)

                    // Stats
                    HStack(spacing: 0) {
                        DetailStat(value: "\(String(format: "%.1f", plan.estimatedPrepHours))h", label: "Total Prep", icon: "clock.fill")
                        DetailStat(value: "$\(Int(plan.estimatedCost))", label: "Estimated Cost", icon: "dollarsign.circle.fill")
                        DetailStat(value: "\(plan.batchCookCount)", label: "Cook Sessions", icon: "flame.fill")
                        DetailStat(value: "\(plan.noPrepCount)", label: "No-prep Meals", icon: "hand.raised.fill")
                    }
                    .padding(.vertical, 14)
                    .background(
                        RoundedRectangle(cornerRadius: 14)
                            .fill(Color.onboardingCard)
                            .shadow(color: .black.opacity(0.04), radius: 6, y: 2)
                    )
                    .padding(.horizontal, 20)

                    // Meals by day
                    ForEach(mealsByDay, id: \.day) { dayGroup in
                        VStack(alignment: .leading, spacing: 10) {
                            Text(dayGroup.day)
                                .font(.headline)
                                .foregroundStyle(Color.onboardingText)
                                .padding(.horizontal, 20)

                            ForEach(dayGroup.meals) { meal in
                                MealRow(meal: meal)
                                    .padding(.horizontal, 20)
                            }
                        }
                    }

                    Spacer(minLength: 80)
                }
                .padding(.top, 16)
            }
            .background(Color.onboardingBackground)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Done") { dismiss() }
                        .foregroundStyle(Color.onboardingAccent)
                }
            }
            .safeAreaInset(edge: .bottom) {
                VStack(spacing: 0) {
                    Divider()
                    Button(action: onChoose) {
                        Text(isSelected ? "Selected" : "Choose This Plan")
                            .font(.headline)
                            .foregroundStyle(.white)
                            .frame(maxWidth: .infinity)
                            .frame(height: 56)
                            .background(
                                RoundedRectangle(cornerRadius: 16)
                                    .fill(Color.onboardingAccent)
                            )
                    }
                    .padding(.horizontal, 20)
                    .padding(.vertical, 12)
                }
                .background(.ultraThinMaterial)
            }
        }
    }
}

struct DetailStat: View {
    let value: String
    let label: String
    let icon: String

    var body: some View {
        VStack(spacing: 4) {
            Image(systemName: icon)
                .font(.system(size: 14))
                .foregroundStyle(Color.onboardingAccent)
            Text(value)
                .font(.subheadline.weight(.bold))
                .foregroundStyle(Color.onboardingText)
            Text(label)
                .font(.system(size: 10))
                .foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity)
    }
}

struct MealRow: View {
    let meal: PlannedMeal

    var body: some View {
        HStack(spacing: 12) {
            // Source indicator
            ZStack {
                Circle()
                    .fill(colorForSource(meal.source).opacity(0.12))
                    .frame(width: 36, height: 36)

                Image(systemName: iconForSource(meal.source))
                    .font(.system(size: 14))
                    .foregroundStyle(colorForSource(meal.source))
            }

            VStack(alignment: .leading, spacing: 2) {
                Text(meal.name)
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(Color.onboardingText)

                HStack(spacing: 8) {
                    Text(meal.slot)
                        .font(.caption)
                        .foregroundStyle(.secondary)

                    if meal.prepMinutes > 0 {
                        Text("\(meal.prepMinutes) min prep")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                }
            }

            Spacer()

            Text("\(meal.calories) cal")
                .font(.caption.weight(.medium))
                .foregroundStyle(Color.onboardingAccent)
                .padding(.horizontal, 8)
                .padding(.vertical, 4)
                .background(
                    Capsule()
                        .fill(Color.onboardingAccentLight)
                )
        }
        .padding(12)
        .background(
            RoundedRectangle(cornerRadius: 12)
                .fill(Color.onboardingCard)
                .shadow(color: .black.opacity(0.03), radius: 4, y: 1)
        )
    }

    private func iconForSource(_ source: MealSource) -> String {
        switch source {
        case .batchCook: return "flame.fill"
        case .reuseLeftover: return "arrow.uturn.left"
        case .noPrep: return "hand.raised.fill"
        case .readyToHeat: return "microwave.fill"
        }
    }

    private func colorForSource(_ source: MealSource) -> Color {
        switch source {
        case .batchCook: return .orange
        case .reuseLeftover: return Color.onboardingAccent
        case .noPrep: return .blue
        case .readyToHeat: return .purple
        }
    }
}

#Preview {
    PlanPreviewView(state: OnboardingState())
        .background(Color.onboardingBackground)
}
