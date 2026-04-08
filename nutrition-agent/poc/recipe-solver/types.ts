/** Shared types for the recipe-solver POC. */

// ---------------------------------------------------------------------------
// Recipe graph (loaded from seed-graph.json)
// ---------------------------------------------------------------------------

export interface Ingredient {
  name: string;
  qty: number;
  unit: string;
  category: string;
}

export interface Macros {
  protein_g: number;
  carbs_g: number;
  fat_g: number;
}

export interface BatchMeal {
  id: string;
  name: string;
  ingredients: Ingredient[];
  yields_servings: number;
  leftover_components: string[];
  prep_time_minutes: number;
  calories_per_serving: number;
  macros_per_serving: Macros;
  tags: string[];
}

export interface ReuseMeal {
  id: string;
  name: string;
  requires: string[];
  additional_ingredients: Ingredient[];
  prep_time_minutes: number;
  calories_per_serving: number;
  macros_per_serving: Macros;
}

export interface NoPrepItem {
  name: string;
  category: string;
  calories_per_serving: number;
  servings: number;
  typical_price: number;
}

export interface RecipeGraph {
  batch_meals: BatchMeal[];
  reuse_meals: ReuseMeal[];
  no_prep_buffer: NoPrepItem[];
}

// ---------------------------------------------------------------------------
// Solver input / output
// ---------------------------------------------------------------------------

/** Map of person id -> daily calorie target. */
export type CalorieTargets = Record<string, number>;

export interface SolverInput {
  graph: RecipeGraph;
  calorieTargets: CalorieTargets;
  budgetCap: number;
  days: number;
}

export interface PlannedMeal {
  day: number;
  slot: "breakfast" | "lunch" | "dinner" | "snack";
  type: "batch" | "reuse" | "no_prep";
  recipeId: string;
  name: string;
  caloriesPerServing: number;
  servings: number;
  prepMinutes: number;
  /** Only present for reuse meals. */
  requiresComponents?: string[];
}

export interface MealPlan {
  days: number;
  meals: PlannedMeal[];
  ingredients: Ingredient[];
  estimatedCost: number;
  caloriesPerPerson: Record<string, number>;
  batchMealIds: string[];
  reuseMealIds: string[];
  noPrepItems: string[];
}

// ---------------------------------------------------------------------------
// Scorer output
// ---------------------------------------------------------------------------

export interface PlanScore {
  calorie_adherence_p1: number;
  calorie_adherence_p2: number;
  ingredient_utilization: number;
  waste_risk: number;
  total_prep_hours: number;
  estimated_cost: number;
}
