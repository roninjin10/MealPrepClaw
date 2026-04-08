/**
 * Recipe Solver — constraint-based meal plan generator.
 *
 * Graduates poc/recipe-solver/ into a proper library module that:
 *   - Uses Zod schemas from schemas/ for type safety
 *   - Accounts for current pantry state (avoids re-ordering items in stock)
 *   - Accounts for user preferences (scoring & hard constraint filtering)
 *   - Generates 3 strategy plans (low_effort, balanced, healthiest) in a single call
 *
 * Hard constraints:
 *   - Calories per person within +/-10% of target
 *   - >= 2 batch dinners
 *   - >= 4 no-prep meals
 *   - Every reuse meal's required leftover components come from a selected batch meal
 *   - Total estimated cost <= budget cap
 */

import type { RecipeGraph } from "../schemas/recipe-graph";
import type { PantryItem, PantryState } from "../schemas/pantry";
import type { WeeklyMealPlan, PlanComparison } from "../schemas/meal-plan";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface Ingredient {
  name: string;
  qty: number;
  unit: string;
  category?: string;
}

export interface CalorieTargets {
  p1: number;
  p2: number;
}

export type Strategy = "low_effort" | "balanced" | "healthiest";

export interface SolverInput {
  graph: RecipeGraph;
  calorieTargets: CalorieTargets;
  budgetCap: number;
  days: number;
  pantryState?: PantryState;
  preferences?: {
    allergies?: string[];
    forbiddenFoods?: string[];
    cuisineWeights?: Record<string, number>;
    proteinWeights?: Record<string, number>;
  };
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
  requiresComponents?: string[];
}

export interface MealPlan {
  days: number;
  strategy: Strategy;
  meals: PlannedMeal[];
  ingredients: Ingredient[];
  orderList: Ingredient[];
  estimatedCost: number;
  caloriesPerPerson: Record<string, number>;
  batchMealIds: string[];
  reuseMealIds: string[];
  noPrepItems: string[];
}

export interface ConstraintResult {
  passed: boolean;
  violations: string[];
}

export interface PlanScore {
  calorie_adherence_p1: number;
  calorie_adherence_p2: number;
  ingredient_utilization: number;
  waste_risk: number;
  total_prep_hours: number;
  estimated_cost: number;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Pick `n` random elements from an array (Fisher-Yates sample). */
function sample<T>(arr: readonly T[], n: number): T[] {
  const copy = [...arr];
  const result: T[] = [];
  for (let i = 0; i < Math.min(n, copy.length); i++) {
    const j = i + Math.floor(Math.random() * (copy.length - i));
    [copy[i], copy[j]] = [copy[j], copy[i]];
    result.push(copy[i]);
  }
  return result;
}

/** Rough per-ingredient price estimate (simple heuristic). */
function estimateIngredientCost(ingredient: Ingredient): number {
  const pricePerUnit: Record<string, number> = {
    protein: 5.0,
    produce: 2.0,
    canned: 1.5,
    condiment: 0.75,
    grain: 1.0,
    dairy: 2.5,
  };
  return (pricePerUnit[ingredient.category ?? "other"] ?? 2.0) * ingredient.qty;
}

/**
 * Given the full ingredient list and current pantry state, compute
 * the order list (only ingredients not already in the pantry).
 */
function computeOrderList(
  allIngredients: Ingredient[],
  pantryState?: PantryState,
): Ingredient[] {
  if (!pantryState || pantryState.items.length === 0) {
    return allIngredients;
  }

  const pantryMap = new Map<string, number>();
  for (const item of pantryState.items) {
    const key = item.item.toLowerCase();
    pantryMap.set(key, (pantryMap.get(key) ?? 0) + item.qty);
  }

  const orderList: Ingredient[] = [];
  for (const ing of allIngredients) {
    const key = ing.name.toLowerCase();
    const inStock = pantryMap.get(key) ?? 0;
    if (inStock >= ing.qty) {
      // Fully in stock, skip
      continue;
    }
    if (inStock > 0) {
      // Partially in stock, order the difference
      orderList.push({ ...ing, qty: ing.qty - inStock });
    } else {
      orderList.push(ing);
    }
  }
  return orderList;
}

/**
 * Filter the recipe graph to remove meals containing allergens or forbidden foods.
 */
function filterGraph(
  graph: RecipeGraph,
  preferences?: SolverInput["preferences"],
): RecipeGraph {
  if (!preferences) return graph;

  const forbidden = new Set<string>();
  for (const a of preferences.allergies ?? []) forbidden.add(a.toLowerCase());
  for (const f of preferences.forbiddenFoods ?? []) forbidden.add(f.toLowerCase());

  if (forbidden.size === 0) return graph;

  function ingredientOk(ingredients: Array<{ name: string }>): boolean {
    return !ingredients.some((ing) =>
      forbidden.has(ing.name.toLowerCase()) ||
      [...forbidden].some((f) => ing.name.toLowerCase().includes(f)),
    );
  }

  return {
    batch_meals: graph.batch_meals.filter(
      (bm) => ingredientOk(bm.ingredients) && !(bm.tags ?? []).some((t) => forbidden.has(t.toLowerCase())),
    ),
    reuse_meals: graph.reuse_meals.filter((rm) => ingredientOk(rm.additional_ingredients)),
    no_prep_buffer: graph.no_prep_buffer.filter(
      (np) => !forbidden.has(np.name.toLowerCase()),
    ),
  };
}

// ---------------------------------------------------------------------------
// Single-strategy solver
// ---------------------------------------------------------------------------

function solveStrategy(input: SolverInput, strategy: Strategy): MealPlan {
  const filteredGraph = filterGraph(input.graph, input.preferences);
  const { calorieTargets, budgetCap, days } = input;

  const avgDailyTarget = (calorieTargets.p1 + calorieTargets.p2) / 2;
  const weeklyTarget = avgDailyTarget * days;

  // Strategy-specific knobs
  const strategyParams = {
    low_effort: { minBatch: 2, maxBatch: 2, noPrepBias: 1.3 },
    balanced: { minBatch: 2, maxBatch: 3, noPrepBias: 1.0 },
    healthiest: { minBatch: 3, maxBatch: 3, noPrepBias: 0.8 },
  }[strategy];

  // -- Phase 1: Select batch meals --
  const numBatch = Math.min(
    strategyParams.minBatch + Math.floor(Math.random() * (strategyParams.maxBatch - strategyParams.minBatch + 1)),
    filteredGraph.batch_meals.length,
  );
  const selectedBatch = sample(filteredGraph.batch_meals, numBatch);

  // Derive available leftover components
  const availableComponents = new Set<string>();
  for (const bm of selectedBatch) {
    for (const comp of bm.leftover_components) {
      availableComponents.add(comp);
    }
  }

  // -- Phase 2: Select reuse meals that can use leftovers --
  const eligibleReuse = filteredGraph.reuse_meals.filter((rm) =>
    rm.requires.every((req) => availableComponents.has(req)),
  );
  const numReuse = Math.min(eligibleReuse.length, days - numBatch);
  const selectedReuse = sample(eligibleReuse, numReuse);

  // -- Phase 3: Calculate calorie budget for no-prep items --
  let batchReuseCals = 0;
  for (const bm of selectedBatch) {
    batchReuseCals += bm.calories_per_serving * Math.ceil(bm.yields_servings / 2);
  }
  for (const rm of selectedReuse) {
    batchReuseCals += rm.calories_per_serving;
  }

  const noPrepCalBudget = (weeklyTarget - batchReuseCals) * strategyParams.noPrepBias;

  // -- Phase 4: Fill no-prep slots --
  const minNoPrepItems = 4;
  const selectedNoPrep: { item: (typeof filteredGraph.no_prep_buffer)[0]; servingsUsed: number }[] = [];
  const shuffledNoPrep = sample(filteredGraph.no_prep_buffer, filteredGraph.no_prep_buffer.length);

  let noPrepCalsAssigned = 0;

  // First pass: add at least minNoPrepItems with 1 serving each
  for (const item of shuffledNoPrep) {
    if (selectedNoPrep.length >= minNoPrepItems && noPrepCalsAssigned >= noPrepCalBudget * 0.5) break;
    selectedNoPrep.push({ item, servingsUsed: 1 });
    noPrepCalsAssigned += item.calories_per_serving;
  }

  // Second pass: increase servings to reach target
  const targetCals = noPrepCalBudget;
  if (noPrepCalsAssigned < targetCals) {
    for (const entry of selectedNoPrep) {
      if (noPrepCalsAssigned >= targetCals * 0.98) break;
      const maxAdditional = entry.item.servings - entry.servingsUsed;
      if (maxAdditional <= 0) continue;
      const calsNeeded = targetCals - noPrepCalsAssigned;
      const additionalServings = Math.min(
        maxAdditional,
        Math.ceil(calsNeeded / entry.item.calories_per_serving),
      );
      entry.servingsUsed += additionalServings;
      noPrepCalsAssigned += entry.item.calories_per_serving * additionalServings;
    }
  }

  // Third pass: if still short, add remaining items
  if (noPrepCalsAssigned < targetCals * 0.9) {
    const usedNames = new Set(selectedNoPrep.map((e) => e.item.name));
    for (const item of shuffledNoPrep) {
      if (usedNames.has(item.name)) continue;
      if (noPrepCalsAssigned >= targetCals * 0.98) break;
      const calsNeeded = targetCals - noPrepCalsAssigned;
      const servings = Math.min(
        item.servings,
        Math.max(1, Math.ceil(calsNeeded / item.calories_per_serving)),
      );
      selectedNoPrep.push({ item, servingsUsed: servings });
      usedNames.add(item.name);
      noPrepCalsAssigned += item.calories_per_serving * servings;
    }
  }

  // -- Phase 5: Build planned meals --
  const planned: PlannedMeal[] = [];
  let dayIndex = 0;

  for (const bm of selectedBatch) {
    planned.push({
      day: dayIndex % days,
      slot: "dinner",
      type: "batch",
      recipeId: bm.id,
      name: bm.name,
      caloriesPerServing: bm.calories_per_serving,
      servings: bm.yields_servings,
      prepMinutes: bm.prep_time_minutes,
    });
    dayIndex++;
  }

  for (const rm of selectedReuse) {
    planned.push({
      day: dayIndex % days,
      slot: dayIndex < days ? "dinner" : "lunch",
      type: "reuse",
      recipeId: rm.id,
      name: rm.name,
      caloriesPerServing: rm.calories_per_serving,
      servings: 1,
      prepMinutes: rm.prep_time_minutes,
      requiresComponents: rm.requires,
    });
    dayIndex++;
  }

  for (const { item, servingsUsed } of selectedNoPrep) {
    planned.push({
      day: dayIndex % days,
      slot: "breakfast",
      type: "no_prep",
      recipeId: item.name.toLowerCase().replace(/\s+/g, "-"),
      name: item.name,
      caloriesPerServing: item.calories_per_serving,
      servings: servingsUsed,
      prepMinutes: 0,
    });
    dayIndex++;
  }

  // -- Phase 6: Aggregate ingredients --
  const ingredientMap = new Map<string, { qty: number; unit: string; category: string }>();

  function addIngredients(ingredients: Array<{ name: string; qty: number; unit: string; category?: string }>) {
    for (const ing of ingredients) {
      const existing = ingredientMap.get(ing.name);
      if (existing) {
        existing.qty += ing.qty;
      } else {
        ingredientMap.set(ing.name, { qty: ing.qty, unit: ing.unit, category: ing.category ?? "other" });
      }
    }
  }

  for (const bm of selectedBatch) {
    addIngredients(bm.ingredients);
  }
  for (const rm of selectedReuse) {
    addIngredients(rm.additional_ingredients);
  }

  const allIngredients: Ingredient[] = Array.from(ingredientMap.entries()).map(([name, info]) => ({
    name,
    ...info,
  }));

  // -- Phase 7: Compute order list (subtract pantry) --
  const orderList = computeOrderList(allIngredients, input.pantryState);

  // -- Phase 8: Estimate cost (based on order list, not total ingredients) --
  const batchAndReuseCost = orderList.reduce(
    (sum, ing) => sum + estimateIngredientCost(ing),
    0,
  );
  const noPrepCost = selectedNoPrep.reduce(
    (sum, { item }) => sum + (item.typical_price ?? 7),
    0,
  );
  const estimatedCost = Math.round((batchAndReuseCost + noPrepCost) * 100) / 100;

  // -- Phase 9: Per-person calorie breakdown --
  function caloriesPerPersonFromPlan(meals: PlannedMeal[]): number {
    let total = 0;
    for (const m of meals) {
      const perPerson = m.type === "batch" ? Math.ceil(m.servings / 2) : m.servings;
      total += m.caloriesPerServing * perPerson;
    }
    return total;
  }

  const baseWeekly = caloriesPerPersonFromPlan(planned);
  const personCalories: Record<string, number> = {};
  const persons = ["p1", "p2"];

  for (const p of persons) {
    const target = calorieTargets[p as keyof CalorieTargets];
    const ratio = target / avgDailyTarget;
    personCalories[p] = Math.round(baseWeekly * ratio);
  }

  return {
    days,
    strategy,
    meals: planned,
    ingredients: allIngredients,
    orderList,
    estimatedCost,
    caloriesPerPerson: personCalories,
    batchMealIds: selectedBatch.map((b) => b.id),
    reuseMealIds: selectedReuse.map((r) => r.id),
    noPrepItems: selectedNoPrep.map((n) => n.item.name),
  };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Generate 3 meal plans (low_effort, balanced, healthiest) from the given
 * recipe graph, calorie targets, budget, pantry state, and preferences.
 */
export function solve(input: SolverInput): MealPlan[] {
  const strategies: Strategy[] = ["low_effort", "balanced", "healthiest"];
  return strategies.map((strategy) => solveStrategy(input, strategy));
}

/**
 * Validate hard constraints on a single plan.
 */
export function verifyConstraints(plan: MealPlan, input: SolverInput): ConstraintResult {
  const violations: string[] = [];

  // C1: >= 2 batch dinners
  const batchCount = plan.meals.filter((m) => m.type === "batch").length;
  if (batchCount < 2) {
    violations.push(`Need >= 2 batch meals, got ${batchCount}`);
  }

  // C2: >= 4 no-prep meals
  const noPrepCount = plan.meals.filter((m) => m.type === "no_prep").length;
  if (noPrepCount < 4) {
    violations.push(`Need >= 4 no-prep meals, got ${noPrepCount}`);
  }

  // C3: calorie adherence within +/-10%
  for (const [person, target] of Object.entries(input.calorieTargets)) {
    const actual = plan.caloriesPerPerson[person] ?? 0;
    const weeklyTarget = target * plan.days;
    const ratio = actual / weeklyTarget;
    if (ratio < 0.9 || ratio > 1.1) {
      violations.push(
        `${person} calorie ratio ${ratio.toFixed(2)} outside [0.9, 1.1] (actual=${actual}, weeklyTarget=${weeklyTarget})`,
      );
    }
  }

  // C4: all reuse meals reference valid leftover components
  const filteredGraph = filterGraph(input.graph, input.preferences);
  const availableComponents = new Set<string>();
  for (const bm of filteredGraph.batch_meals.filter((b) => plan.batchMealIds.includes(b.id))) {
    for (const comp of bm.leftover_components) {
      availableComponents.add(comp);
    }
  }
  for (const meal of plan.meals.filter((m) => m.type === "reuse")) {
    for (const req of meal.requiresComponents ?? []) {
      if (!availableComponents.has(req)) {
        violations.push(`Reuse meal "${meal.name}" requires component "${req}" not provided by any batch meal`);
      }
    }
  }

  // C5: under budget
  if (plan.estimatedCost > input.budgetCap) {
    violations.push(`Cost $${plan.estimatedCost} exceeds budget cap $${input.budgetCap}`);
  }

  return { passed: violations.length === 0, violations };
}

/**
 * Score a plan on multiple quality dimensions.
 */
export function scorePlan(plan: MealPlan, input: SolverInput): PlanScore {
  const { calorieTargets, days } = input;
  const filteredGraph = filterGraph(input.graph, input.preferences);

  const p1Weekly = calorieTargets.p1 * days;
  const p2Weekly = calorieTargets.p2 * days;

  const calorie_adherence_p1 = p1Weekly > 0 ? (plan.caloriesPerPerson.p1 ?? 0) / p1Weekly : 0;
  const calorie_adherence_p2 = p2Weekly > 0 ? (plan.caloriesPerPerson.p2 ?? 0) / p2Weekly : 0;

  // Ingredient utilization
  const usedIngredientNames = new Set<string>();
  for (const bm of filteredGraph.batch_meals.filter((b) => plan.batchMealIds.includes(b.id))) {
    for (const ing of bm.ingredients) {
      usedIngredientNames.add(ing.name);
    }
  }
  for (const rm of filteredGraph.reuse_meals.filter((r) => plan.reuseMealIds.includes(r.id))) {
    for (const ing of rm.additional_ingredients) {
      usedIngredientNames.add(ing.name);
    }
  }

  const totalOrdered = plan.ingredients.length;
  const totalUsed = plan.ingredients.filter((i) => usedIngredientNames.has(i.name)).length;
  const ingredient_utilization = totalOrdered > 0 ? totalUsed / totalOrdered : 1;

  // Waste risk
  const PERISHABLE_CATEGORIES = new Set(["protein", "produce", "dairy"]);
  const waste_risk = plan.ingredients.filter(
    (i) => PERISHABLE_CATEGORIES.has(i.category ?? "") && !usedIngredientNames.has(i.name),
  ).length;

  // Prep hours
  const totalPrepMinutes = plan.meals.reduce((sum, m) => sum + m.prepMinutes, 0);
  const total_prep_hours = Math.round((totalPrepMinutes / 60) * 100) / 100;

  return {
    calorie_adherence_p1,
    calorie_adherence_p2,
    ingredient_utilization,
    waste_risk,
    total_prep_hours,
    estimated_cost: plan.estimatedCost,
  };
}
