import { z } from "zod";

export const ingredientSchema = z.object({
  name: z.string(),
  qty: z.number(),
  unit: z.string(),
  category: z.string().optional(),
  perishability_days: z.number().optional(),
});

export const batchMealSchema = z.object({
  id: z.string(),
  name: z.string(),
  ingredients: z.array(ingredientSchema),
  yields_servings: z.number(),
  leftover_components: z.array(z.string()),
  prep_time_minutes: z.number(),
  calories_per_serving: z.number(),
  macros_per_serving: z.object({
    protein_g: z.number(),
    carbs_g: z.number(),
    fat_g: z.number(),
  }),
  tags: z.array(z.string()).optional(),
});

export const reuseMealSchema = z.object({
  id: z.string(),
  name: z.string(),
  requires: z.array(z.string()),
  additional_ingredients: z.array(ingredientSchema),
  prep_time_minutes: z.number(),
  calories_per_serving: z.number(),
  macros_per_serving: z.object({
    protein_g: z.number(),
    carbs_g: z.number(),
    fat_g: z.number(),
  }),
});

export const noPrepItemSchema = z.object({
  name: z.string(),
  category: z.enum(["ready_to_eat", "ready_to_heat", "snack", "breakfast"]),
  calories_per_serving: z.number(),
  servings: z.number(),
  typical_price: z.number().optional(),
});

export const recipeGraphSchema = z.object({
  batch_meals: z.array(batchMealSchema),
  reuse_meals: z.array(reuseMealSchema),
  no_prep_buffer: z.array(noPrepItemSchema),
});

export type RecipeGraph = z.infer<typeof recipeGraphSchema>;
export type BatchMeal = z.infer<typeof batchMealSchema>;
export type ReuseMeal = z.infer<typeof reuseMealSchema>;
