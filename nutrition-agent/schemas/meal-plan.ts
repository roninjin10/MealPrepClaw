import { z } from "zod";

export const daySlot = z.enum(["breakfast", "lunch", "dinner", "snack"]);

export const plannedMealSchema = z.object({
  slot: daySlot,
  day: z.string(),
  meal_id: z.string(),
  meal_name: z.string(),
  source: z.enum(["batch_cook", "reuse_leftover", "no_prep", "ready_to_heat"]),
  calories: z.number(),
  servings_p1: z.number(),
  servings_p2: z.number(),
});

export const weeklyMealPlanSchema = z.object({
  plan_id: z.string(),
  label: z.string(),
  strategy: z.enum(["low_effort", "balanced", "healthiest"]),
  week_start: z.string().date(),
  meals: z.array(plannedMealSchema),
  total_calories_p1: z.number(),
  total_calories_p2: z.number(),
  target_calories_p1: z.number(),
  target_calories_p2: z.number(),
  calorie_adherence_p1: z.number(),
  calorie_adherence_p2: z.number(),
  ingredient_utilization: z.number().min(0).max(1),
  estimated_prep_hours: z.number(),
  estimated_cost: z.number(),
  batch_cook_count: z.number(),
  no_prep_count: z.number(),
  waste_risk_score: z.number().min(0).max(1),
});

export const planComparisonSchema = z.object({
  plans: z.array(weeklyMealPlanSchema),
  recommendation: z.string(),
  narrowing_questions: z.array(z.string()).max(3),
});

export type WeeklyMealPlan = z.infer<typeof weeklyMealPlanSchema>;
export type PlanComparison = z.infer<typeof planComparisonSchema>;
