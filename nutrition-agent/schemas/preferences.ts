import { z } from "zod";

export const confidenceLevel = z.enum(["explicit", "inferred", "tentative"]);

export const learnedPreference = z.object({
  value: z.unknown(),
  confidence: z.number().min(0).max(1),
  source: confidenceLevel,
  updated_at: z.string().datetime(),
});

export const personProfileSchema = z.object({
  name: z.string(),
  calorie_goal: z.number(),
  macro_targets: z.object({
    protein_g: z.number(),
    carbs_g: z.number(),
    fat_g: z.number(),
  }),
  activity_level: z.enum(["sedentary", "light", "moderate", "active", "very_active"]),
});

export const hardConstraintsSchema = z.object({
  allergies: z.array(z.string()),
  forbidden_foods: z.array(z.string()),
  max_weekly_budget: z.number(),
  delivery_day: z.string(),
  delivery_window_preferences: z.array(z.string()),
});

export const softPreferencesSchema = z.object({
  cuisines: z.record(z.string(), z.number()),
  proteins: z.record(z.string(), z.number()),
  spice_tolerance: z.enum(["none", "mild", "medium", "hot"]),
  vegetable_bias: z.number().min(0).max(1),
  boredom_tolerance: z.number().min(0).max(1),
});

export const convenienceMixSchema = z.object({
  batch_cook_dinners: z.object({ min: z.number(), max: z.number() }),
  ready_to_eat_meals: z.object({ min: z.number(), max: z.number() }),
  ready_to_heat_meals: z.object({ min: z.number(), max: z.number() }),
  no_prep_snacks_daily: z.boolean(),
});

export const householdPreferencesSchema = z.object({
  hard_constraints: hardConstraintsSchema,
  soft_preferences: softPreferencesSchema,
  convenience_mix: convenienceMixSchema,
  learned_patterns: z.record(z.string(), learnedPreference),
  persons: z.object({
    p1: personProfileSchema,
    p2: personProfileSchema,
  }),
  autonomy_mode: z.enum(["suggest", "approve_checkout", "autopilot"]).default("approve_checkout"),
});

export type HouseholdPreferences = z.infer<typeof householdPreferencesSchema>;
export type PersonProfile = z.infer<typeof personProfileSchema>;
export type LearnedPreference = z.infer<typeof learnedPreference>;
