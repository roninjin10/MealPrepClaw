/**
 * Nutrition Agent Library — re-exports all modules.
 */

export {
  solve,
  verifyConstraints,
  scorePlan,
  type SolverInput,
  type MealPlan,
  type PlannedMeal,
  type CalorieTargets,
  type Strategy,
  type ConstraintResult,
  type PlanScore,
  type Ingredient,
} from "./recipe-solver";

export {
  PantryLedger,
  type OrderItem,
  type ConsumedItem,
  type PantryRow,
  type LeftoverRow,
  type AdjustmentRow,
  type LeftoverStatus,
} from "./pantry-ledger";

export {
  PreferenceEngine,
  type PreferenceSource,
  type AutonomyMode,
  type Preference,
  type ScoringMealPlan,
  type ScoringMeal,
} from "./preference-engine";
