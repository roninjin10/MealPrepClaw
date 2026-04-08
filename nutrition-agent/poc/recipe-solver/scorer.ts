/**
 * Plan Scorer — evaluates a meal plan on multiple quality dimensions.
 *
 * Returns a PlanScore with:
 *   - calorie_adherence_p1 / p2 — ratio of actual weekly calories to target
 *   - ingredient_utilization   — fraction of ordered ingredients used in >= 1 meal
 *   - waste_risk               — count of perishable ingredients with no meal assignment
 *   - total_prep_hours         — total hands-on preparation time
 *   - estimated_cost           — dollar estimate for the whole plan
 */

import type { MealPlan, PlanScore, SolverInput, RecipeGraph } from "./types";

const PERISHABLE_CATEGORIES = new Set(["protein", "produce", "dairy"]);

export function scorePlan(plan: MealPlan, input: SolverInput): PlanScore {
  const { calorieTargets, days } = input;
  const persons = Object.keys(calorieTargets);

  // --- calorie adherence per person ---
  // We expect exactly two persons keyed as "p1" and "p2" (or first two keys).
  const p1Key = persons[0] ?? "p1";
  const p2Key = persons[1] ?? "p2";

  const p1Weekly = calorieTargets[p1Key] * days;
  const p2Weekly = calorieTargets[p2Key] * days;

  const calorie_adherence_p1 = p1Weekly > 0 ? (plan.caloriesPerPerson[p1Key] ?? 0) / p1Weekly : 0;
  const calorie_adherence_p2 = p2Weekly > 0 ? (plan.caloriesPerPerson[p2Key] ?? 0) / p2Weekly : 0;

  // --- ingredient utilization ---
  // An ingredient is "used" if it appears in any of the planned meals' recipe.
  // We build the set of ingredient names that are actually referenced by at least
  // one planned meal.
  const usedIngredientNames = new Set<string>();

  // Ingredients from batch meals in the plan
  for (const bm of input.graph.batch_meals.filter((b) => plan.batchMealIds.includes(b.id))) {
    for (const ing of bm.ingredients) {
      usedIngredientNames.add(ing.name);
    }
  }

  // Ingredients from reuse meals in the plan
  for (const rm of input.graph.reuse_meals.filter((r) => plan.reuseMealIds.includes(r.id))) {
    for (const ing of rm.additional_ingredients) {
      usedIngredientNames.add(ing.name);
    }
  }

  const totalOrdered = plan.ingredients.length;
  const totalUsed = plan.ingredients.filter((i) => usedIngredientNames.has(i.name)).length;
  const ingredient_utilization = totalOrdered > 0 ? totalUsed / totalOrdered : 1;

  // --- waste risk ---
  // Count perishable ingredients in the order that are NOT referenced by any planned meal.
  const waste_risk = plan.ingredients.filter(
    (i) => PERISHABLE_CATEGORIES.has(i.category) && !usedIngredientNames.has(i.name),
  ).length;

  // --- total prep hours ---
  const totalPrepMinutes = plan.meals.reduce((sum, m) => sum + m.prepMinutes, 0);
  const total_prep_hours = Math.round((totalPrepMinutes / 60) * 100) / 100;

  // --- estimated cost (pass through from plan) ---
  const estimated_cost = plan.estimatedCost;

  return {
    calorie_adherence_p1,
    calorie_adherence_p2,
    ingredient_utilization,
    waste_risk,
    total_prep_hours,
    estimated_cost,
  };
}
