import { z } from "zod";

export const foodItemEstimate = z.object({
  name: z.string(),
  portion_description: z.string(),
  calories: z.number(),
  protein_g: z.number(),
  carbs_g: z.number(),
  fat_g: z.number(),
  confidence: z.number().min(0).max(1),
  usda_match: z.string().optional(),
});

export const mealEstimateSchema = z.object({
  image_ref: z.string(),
  person_id: z.string(),
  timestamp: z.string().datetime(),
  is_food: z.boolean(),
  /** Whether this food came from our grocery order or is external (restaurant, event, gift, etc.) */
  source: z.enum(["home_inventory", "restaurant", "event", "takeout", "other"]),
  /** Only deduct from pantry when source is "home_inventory" */
  deduct_from_pantry: z.boolean(),
  /** Restaurant name when the agent identifies the source */
  restaurant_name: z.string().optional(),
  /** Specific menu item from a restaurant */
  menu_item: z.string().optional(),
  /** Branded/packaged product name if identified */
  branded_product_name: z.string().optional(),
  items: z.array(foodItemEstimate),
  total_calories: z.number(),
  total_protein_g: z.number(),
  total_carbs_g: z.number(),
  total_fat_g: z.number(),
  overall_confidence: z.number().min(0).max(1),
  /** Where nutrition data was sourced from */
  nutrition_sources: z.array(z.enum([
    "usda_foundation",
    "usda_branded",
    "restaurant_menu",
    "product_label",
    "vision_estimate",
  ])),
  clarification_needed: z.boolean(),
  clarification_question: z.string().optional(),
});

export const clarificationResponseSchema = z.object({
  image_ref: z.string(),
  answer: z.string(),
  revised_estimate: z.object({
    total_calories: z.number(),
    total_protein_g: z.number(),
    total_carbs_g: z.number(),
    total_fat_g: z.number(),
    confidence: z.number().min(0).max(1),
  }),
});

export type MealEstimate = z.infer<typeof mealEstimateSchema>;
export type FoodItemEstimate = z.infer<typeof foodItemEstimate>;
