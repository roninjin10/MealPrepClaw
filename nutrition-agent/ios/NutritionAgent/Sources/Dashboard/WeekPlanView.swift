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
                    VStack(spacing: 20) {
                        ForEach(MockDataService.mealSlots, id: \.self) { slot in
                            let slotMeals = mealsForSelectedDay.filter { $0.slot == slot }
                            if !slotMeals.isEmpty {
                                mealSlotSection(slot: slot, meals: slotMeals)
                            }
                        }
                    }
                    .padding(.horizontal)
                    .padding(.top, 16)
                    .padding(.bottom, 24)
                }
            }
            .navigationTitle("Week Plan")
            .background(Color(.systemGroupedBackground))
        }
    }

    // MARK: - Day Selector

    private var daySelector: some View {
        ScrollViewReader { proxy in
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(0..<7, id: \.self) { index in
                        let isSelected = index == selectedDayIndex
                        let dayAbbrev = MockDataService.shortDays[index]
                        let isToday = index == 0 // Mock: Monday is "today"

                        Button {
                            withAnimation(.easeInOut(duration: 0.2)) {
                                selectedDayIndex = index
                            }
                        } label: {
                            VStack(spacing: 4) {
                                Text(dayAbbrev)
                                    .font(.caption)
                                    .fontWeight(isSelected ? .bold : .medium)

                                if isToday {
                                    Circle()
                                        .fill(isSelected ? .white : .orange)
                                        .frame(width: 5, height: 5)
                                } else {
                                    Circle()
                                        .fill(.clear)
                                        .frame(width: 5, height: 5)
                                }
                            }
                            .frame(width: 48, height: 52)
                            .background(isSelected ? Color.orange : Color(.tertiarySystemGroupedBackground))
                            .foregroundStyle(isSelected ? .white : .primary)
                            .clipShape(RoundedRectangle(cornerRadius: 12))
                        }
                        .id(index)
                    }
                }
                .padding(.horizontal)
                .padding(.vertical, 12)
            }
            .background(Color(.secondarySystemGroupedBackground))
            .onAppear {
                proxy.scrollTo(selectedDayIndex, anchor: .center)
            }
        }
    }

    // MARK: - Meal Slot Section

    private func mealSlotSection(slot: String, meals: [PlannedMeal]) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Image(systemName: slotIcon(slot))
                    .foregroundStyle(slotColor(slot))
                Text(slot)
                    .font(.subheadline)
                    .fontWeight(.semibold)
                    .foregroundStyle(.secondary)
            }

            ForEach(meals) { meal in
                NavigationLink {
                    MealDetailPlaceholder(meal: meal)
                } label: {
                    weekMealRow(meal)
                }
                .buttonStyle(.plain)
            }
        }
    }

    private func weekMealRow(_ meal: PlannedMeal) -> some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 6) {
                Text(meal.name)
                    .font(.body)
                    .fontWeight(.semibold)
                    .lineLimit(1)

                HStack(spacing: 8) {
                    SourceBadge(source: meal.source)

                    if meal.prepMinutes > 0 {
                        HStack(spacing: 2) {
                            Image(systemName: "clock")
                                .font(.system(size: 10))
                            Text("\(meal.prepMinutes) min")
                                .font(.caption2)
                        }
                        .foregroundStyle(.secondary)
                    }
                }
            }

            Spacer()

            VStack(alignment: .trailing, spacing: 2) {
                Text("\(meal.calories)")
                    .font(.subheadline)
                    .fontWeight(.medium)
                Text("cal")
                    .font(.caption2)
                    .foregroundStyle(.tertiary)
            }
            .foregroundStyle(.secondary)

            Image(systemName: "chevron.right")
                .font(.caption)
                .foregroundStyle(.quaternary)
        }
        .padding(14)
        .background(Color(.secondarySystemGroupedBackground))
        .clipShape(RoundedRectangle(cornerRadius: 12))
    }

    // MARK: - Helpers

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
