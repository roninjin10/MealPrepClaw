import SwiftUI

struct WeekPlanView: View {
    @State private var dataService = MockDataService.shared
    @State private var selectedDayIndex = 0 // Monday default

    private var selectedDay: String {
        MockDataService.daysOfWeek[selectedDayIndex]
    }

    private var mealsForSelectedDay: [PlannedMeal] {
        dataService.mealsForDay(selectedDay)
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                // Day selector
                daySelector

                // Meals list
                ScrollView {
                    VStack(spacing: 24) {
                        let slotsWithMeals = MockDataService.mealSlots.filter { slot in
                            !mealsForSelectedDay.filter { $0.slot == slot }.isEmpty
                        }
                        
                        if slotsWithMeals.isEmpty {
                            EmptyStateView(
                                icon: "calendar.badge.minus",
                                title: "No meals for \(selectedDay)",
                                message: "You haven't planned any meals for this day yet."
                            )
                            .padding(.top, 20)
                            .transition(.opacity.combined(with: .scale(0.95)))
                        } else {
                            ForEach(slotsWithMeals, id: \.self) { slot in
                                let slotMeals = mealsForSelectedDay.filter { $0.slot == slot }
                                mealSlotSection(slot: slot, meals: slotMeals)
                                    .transition(.move(edge: .bottom).combined(with: .opacity))
                            }
                        }
                    }
                    .padding(.horizontal)
                    .padding(.top, 20)
                    .padding(.bottom, 32)
                }
                .animation(.spring(response: 0.4, dampingFraction: 0.8), value: selectedDayIndex)
            }
            .navigationTitle("Week Plan")
            .background(Color(.systemGroupedBackground))
        }
    }

    // MARK: - Day Selector

    private var daySelector: some View {
        ScrollViewReader { proxy in
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 10) {
                    ForEach(0..<7, id: \.self) { index in
                        let isSelected = index == selectedDayIndex
                        let dayAbbrev = MockDataService.shortDays[index]
                        let isToday = index == 0 // Mock: Monday is "today"

                        Button {
                            Haptics.selection()
                            withAnimation(.spring(response: 0.4, dampingFraction: 0.8)) {
                                selectedDayIndex = index
                            }
                        } label: {
                            VStack(spacing: 6) {
                                Text(dayAbbrev)
                                    .font(.system(.caption, design: .rounded))
                                    .fontWeight(isSelected ? .bold : .semibold)
                                    .foregroundStyle(isSelected ? .white : .secondary)

                                // Heat map dot
                                Circle()
                                    .fill(calorieStatusColor(index))
                                    .frame(width: 8, height: 8)
                                    .overlay(
                                        Circle()
                                            .stroke(.white, lineWidth: isSelected ? 1.5 : 0)
                                    )
                                    .shadow(color: calorieStatusColor(index).opacity(0.3), radius: 2, y: 1)
                            }
                            .frame(width: 52, height: 64)
                            .background(
                                isSelected 
                                    ? Color.onboardingAccent.gradient 
                                    : Color(.secondarySystemGroupedBackground).gradient
                            )
                            .clipShape(RoundedRectangle(cornerRadius: AppTheme.cornerRadiusSmall))
                            .shadow(color: isSelected ? Color.onboardingAccent.opacity(0.2) : .clear, radius: 4, y: 2)
                            .scaleEffect(isSelected ? 1.08 : 1.0)
                        }
                        .id(index)
                        .accessibilityLabel("\(MockDataService.daysOfWeek[index])")
                        .accessibilityAddTraits(isSelected ? .isSelected : [])
                    }
                }
                .padding(.horizontal)
                .padding(.vertical, 16)
            }
            .background(Color(.secondarySystemGroupedBackground))
            .onAppear {
                proxy.scrollTo(selectedDayIndex, anchor: .center)
            }
            .onChange(of: selectedDayIndex) { _, newValue in
                withAnimation {
                    proxy.scrollTo(newValue, anchor: .center)
                }
            }
        }
    }

    // MARK: - Meal Slot Section

    private func mealSlotSection(slot: String, meals: [PlannedMeal]) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 8) {
                Image(systemName: slotIcon(slot))
                    .font(.subheadline)
                    .foregroundStyle(slotColor(slot))
                Text(slot.uppercased())
                    .font(.system(.caption, design: .rounded))
                    .fontWeight(.bold)
                    .tracking(0.5)
                    .foregroundStyle(.secondary)
            }
            .padding(.leading, 4)

            ForEach(meals) { meal in
                NavigationLink {
                    MealDetailView(meal: meal)
                } label: {
                    weekMealRow(meal)
                }
                .buttonStyle(MealCardButtonStyle())
            }
        }
    }

    private func weekMealRow(_ meal: PlannedMeal) -> some View {
        HStack(spacing: 14) {
            VStack(alignment: .leading, spacing: 6) {
                Text(meal.name)
                    .font(.system(.body, design: .rounded))
                    .fontWeight(.semibold)
                    .lineLimit(1)

                HStack(spacing: 8) {
                    SourceBadge(source: meal.source)

                    if meal.prepMinutes > 0 {
                        HStack(spacing: 3) {
                            Image(systemName: "clock")
                                .font(.system(size: 10, weight: .bold))
                            Text("\(meal.prepMinutes)m")
                                .font(.caption2.weight(.bold))
                        }
                        .foregroundStyle(.secondary)
                    }
                }
            }

            Spacer()

            VStack(alignment: .trailing, spacing: 0) {
                Text("\(meal.calories)")
                    .font(.subheadline)
                    .fontWeight(.bold)
                    .foregroundStyle(.primary)
                Text("cal")
                    .font(.system(size: 10))
                    .fontWeight(.bold)
                    .foregroundStyle(.tertiary)
                    .textCase(.uppercase)
            }

            Image(systemName: "chevron.right")
                .font(.system(size: 12, weight: .bold))
                .foregroundStyle(.quaternary)
        }
        .padding(16)
        .background(Color(.secondarySystemGroupedBackground))
        .clipShape(RoundedRectangle(cornerRadius: AppTheme.cornerRadiusMedium))
        .shadow(color: .black.opacity(AppTheme.shadowOpacity), radius: AppTheme.shadowRadius, y: 2)
    }

    // MARK: - Helpers

    private func calorieStatusColor(_ index: Int) -> Color {
        // Mock statuses for heat map
        let statuses: [Color] = [.green, .green, .yellow, .green, .red, .yellow, .green]
        return statuses[index % statuses.count]
    }

    private func slotIcon(_ slot: String) -> String {
        switch slot {
        case "Breakfast": "sun.horizon.fill"
        case "Lunch": "sun.max.fill"
        case "Dinner": "moon.stars.fill"
        case "Snack": "leaf.fill"
        default: "fork.knife"
        }
    }

    private func slotColor(_ slot: String) -> Color {
        switch slot {
        case "Breakfast": .orange
        case "Lunch": .yellow
        case "Dinner": .indigo
        case "Snack": .green
        default: .gray
        }
    }
}

#Preview {
    WeekPlanView()
}
