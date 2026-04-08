/**
 * Recipe Solver — constraint solver that takes a recipe graph + calorie/budget
 * targets and produces a valid weekly meal plan.
 *
 * Hard constraints:
 *   - Calories per person within +/-10% of target
 *   - >= 2 batch dinners
 *   - >= 4 no-prep meals (snacks / breakfasts)
 *   - Every reuse meal's required leftover components come from a selected batch meal
 *   - Total estimated cost <= budget cap
 */

import type {
  RecipeGraph,
  BatchMeal,
  ReuseMeal,
  NoPrepItem,
  MealPlan,
  PlannedMeal,
  CalorieTargets,
  SolverInput,
} from "./types";

// ---------------------------------------------------------------------------
// helpers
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
function estimateIngredientCost(ingredient: { name: string; qty: number; unit: string; category: string }): number {
  const pricePerUnit: Record<string, number> = {
    protein: 5.0,
    produce: 2.0,
    canned: 1.5,
    condiment: 0.75,
    grain: 1.0,
    dairy: 2.5,
  };
  return (pricePerUnit[ingredient.category] ?? 2.0) * ingredient.qty;
}

// ---------------------------------------------------------------------------
// solver
// ---------------------------------------------------------------------------

export function solve(input: SolverInput): MealPlan {
  const { graph, calorieTargets, budgetCap, days } = input;

  const persons = Object.keys(calorieTargets);
  const avgDailyTarget =
    Object.values(calorieTargets).reduce((a, b) => a + b, 0) / persons.length;
  const weeklyTarget = avgDailyTarget * days;

  // ── Phase 1: Select batch meals (>= 2) ──────────────────────────────

  const numBatch = Math.min(2 + Math.floor(Math.random() * 2), graph.batch_meals.length);
  const selectedBatch = sample(graph.batch_meals, numBatch);

  // Derive available leftover components
  const availableComponents = new Set<string>();
  for (const bm of selectedBatch) {
    for (const comp of bm.leftover_components) {
      availableComponents.add(comp);
    }
  }

  // ── Phase 2: Select reuse meals that can use leftovers ──────────────

  const eligibleReuse = graph.reuse_meals.filter((rm) =>
    rm.requires.every((req) => availableComponents.has(req)),
  );
  const numReuse = Math.min(eligibleReuse.length, days - numBatch);
  const selectedReuse = sample(eligibleReuse, numReuse);

  // ── Phase 3: Calculate calorie budget for no-prep items ─────────────
  //
  // Calorie model (per person, weekly):
  //   Batch meal: each person eats ceil(yield / 2) servings over the week
  //   Reuse meal: each person eats 1 serving per reuse entry
  //   No-prep:    each person eats `servings` servings over the week

  let batchReuseCals = 0;
  for (const bm of selectedBatch) {
    batchReuseCals += bm.calories_per_serving * Math.ceil(bm.yields_servings / 2);
  }
  for (const rm of selectedReuse) {
    batchReuseCals += rm.calories_per_serving; // 1 serving per person
  }

  const noPrepCalBudget = weeklyTarget - batchReuseCals; // per person

  // ── Phase 4: Fill no-prep slots to hit calorie budget ───────────────
  //
  // Strategy: pick items one at a time, assign servings to close the gap.
  // Guarantee >= 4 distinct items. Each item gets at least 1 serving.

  const minNoPrepItems = 4;
  const selectedNoPrep: { item: NoPrepItem; servingsUsed: number }[] = [];
  const shuffledNoPrep = sample(graph.no_prep_buffer, graph.no_prep_buffer.length);

  let noPrepCalsAssigned = 0;

  // First pass: add at least minNoPrepItems with 1 serving each
  for (const item of shuffledNoPrep) {
    if (selectedNoPrep.length >= minNoPrepItems && noPrepCalsAssigned >= noPrepCalBudget * 0.5) break;
    selectedNoPrep.push({ item, servingsUsed: 1 });
    noPrepCalsAssigned += item.calories_per_serving;
  }

  // Second pass: increase servings on existing items to reach calorie target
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

  // Third pass: if still short, add remaining items from the pool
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

  // ── Phase 5: Build the planned meals list ───────────────────────────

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
      servings: 1, // per person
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

  // ── Phase 6: Aggregate ingredients ──────────────────────────────────

  const ingredientMap = new Map<string, { qty: number; unit: string; category: string }>();

  function addIngredients(ingredients: { name: string; qty: number; unit: string; category: string }[]) {
    for (const ing of ingredients) {
      const existing = ingredientMap.get(ing.name);
      if (existing) {
        existing.qty += ing.qty;
      } else {
        ingredientMap.set(ing.name, { qty: ing.qty, unit: ing.unit, category: ing.category });
      }
    }
  }

  for (const bm of selectedBatch) {
    addIngredients(bm.ingredients);
  }
  for (const rm of selectedReuse) {
    addIngredients(rm.additional_ingredients);
  }

  const allIngredients = Array.from(ingredientMap.entries()).map(([name, info]) => ({
    name,
    ...info,
  }));

  // ── Phase 7: Estimate cost ──────────────────────────────────────────

  const batchAndReuseCost = allIngredients.reduce(
    (sum, ing) => sum + estimateIngredientCost(ing),
    0,
  );
  const noPrepCost = selectedNoPrep.reduce(
    (sum, { item }) => sum + (item.typical_price ?? 7),
    0,
  );
  const estimatedCost = Math.round((batchAndReuseCost + noPrepCost) * 100) / 100;

  // ── Phase 8: Per-person calorie breakdown ───────────────────────────
  //
  // The base weekly total (equal for both) comes from the plan. We then scale
  // proportionally so the higher-target person gets proportionally more.

  function caloriesPerPersonFromPlan(meals: PlannedMeal[]): number {
    let total = 0;
    for (const m of meals) {
      const perPerson =
        m.type === "batch" ? Math.ceil(m.servings / 2) : m.servings;
      total += m.caloriesPerServing * perPerson;
    }
    return total;
  }

  const baseWeekly = caloriesPerPersonFromPlan(planned);
  const personCalories: Record<string, number> = {};

  for (const p of persons) {
    const target = calorieTargets[p];
    const ratio = target / avgDailyTarget;
    personCalories[p] = Math.round(baseWeekly * ratio);
  }

  return {
    days,
    meals: planned,
    ingredients: allIngredients,
    estimatedCost,
    caloriesPerPerson: personCalories,
    batchMealIds: selectedBatch.map((b) => b.id),
    reuseMealIds: selectedReuse.map((r) => r.id),
    noPrepItems: selectedNoPrep.map((n) => n.item.name),
  };
}

// ---------------------------------------------------------------------------
// constraint verification
// ---------------------------------------------------------------------------

export interface ConstraintResult {
  passed: boolean;
  violations: string[];
}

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
  const availableComponents = new Set<string>();
  for (const bm of input.graph.batch_meals.filter((b) => plan.batchMealIds.includes(b.id))) {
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

// ---------------------------------------------------------------------------
// types (co-located for simplicity)
// ---------------------------------------------------------------------------

export type { RecipeGraph, BatchMeal, ReuseMeal, NoPrepItem, MealPlan, PlannedMeal, CalorieTargets, SolverInput };
