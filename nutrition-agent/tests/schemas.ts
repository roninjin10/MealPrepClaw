/**
 * Duplicated Zod schemas from .smithers/components/*.tsx for testing purposes.
 *
 * These schemas are extracted here to avoid importing the component files,
 * which depend on the smithers-orchestrator JSX runtime. In CI, a schema-drift
 * test should compare these against the source definitions.
 */

import { z } from "zod";

// ---------------------------------------------------------------------------
// From: .smithers/components/HealthCollection.tsx
// ---------------------------------------------------------------------------

export const healthSummarySchema = z.object({
  person_id: z.string(),
  avg_active_kcal: z.number(),
  avg_basal_kcal: z.number(),
  avg_total_kcal: z.number(),
  avg_steps: z.number(),
  avg_exercise_minutes: z.number(),
  workout_count: z.number(),
  weight_trend_kg: z.number().optional(),
});

export const healthCollectionOutputSchema = z.object({
  summaries: z.array(healthSummarySchema),
});

// ---------------------------------------------------------------------------
// From: .smithers/components/PantryTracker.tsx
// ---------------------------------------------------------------------------

const pantryItemSchema = z.object({
  name: z.string(),
  quantity: z.string(),
  unit: z.string(),
  category: z.string(),
  expiry_date: z.string().optional(),
  days_until_expiry: z.number().optional(),
});

export const pantryTrackerOutputSchema = z.object({
  items: z.array(pantryItemSchema),
  expired_items: z.array(
    pantryItemSchema.extend({
      expired_since: z.string(),
    })
  ),
  low_stock_items: z.array(
    pantryItemSchema.extend({
      restock_suggested: z.boolean(),
    })
  ),
  leftover_status: z.object({
    has_leftovers: z.boolean(),
    leftover_items: z.array(
      z.object({
        name: z.string(),
        quantity: z.string(),
        prepared_date: z.string().optional(),
        use_by: z.string().optional(),
      })
    ),
  }),
});

// ---------------------------------------------------------------------------
// From: .smithers/components/CalorieEstimator.tsx
// ---------------------------------------------------------------------------

const sourceEnum = z.enum(["home_inventory", "restaurant", "event", "takeout"]);

export const visionAnalysisSchema = z.object({
  items: z.array(
    z.object({
      name: z.string(),
      estimated_quantity: z.string(),
      confidence: z.number(),
    })
  ),
  source: sourceEnum,
  overall_confidence: z.number(),
  clarifying_question: z.string().optional(),
});

export const nutritionLookupSchema = z.object({
  items: z.array(
    z.object({
      name: z.string(),
      quantity: z.string(),
      calories: z.number(),
      protein_g: z.number(),
      carbs_g: z.number(),
      fat_g: z.number(),
    })
  ),
  total_calories: z.number(),
  total_protein_g: z.number(),
  total_carbs_g: z.number(),
  total_fat_g: z.number(),
});

export const clarificationSchema = z.object({
  question: z.string(),
  answer: z.string(),
  revised_items: z.array(
    z.object({
      name: z.string(),
      estimated_quantity: z.string(),
      confidence: z.number(),
    })
  ),
});

export const calorieEstimateSchema = z.object({
  person_id: z.string(),
  image_ref: z.string(),
  source: sourceEnum,
  deduct_from_pantry: z.boolean(),
  items: z.array(
    z.object({
      name: z.string(),
      quantity: z.string(),
      calories: z.number(),
      protein_g: z.number(),
      carbs_g: z.number(),
      fat_g: z.number(),
    })
  ),
  total_calories: z.number(),
  total_protein_g: z.number(),
  total_carbs_g: z.number(),
  total_fat_g: z.number(),
  confidence: z.number(),
});

export const calorieEstimatorOutputSchema = calorieEstimateSchema;

// ---------------------------------------------------------------------------
// From: .smithers/components/PlanGenerator.tsx
// ---------------------------------------------------------------------------

const mealSchema = z.object({
  meal_type: z.enum(["breakfast", "lunch", "dinner", "snack"]),
  name: z.string(),
  ingredients: z.array(
    z.object({
      name: z.string(),
      quantity: z.string(),
      from_pantry: z.boolean(),
    })
  ),
  estimated_calories: z.number(),
  estimated_protein_g: z.number(),
  estimated_carbs_g: z.number(),
  estimated_fat_g: z.number(),
  prep_time_minutes: z.number(),
  recipe_id: z.string().optional(),
});

const planSchema = z.object({
  plan_type: z.enum(["low_effort", "balanced", "healthiest"]),
  label: z.string(),
  meals: z.array(mealSchema),
  total_calories: z.number(),
  total_protein_g: z.number(),
  total_carbs_g: z.number(),
  total_fat_g: z.number(),
  grocery_items_needed: z.array(
    z.object({
      name: z.string(),
      quantity: z.string(),
      estimated_cost: z.number().optional(),
    })
  ),
  estimated_total_cost: z.number().optional(),
  effort_score: z.number(),
});

export const planGeneratorOutputSchema = z.object({
  plans: z.array(planSchema).length(3),
  recommendation: z.string(),
  narrowing_questions: z.array(z.string()).max(3),
});

// ---------------------------------------------------------------------------
// From: .smithers/components/CartBuilder.tsx
// ---------------------------------------------------------------------------

export const cartSchema = z.object({
  items: z.array(
    z.object({
      name: z.string(),
      quantity: z.string(),
      category: z.string(),
      estimated_price: z.number().optional(),
      instacart_product_id: z.string().optional(),
      matched_confidence: z.number().optional(),
      substitutes: z.array(z.string()).optional(),
      notes: z.string().optional(),
    })
  ),
  estimated_total: z.number(),
  store_preference: z.string().optional(),
});

export const windowReservationSchema = z.object({
  retailer_name: z.string(),
  retailer_id: z.string().optional(),
  instacart_link: z.string().optional(),
  confirmed: z.boolean(),
  status: z.enum(["draft", "link_generated", "user_checkout_started", "placed", "delivered"]).optional(),
});

export const cartBuilderOutputSchema = z.object({
  cart: cartSchema,
  window: windowReservationSchema,
});

// ---------------------------------------------------------------------------
// From: .smithers/workflows/weekly-cycle.tsx (workflow-level schemas)
// ---------------------------------------------------------------------------

export const computeTargetsSchema = z.object({
  persons: z.array(
    z.object({
      person_id: z.string(),
      daily_calories: z.number(),
      protein_g: z.number(),
      carbs_g: z.number(),
      fat_g: z.number(),
      fiber_g: z.number(),
      notes: z.string().optional(),
    })
  ),
  week_summary: z.string(),
});

export const narrowingSchema = z.object({
  selected_plan_index: z.number(),
  modifications: z.array(z.string()).optional(),
  notes: z.string().optional(),
});

export const checkoutSchema = z.object({
  confirmed: z.boolean(),
  delivery_window: z.string().optional(),
  substitution_preference: z
    .enum(["allow", "deny", "ask"])
    .optional()
    .default("ask"),
});

export const rememberSchema = z.object({
  memories_updated: z.array(z.string()),
  feedback_incorporated: z.boolean(),
});

// ---------------------------------------------------------------------------
// From: .smithers/workflows/midweek-check.tsx
// ---------------------------------------------------------------------------

export const assessmentSchema = z.object({
  status: z.enum(["on_track", "warning", "critical"]),
  pantry_gaps: z.array(
    z.object({
      item: z.string(),
      planned_need: z.number(),
      remaining: z.number(),
      unit: z.string(),
    })
  ),
  spoilage_risks: z.array(
    z.object({
      item: z.string(),
      expires_by: z.string(),
      action: z.string(),
    })
  ),
  calorie_projection: z.object({
    target_remaining: z.number(),
    estimated_remaining: z.number(),
    deficit: z.number(),
  }),
  summary: z.string(),
});

export const onTrackSchema = z.object({
  logged: z.boolean(),
  message: z.string(),
});
