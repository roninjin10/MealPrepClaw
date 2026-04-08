import { z } from "zod";

export const workoutSchema = z.object({
  type: z.string(),
  minutes: z.number(),
  estimated_kcal: z.number(),
});

export const dailyHealthSchema = z.object({
  person_id: z.string(),
  date: z.string().date(),
  active_kcal: z.number(),
  basal_kcal: z.number(),
  steps: z.number(),
  exercise_minutes: z.number(),
  workouts: z.array(workoutSchema),
  weight_kg: z.number().optional(),
});

export const weeklyHealthSummarySchema = z.object({
  person_id: z.string(),
  period_start: z.string().date(),
  period_end: z.string().date(),
  avg_active_kcal: z.number(),
  avg_basal_kcal: z.number(),
  avg_total_kcal: z.number(),
  avg_steps: z.number(),
  avg_exercise_minutes: z.number(),
  workout_count: z.number(),
  weight_trend_kg: z.number().optional(),
  days: z.array(dailyHealthSchema),
});

export type DailyHealth = z.infer<typeof dailyHealthSchema>;
export type WeeklyHealthSummary = z.infer<typeof weeklyHealthSummarySchema>;
