import { z } from "zod";

export const workoutSchema = z.object({
  type: z.string().min(1),
  duration_minutes: z.number().nonnegative(),
  calories_burned: z.number().nonnegative().optional(),
});

export const dailyHealthSchema = z.object({
  person_id: z.string().min(1),
  date: z.string().date(),
  active_kcal: z.number().nonnegative(),
  basal_kcal: z.number().nonnegative(),
  steps: z.number().int().nonnegative(),
  exercise_minutes: z.number().nonnegative(),
  weight_kg: z.number().positive().optional(),
  workouts: z.array(workoutSchema).default([]),
});

export type DailyHealth = z.infer<typeof dailyHealthSchema>;
