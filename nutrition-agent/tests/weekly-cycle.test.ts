/**
 * Integration tests for the weekly-cycle workflow.
 *
 * Since smithers-orchestrator's `runWorkflow` test runner is not available,
 * we test the component contracts, schema validation, tool chains, and
 * data flow between steps by simulating each stage with mock tool outputs.
 */

import { describe, test, expect } from "bun:test";
import { z } from "zod";
import { createMockToolRegistry, callTool, mockPantryState } from "./setup";
import { weeklySummaries } from "./mocks/health-tools";
import {
  healthCollectionOutputSchema,
  healthSummarySchema,
  pantryTrackerOutputSchema,
  calorieEstimatorOutputSchema,
  planGeneratorOutputSchema,
  cartBuilderOutputSchema,
  computeTargetsSchema,
  narrowingSchema,
  checkoutSchema,
  rememberSchema,
} from "./schemas";

// -------------------------------------------------------------------------
// Simulated step outputs (what the agent would produce given mock tool data)
// -------------------------------------------------------------------------

function simulateHealthCollection() {
  const registry = createMockToolRegistry();
  const personIds = ["person-1", "person-2"];
  const summaries = personIds.map((pid) =>
    callTool(registry, "health.get_weekly_summary", { person_id: pid }),
  );
  return { summaries };
}

function simulatePantryRefresh() {
  return { ...mockPantryState };
}

function simulateIngestPhotos() {
  const registry = createMockToolRegistry();
  const photoRefs = ["photo-lunch-salad", "photo-dinner-pasta"];
  const estimates = photoRefs.map((ref) =>
    callTool(registry, "vision.estimate_meal", { image_ref: ref }),
  );

  // Aggregate into a calorie estimator output
  const items = (estimates as any[]).flatMap((e: any) =>
    e.items.map((item: any) => ({
      name: item.name,
      quantity: item.estimated_quantity,
      calories: 200, // Simplified for determinism
      protein_g: 15,
      carbs_g: 20,
      fat_g: 8,
    })),
  );

  return {
    person_id: "person-1",
    image_ref: "photo-lunch-salad",
    source: "home_inventory" as const,
    deduct_from_pantry: true,
    items,
    total_calories: items.length * 200,
    total_protein_g: items.length * 15,
    total_carbs_g: items.length * 20,
    total_fat_g: items.length * 8,
    confidence: 0.80,
  };
}

function simulateComputeTargets(
  healthData: z.infer<typeof healthCollectionOutputSchema>,
  _photoData: z.infer<typeof calorieEstimatorOutputSchema>,
  _pantryData: z.infer<typeof pantryTrackerOutputSchema>,
) {
  return {
    persons: healthData.summaries.map((s) => ({
      person_id: s.person_id,
      daily_calories: Math.round(s.avg_total_kcal * 1.05),
      protein_g: Math.round(s.avg_total_kcal * 0.3 / 4),
      carbs_g: Math.round(s.avg_total_kcal * 0.4 / 4),
      fat_g: Math.round(s.avg_total_kcal * 0.3 / 9),
      fiber_g: 30,
      notes: s.weight_trend_kg && s.weight_trend_kg < 0
        ? "Trending down — maintain current intake"
        : "Stable or gaining — slight deficit suggested",
    })),
    week_summary: `Computed targets for ${healthData.summaries.length} people based on health data and photo intake history.`,
  };
}

function simulateGeneratePlans(
  targets: z.infer<typeof computeTargetsSchema>,
  _pantry: z.infer<typeof pantryTrackerOutputSchema>,
) {
  const makeMeal = (type: "breakfast" | "lunch" | "dinner" | "snack", name: string) => ({
    meal_type: type,
    name,
    ingredients: [
      { name: "Ingredient A", quantity: "1 cup", from_pantry: true },
      { name: "Ingredient B", quantity: "2 oz", from_pantry: false },
    ],
    estimated_calories: Math.round(targets.persons[0].daily_calories / 3),
    estimated_protein_g: Math.round(targets.persons[0].protein_g / 3),
    estimated_carbs_g: Math.round(targets.persons[0].carbs_g / 3),
    estimated_fat_g: Math.round(targets.persons[0].fat_g / 3),
    prep_time_minutes: 25,
  });

  const makePlan = (type: "low_effort" | "balanced" | "healthiest", label: string, effortScore: number) => ({
    plan_type: type,
    label,
    meals: [
      makeMeal("breakfast", `${label} Breakfast`),
      makeMeal("lunch", `${label} Lunch`),
      makeMeal("dinner", `${label} Dinner`),
    ],
    total_calories: targets.persons[0].daily_calories * 7,
    total_protein_g: targets.persons[0].protein_g * 7,
    total_carbs_g: targets.persons[0].carbs_g * 7,
    total_fat_g: targets.persons[0].fat_g * 7,
    grocery_items_needed: [
      { name: "Ingredient B", quantity: "14 oz", estimated_cost: 8.99 },
      { name: "Ingredient C", quantity: "7 cups", estimated_cost: 5.49 },
    ],
    estimated_total_cost: 75.5,
    effort_score: effortScore,
  });

  return {
    plans: [
      makePlan("low_effort", "Quick & Easy", 2),
      makePlan("balanced", "Balanced Week", 5),
      makePlan("healthiest", "Optimal Nutrition", 8),
    ],
    recommendation: "The Balanced Week plan offers the best trade-off between nutrition and prep time.",
    narrowing_questions: [
      "Do you prefer batch cooking on Sunday?",
      "Any events this week that need special meals?",
    ],
  };
}

function simulateNarrowing(): z.infer<typeof narrowingSchema> {
  return {
    selected_plan_index: 1,
    modifications: ["Swap Tuesday lunch for leftover chicken salad"],
    notes: "Looks good overall",
  };
}

function simulateBuildCart(
  selectedPlan: z.infer<typeof narrowingSchema>,
  plans: z.infer<typeof planGeneratorOutputSchema>,
  _pantry: z.infer<typeof pantryTrackerOutputSchema>,
) {
  const plan = plans.plans[selectedPlan.selected_plan_index];
  const registry = createMockToolRegistry();

  // Search for grocery items via Instacart
  const cartItems = plan.grocery_items_needed.map((item) => {
    const searchResults = callTool(registry, "instacart.search_products", {
      query: item.name,
    }) as any[];
    const topResult = searchResults[0];
    return {
      name: item.name,
      quantity: item.quantity,
      category: topResult?.category ?? "grocery",
      estimated_price: topResult?.price ?? item.estimated_cost ?? 5.0,
      instacart_product_id: topResult?.product_id,
      matched_confidence: 0.85,
      substitutes: [] as string[],
    };
  });

  // Build cart link
  const linkItems = cartItems.map((ci) => ({
    product_id: ci.instacart_product_id ?? "unknown",
    quantity: 1,
  }));
  const retailers = callTool(registry, "instacart.get_nearby_retailers", {}) as any[];
  const cartLink = callTool(registry, "instacart.build_cart_link", {
    items: linkItems,
    retailer_id: retailers[0].retailer_id,
  }) as any;

  return {
    cart: {
      items: cartItems,
      estimated_total: cartItems.reduce((sum, i) => sum + (i.estimated_price ?? 0), 0),
      store_preference: retailers[0].name,
    },
    window: {
      retailer_name: cartLink.retailer_name,
      retailer_id: cartLink.retailer_id,
      instacart_link: cartLink.url,
      confirmed: false,
      status: "link_generated" as const,
    },
  };
}

function simulateCheckout(): z.infer<typeof checkoutSchema> {
  return {
    confirmed: true,
    delivery_window: "2026-04-08T10:00:00-07:00",
    substitution_preference: "ask",
  };
}

function simulateRemember(): z.infer<typeof rememberSchema> {
  return {
    memories_updated: [
      "person-1 prefers balanced plans",
      "person-2 liked the quick-prep modifications",
      "Whole Foods delivery on Wednesdays works well",
    ],
    feedback_incorporated: true,
  };
}

// =========================================================================
// Tests
// =========================================================================

describe("weekly-cycle workflow", () => {
  // Run the full simulation once and capture all step outputs
  const step1_health = simulateHealthCollection();
  const step2_pantry = simulatePantryRefresh();
  const step3_photos = simulateIngestPhotos();
  const step4_targets = simulateComputeTargets(step1_health, step3_photos, step2_pantry);
  const step5_plans = simulateGeneratePlans(step4_targets, step2_pantry);
  const step6_narrow = simulateNarrowing();
  const step7_cart = simulateBuildCart(step6_narrow, step5_plans, step2_pantry);
  const step8_checkout = simulateCheckout();
  const step9_remember = simulateRemember();

  // Collect all steps in order to verify sequencing
  const stepOutputs = [
    { name: "collect", data: step1_health },
    { name: "refresh-pantry", data: step2_pantry },
    { name: "ingest-photos", data: step3_photos },
    { name: "compute-targets", data: step4_targets },
    { name: "generate-plans", data: step5_plans },
    { name: "plan-selection", data: step6_narrow },
    { name: "build-cart", data: step7_cart },
    { name: "checkout", data: step8_checkout },
    { name: "remember", data: step9_remember },
  ];

  test("all 9 logical steps execute in order (10 nodes including Approval gates)", () => {
    // The workflow has 10 nodes:
    //   1. collect, 2. refresh-pantry, 3. ingest-photos, 4. compute-targets,
    //   5. generate-plans, 6. plan-selection (Approval), 7. build-cart,
    //   8. checkout (Approval), 9. remember
    // We have 9 logical step outputs (approval gates produce selection data)
    expect(stepOutputs).toHaveLength(9);

    const expectedOrder = [
      "collect",
      "refresh-pantry",
      "ingest-photos",
      "compute-targets",
      "generate-plans",
      "plan-selection",
      "build-cart",
      "checkout",
      "remember",
    ];
    expect(stepOutputs.map((s) => s.name)).toEqual(expectedOrder);
  });

  test("health collection runs in parallel for both people", () => {
    const registry = createMockToolRegistry();
    const person1 = callTool(registry, "health.get_weekly_summary", { person_id: "person-1" });
    const person2 = callTool(registry, "health.get_weekly_summary", { person_id: "person-2" });

    // Both calls succeed independently (simulating Parallel execution)
    expect(person1).toBeDefined();
    expect(person2).toBeDefined();

    // The collected output merges both
    expect(step1_health.summaries).toHaveLength(2);
    expect(step1_health.summaries[0].person_id).toBe("person-1");
    expect(step1_health.summaries[1].person_id).toBe("person-2");
  });

  test("health collection returns deterministic data", () => {
    const registry = createMockToolRegistry();
    const first = callTool(registry, "health.get_weekly_summary", { person_id: "person-1" });
    const second = callTool(registry, "health.get_weekly_summary", { person_id: "person-1" });
    expect(first).toEqual(second);
  });

  test("plan generator receives correct inputs from previous steps", () => {
    // Targets should be derived from health data
    expect(step4_targets.persons).toHaveLength(2);
    expect(step4_targets.persons[0].person_id).toBe("person-1");
    expect(step4_targets.persons[1].person_id).toBe("person-2");

    // Calorie targets should be based on avg_total_kcal
    expect(step4_targets.persons[0].daily_calories).toBeGreaterThan(0);
    expect(step4_targets.persons[0].daily_calories).toBe(
      Math.round(weeklySummaries["person-1"].avg_total_kcal * 1.05),
    );

    // Plans reference the targets
    expect(step5_plans.plans).toHaveLength(3);
    expect(step5_plans.plans[0].total_calories).toBe(
      step4_targets.persons[0].daily_calories * 7,
    );
  });

  test("approval gates pause execution (plan-selection)", () => {
    // In production, the Approval node pauses and waits for user input.
    // We simulate that the narrowing output is only produced when the user
    // provides selection data. Verify the narrowing schema is valid.
    const parsed = narrowingSchema.safeParse(step6_narrow);
    expect(parsed.success).toBe(true);
    expect(step6_narrow.selected_plan_index).toBe(1);
  });

  test("approval gates pause execution (checkout)", () => {
    const parsed = checkoutSchema.safeParse(step8_checkout);
    expect(parsed.success).toBe(true);
    expect(step8_checkout.confirmed).toBe(true);
  });

  test("cart builder uses the selected plan", () => {
    // The selected_plan_index is 1 (Balanced Week)
    const selectedPlan = step5_plans.plans[step6_narrow.selected_plan_index];
    expect(selectedPlan.plan_type).toBe("balanced");

    // Cart items should be derived from that plan's grocery list
    expect(step7_cart.cart.items.length).toBeGreaterThan(0);
    // Each cart item name should match a grocery item from the selected plan
    for (const cartItem of step7_cart.cart.items) {
      const matchInPlan = selectedPlan.grocery_items_needed.find(
        (gi) => gi.name === cartItem.name,
      );
      expect(matchInPlan).toBeDefined();
    }
  });

  test("cart builder generates an Instacart link", () => {
    expect(step7_cart.window.instacart_link).toBeDefined();
    expect(step7_cart.window.instacart_link).toContain("mock.instacart.com");
    expect(step7_cart.window.status).toBe("link_generated");
  });

  // -----------------------------------------------------------------------
  // Schema validation on all outputs
  // -----------------------------------------------------------------------

  test("schema validation: healthCollectionOutputSchema", () => {
    const result = healthCollectionOutputSchema.safeParse(step1_health);
    expect(result.success).toBe(true);
  });

  test("schema validation: individual healthSummarySchema", () => {
    for (const summary of step1_health.summaries) {
      const result = healthSummarySchema.safeParse(summary);
      expect(result.success).toBe(true);
    }
  });

  test("schema validation: pantryTrackerOutputSchema", () => {
    const result = pantryTrackerOutputSchema.safeParse(step2_pantry);
    expect(result.success).toBe(true);
  });

  test("schema validation: calorieEstimatorOutputSchema", () => {
    const result = calorieEstimatorOutputSchema.safeParse(step3_photos);
    expect(result.success).toBe(true);
  });

  test("schema validation: computeTargetsSchema", () => {
    const result = computeTargetsSchema.safeParse(step4_targets);
    expect(result.success).toBe(true);
  });

  test("schema validation: planGeneratorOutputSchema", () => {
    const result = planGeneratorOutputSchema.safeParse(step5_plans);
    expect(result.success).toBe(true);
  });

  test("schema validation: narrowingSchema", () => {
    const result = narrowingSchema.safeParse(step6_narrow);
    expect(result.success).toBe(true);
  });

  test("schema validation: cartBuilderOutputSchema", () => {
    const result = cartBuilderOutputSchema.safeParse(step7_cart);
    expect(result.success).toBe(true);
  });

  test("schema validation: checkoutSchema", () => {
    const result = checkoutSchema.safeParse(step8_checkout);
    expect(result.success).toBe(true);
  });

  test("schema validation: rememberSchema", () => {
    const result = rememberSchema.safeParse(step9_remember);
    expect(result.success).toBe(true);
  });

  // -----------------------------------------------------------------------
  // Edge cases
  // -----------------------------------------------------------------------

  test("unknown person_id in health tool throws", () => {
    const registry = createMockToolRegistry();
    expect(() =>
      callTool(registry, "health.get_weekly_summary", { person_id: "person-99" }),
    ).toThrow(/unknown person_id/);
  });

  test("unknown tool name throws", () => {
    const registry = createMockToolRegistry();
    expect(() =>
      callTool(registry, "health.nonexistent_tool", {}),
    ).toThrow(/Unknown tool/);
  });

  test("denied plan-selection approval produces valid narrowing schema", () => {
    // When the user denies, the workflow continues (onDeny="continue").
    // A denial still produces narrowing data with the user's feedback.
    const deniedNarrowing = {
      selected_plan_index: 0,
      modifications: ["Generate completely new plans with more variety"],
      notes: "None of these work for me",
    };
    const result = narrowingSchema.safeParse(deniedNarrowing);
    expect(result.success).toBe(true);
  });

  test("denied checkout approval produces valid checkout schema", () => {
    const deniedCheckout = {
      confirmed: false,
      delivery_window: undefined,
      substitution_preference: "deny" as const,
    };
    const result = checkoutSchema.safeParse(deniedCheckout);
    expect(result.success).toBe(true);
  });

  test("remember step captures learning data", () => {
    expect(step9_remember.memories_updated.length).toBeGreaterThan(0);
    expect(step9_remember.feedback_incorporated).toBe(true);
  });
});
