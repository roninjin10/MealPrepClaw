/**
 * Mock implementations of health.* MCP tools.
 * Deterministic: same person_id always yields the same output.
 */

const weeklySummaries: Record<string, WeeklySummary> = {
  "person-1": {
    person_id: "person-1",
    avg_active_kcal: 420,
    avg_basal_kcal: 1650,
    avg_total_kcal: 2070,
    avg_steps: 8500,
    avg_exercise_minutes: 42,
    workout_count: 4,
    weight_trend_kg: -0.3,
  },
  "person-2": {
    person_id: "person-2",
    avg_active_kcal: 310,
    avg_basal_kcal: 1400,
    avg_total_kcal: 1710,
    avg_steps: 6200,
    avg_exercise_minutes: 25,
    workout_count: 2,
    weight_trend_kg: 0.1,
  },
};

export interface WeeklySummary {
  person_id: string;
  avg_active_kcal: number;
  avg_basal_kcal: number;
  avg_total_kcal: number;
  avg_steps: number;
  avg_exercise_minutes: number;
  workout_count: number;
  weight_trend_kg?: number;
}

export interface HealthToolRegistry {
  "health.get_weekly_summary": (params: { person_id: string }) => WeeklySummary;
}

export const mockHealthTools: HealthToolRegistry = {
  "health.get_weekly_summary": ({ person_id }: { person_id: string }): WeeklySummary => {
    const summary = weeklySummaries[person_id];
    if (!summary) {
      throw new Error(
        `health.get_weekly_summary: unknown person_id "${person_id}". ` +
        `Known IDs: ${Object.keys(weeklySummaries).join(", ")}`,
      );
    }
    return { ...summary };
  },
};

/**
 * Direct access to fixture data for assertions.
 */
export { weeklySummaries };
