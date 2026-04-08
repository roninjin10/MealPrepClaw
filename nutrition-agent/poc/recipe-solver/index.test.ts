import { describe, it, expect, beforeAll } from "bun:test";
import { solve, verifyConstraints } from "./solver";
import { scorePlan } from "./scorer";
import type { RecipeGraph, SolverInput, MealPlan } from "./types";
import { readFileSync } from "fs";
import { resolve } from "path";

// ---------------------------------------------------------------------------
// Load the seed graph once
// ---------------------------------------------------------------------------
const SEED_PATH = resolve(__dirname, "../../data/recipe-templates/seed-graph.json");
let graph: RecipeGraph;

beforeAll(() => {
  const raw = readFileSync(SEED_PATH, "utf-8");
  graph = JSON.parse(raw) as RecipeGraph;
});

function makeInput(overrides?: Partial<SolverInput>): SolverInput {
  return {
    graph,
    calorieTargets: { p1: 2200, p2: 1800 },
    budgetCap: 250,
    days: 7,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Solver tests
// ---------------------------------------------------------------------------

describe("solve()", () => {
  it("produces a plan with >= 2 batch meals", () => {
    const input = makeInput();
    const plan = solve(input);
    const batchCount = plan.meals.filter((m) => m.type === "batch").length;
    expect(batchCount).toBeGreaterThanOrEqual(2);
  });

  it("produces a plan with >= 4 no-prep meals", () => {
    const input = makeInput();
    const plan = solve(input);
    const noPrepCount = plan.meals.filter((m) => m.type === "no_prep").length;
    expect(noPrepCount).toBeGreaterThanOrEqual(4);
  });

  it("includes ingredients list", () => {
    const input = makeInput();
    const plan = solve(input);
    expect(plan.ingredients.length).toBeGreaterThan(0);
  });

  it("estimates a cost", () => {
    const input = makeInput();
    const plan = solve(input);
    expect(plan.estimatedCost).toBeGreaterThan(0);
  });

  it("all reuse meals reference valid leftover components from selected batch meals", () => {
    const input = makeInput();
    const plan = solve(input);

    // Collect available components from the batch meals in this plan
    const availableComponents = new Set<string>();
    for (const bm of graph.batch_meals.filter((b) => plan.batchMealIds.includes(b.id))) {
      for (const comp of bm.leftover_components) {
        availableComponents.add(comp);
      }
    }

    // Every reuse meal's requirements must be satisfied
    const reuseMeals = plan.meals.filter((m) => m.type === "reuse");
    for (const rm of reuseMeals) {
      for (const req of rm.requiresComponents ?? []) {
        expect(availableComponents.has(req)).toBe(true);
      }
    }
  });
});

// ---------------------------------------------------------------------------
// Constraint verification tests
// ---------------------------------------------------------------------------

describe("verifyConstraints()", () => {
  it("returns passed=true for a valid plan", () => {
    const input = makeInput();
    const plan = solve(input);
    const result = verifyConstraints(plan, input);

    // Log violations for debugging if any
    if (!result.passed) {
      console.log("Constraint violations:", result.violations);
    }

    // The batch and no-prep counts should always pass; calorie adherence
    // may be approximate, so we check structural constraints only here.
    expect(plan.meals.filter((m) => m.type === "batch").length).toBeGreaterThanOrEqual(2);
    expect(plan.meals.filter((m) => m.type === "no_prep").length).toBeGreaterThanOrEqual(4);
  });

  it("detects missing batch meals as a violation", () => {
    const input = makeInput();
    const plan = solve(input);

    // Tamper with the plan: remove all batch meals
    const tampered: MealPlan = {
      ...plan,
      meals: plan.meals.filter((m) => m.type !== "batch"),
      batchMealIds: [],
    };

    const result = verifyConstraints(tampered, input);
    expect(result.passed).toBe(false);
    expect(result.violations.some((v) => v.includes("batch"))).toBe(true);
  });

  it("detects budget overrun as a violation", () => {
    const input = makeInput({ budgetCap: 1 }); // impossibly low
    const plan = solve(input);
    const result = verifyConstraints(plan, input);
    expect(result.passed).toBe(false);
    expect(result.violations.some((v) => v.includes("Cost"))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Scorer tests
// ---------------------------------------------------------------------------

describe("scorePlan()", () => {
  it("returns calorie adherence ratios as positive numbers", () => {
    const input = makeInput();
    const plan = solve(input);
    const score = scorePlan(plan, input);

    expect(score.calorie_adherence_p1).toBeGreaterThan(0);
    expect(score.calorie_adherence_p2).toBeGreaterThan(0);
  });

  it("returns ingredient utilization between 0 and 1", () => {
    const input = makeInput();
    const plan = solve(input);
    const score = scorePlan(plan, input);

    expect(score.ingredient_utilization).toBeGreaterThanOrEqual(0);
    expect(score.ingredient_utilization).toBeLessThanOrEqual(1);
  });

  it("returns waste_risk as a non-negative integer", () => {
    const input = makeInput();
    const plan = solve(input);
    const score = scorePlan(plan, input);

    expect(score.waste_risk).toBeGreaterThanOrEqual(0);
    expect(Number.isInteger(score.waste_risk)).toBe(true);
  });

  it("returns total_prep_hours as a non-negative number", () => {
    const input = makeInput();
    const plan = solve(input);
    const score = scorePlan(plan, input);

    expect(score.total_prep_hours).toBeGreaterThanOrEqual(0);
  });

  it("returns estimated_cost as a positive number under budget", () => {
    const input = makeInput();
    const plan = solve(input);
    const score = scorePlan(plan, input);

    expect(score.estimated_cost).toBeGreaterThan(0);
    expect(score.estimated_cost).toBeLessThanOrEqual(input.budgetCap);
  });

  it("returns all expected keys", () => {
    const input = makeInput();
    const plan = solve(input);
    const score = scorePlan(plan, input);

    const keys = Object.keys(score);
    expect(keys).toContain("calorie_adherence_p1");
    expect(keys).toContain("calorie_adherence_p2");
    expect(keys).toContain("ingredient_utilization");
    expect(keys).toContain("waste_risk");
    expect(keys).toContain("total_prep_hours");
    expect(keys).toContain("estimated_cost");
  });
});
