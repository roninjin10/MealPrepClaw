import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { PantryLedger, type OrderItem } from "./pantry-ledger";
import type { MealEstimate } from "../schemas/calorie-estimate";
import { unlinkSync, existsSync } from "node:fs";
import { join } from "node:path";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const TEST_DB = join(import.meta.dir, ".test-pantry.sqlite");

function cleanup() {
  for (const suffix of ["", "-wal", "-shm"]) {
    const p = TEST_DB + suffix;
    if (existsSync(p)) unlinkSync(p);
  }
}

const sampleOrder: OrderItem[] = [
  { name: "chicken breast", qty: 4, unit: "lb", expiry: "2026-04-12", category: "protein" },
  { name: "broccoli", qty: 2, unit: "lb", expiry: "2026-04-10", category: "vegetable" },
  { name: "rice", qty: 5, unit: "lb", expiry: "2027-01-01", category: "grain" },
  { name: "milk", qty: 1, unit: "gal", expiry: "2026-04-14", category: "dairy" },
  { name: "eggs", qty: 12, unit: "ct", expiry: "2026-04-20", category: "protein" },
];

// ---------------------------------------------------------------------------
// In-memory tests
// ---------------------------------------------------------------------------

describe("PantryLedger (in-memory)", () => {
  let ledger: PantryLedger;

  beforeEach(() => {
    ledger = new PantryLedger();
  });

  afterEach(() => {
    ledger.close();
  });

  // -- Adding items --------------------------------------------------------

  test("addFromOrder increases inventory", () => {
    ledger.addFromOrder(sampleOrder);
    const state = ledger.getState();
    expect(state.length).toBe(5);
    const chicken = state.find((r) => r.name === "chicken breast");
    expect(chicken).toBeDefined();
    expect(chicken!.qty).toBe(4);
    expect(chicken!.unit).toBe("lb");
    expect(chicken!.category).toBe("protein");
  });

  test("addFromOrder creates adjustment log entries", () => {
    ledger.addFromOrder(sampleOrder);
    const adj = ledger.getAdjustments();
    expect(adj.length).toBe(5);
    expect(adj.every((a) => a.reason === "order")).toBe(true);
    expect(adj.every((a) => a.delta > 0)).toBe(true);
  });

  test("multiple orders accumulate as separate rows", () => {
    ledger.addFromOrder([
      { name: "milk", qty: 1, unit: "gal", expiry: "2026-04-14", category: "dairy" },
    ]);
    ledger.addFromOrder([
      { name: "milk", qty: 1, unit: "gal", expiry: "2026-04-21", category: "dairy" },
    ]);
    const state = ledger.getState();
    const milkRows = state.filter((r) => r.name === "milk");
    expect(milkRows.length).toBe(2);
  });

  // -- Deducting meals -----------------------------------------------------

  test("deductMeal decreases inventory correctly", () => {
    ledger.addFromOrder(sampleOrder);
    ledger.deductMeal([
      { name: "chicken breast", qty: 1.5, unit: "lb", meal_label: "lunch 2026-04-07" },
      { name: "rice", qty: 1, unit: "lb" },
    ]);
    const state = ledger.getState();
    const chicken = state.find((r) => r.name === "chicken breast");
    expect(chicken!.qty).toBe(2.5);
    const rice = state.find((r) => r.name === "rice");
    expect(rice!.qty).toBe(4);
  });

  test("deductMeal uses FIFO by expiry date", () => {
    ledger.addFromOrder([
      { name: "milk", qty: 0.5, unit: "gal", expiry: "2026-04-10", category: "dairy" },
      { name: "milk", qty: 1, unit: "gal", expiry: "2026-04-17", category: "dairy" },
    ]);
    ledger.deductMeal([{ name: "milk", qty: 0.75, unit: "gal" }]);
    const state = ledger.getState();
    const milks = state.filter((r) => r.name === "milk");
    expect(milks[0].qty).toBe(0);
    expect(milks[1].qty).toBe(0.75);
  });

  test("deductMeal logs adjustments with meal label", () => {
    ledger.addFromOrder(sampleOrder);
    ledger.deductMeal([
      { name: "rice", qty: 2, unit: "lb", meal_label: "dinner 2026-04-07" },
    ]);
    const adj = ledger.getAdjustments();
    const mealAdj = adj.filter((a) => a.reason.startsWith("meal:"));
    expect(mealAdj.length).toBe(1);
    expect(mealAdj[0].delta).toBe(-2);
    expect(mealAdj[0].reason).toBe("meal:dinner 2026-04-07");
  });

  // -- Negative stock ------------------------------------------------------

  test("items below zero qty are flagged", () => {
    ledger.addFromOrder([
      { name: "butter", qty: 1, unit: "tbsp", expiry: "2026-05-01", category: "dairy" },
    ]);
    ledger.deductMeal([{ name: "butter", qty: 3, unit: "tbsp" }]);
    const neg = ledger.getNegativeStock();
    expect(neg.length).toBe(1);
    expect(neg[0].name).toBe("butter");
    expect(neg[0].qty).toBe(-2);
  });

  test("deducting unknown item creates negative row", () => {
    ledger.deductMeal([{ name: "sriracha", qty: 1, unit: "tbsp" }]);
    const neg = ledger.getNegativeStock();
    expect(neg.length).toBe(1);
    expect(neg[0].name).toBe("sriracha");
    expect(neg[0].qty).toBe(-1);
  });

  // -- Expired items -------------------------------------------------------

  test("getExpired detects items past expiry", () => {
    ledger.addFromOrder([
      { name: "yogurt", qty: 2, unit: "ct", expiry: "2026-04-05", category: "dairy" },
      { name: "rice", qty: 5, unit: "lb", expiry: "2027-01-01", category: "grain" },
    ]);
    const expired = ledger.getExpired("2026-04-07");
    expect(expired.length).toBe(1);
    expect(expired[0].name).toBe("yogurt");
  });

  test("getExpired excludes items expiring on the reference date", () => {
    ledger.addFromOrder([
      { name: "milk", qty: 1, unit: "gal", expiry: "2026-04-07", category: "dairy" },
    ]);
    const expired = ledger.getExpired("2026-04-07");
    expect(expired.length).toBe(0);
  });

  test("getExpired excludes fully consumed items", () => {
    ledger.addFromOrder([
      { name: "yogurt", qty: 1, unit: "ct", expiry: "2026-04-05", category: "dairy" },
    ]);
    ledger.deductMeal([{ name: "yogurt", qty: 1, unit: "ct" }]);
    const expired = ledger.getExpired("2026-04-07");
    expect(expired.length).toBe(0);
  });

  // -- Low stock -----------------------------------------------------------

  test("getLowStock returns items at or below threshold", () => {
    ledger.addFromOrder(sampleOrder);
    const low = ledger.getLowStock(2);
    const names = low.map((r) => r.name);
    expect(names).toContain("milk");
    expect(names).toContain("broccoli");
    expect(names).not.toContain("rice");
  });

  // -- Leftovers -----------------------------------------------------------

  test("addLeftover tracks leftover components", () => {
    ledger.addLeftover("chicken soup", "batch cook sunday", 6, "2026-04-05");
    const status = ledger.getLeftoverStatus("2026-04-06");
    expect(status.length).toBe(1);
    expect(status[0].component).toBe("chicken soup");
    expect(status[0].servings).toBe(6);
    expect(status[0].days_since_made).toBe(1);
    expect(status[0].days_until_unsafe).toBe(3);
    expect(status[0].is_expired).toBe(false);
  });

  test("consumeLeftover deducts servings", () => {
    ledger.addLeftover("pasta bake", "tuesday dinner", 4, "2026-04-06");
    ledger.consumeLeftover("pasta bake", 1);
    const status = ledger.getLeftoverStatus("2026-04-07");
    expect(status.length).toBe(1);
    expect(status[0].servings).toBe(3);
  });

  test("consumeLeftover logs adjustment", () => {
    ledger.addLeftover("pasta bake", "tuesday dinner", 4, "2026-04-06");
    ledger.consumeLeftover("pasta bake", 2);
    const adj = ledger.getAdjustments();
    const consumeAdj = adj.find((a) => a.reason === "leftover:consumed");
    expect(consumeAdj).toBeDefined();
    expect(consumeAdj!.delta).toBe(-2);
  });

  test("leftover aging: 4-day shelf life marks items unsafe", () => {
    ledger.addLeftover("chili", "sunday batch", 5, "2026-04-01");
    const day4 = ledger.getLeftoverStatus("2026-04-05");
    expect(day4[0].days_until_unsafe).toBe(0);
    expect(day4[0].is_expired).toBe(false);
    const day5 = ledger.getLeftoverStatus("2026-04-06");
    expect(day5[0].days_until_unsafe).toBe(-1);
    expect(day5[0].is_expired).toBe(true);
  });

  test("fully consumed leftovers do not appear in status", () => {
    ledger.addLeftover("soup", "monday", 2, "2026-04-05");
    ledger.consumeLeftover("soup", 2);
    const status = ledger.getLeftoverStatus("2026-04-07");
    expect(status.length).toBe(0);
  });

  // -- Full state snapshot -------------------------------------------------

  test("getState returns complete pantry snapshot", () => {
    ledger.addFromOrder(sampleOrder);
    ledger.deductMeal([{ name: "eggs", qty: 3, unit: "ct" }]);
    const state = ledger.getState();
    expect(state.length).toBe(5);
    const eggs = state.find((r) => r.name === "eggs");
    expect(eggs!.qty).toBe(9);
  });

  // -- Photo deduction -----------------------------------------------------

  test("applyPhotoDeduction deducts matching pantry items for home_inventory", () => {
    ledger.addFromOrder([
      { name: "chicken breast", qty: 4, unit: "lb", expiry: "2026-04-12", category: "protein" },
      { name: "rice", qty: 5, unit: "lb", expiry: "2027-01-01", category: "grain" },
    ]);

    const estimate: MealEstimate = {
      image_ref: "img-001",
      person_id: "p1",
      timestamp: new Date().toISOString(),
      is_food: true,
      source: "home_inventory",
      deduct_from_pantry: true,
      items: [
        {
          name: "chicken",
          portion_description: "1 breast",
          calories: 280,
          protein_g: 40,
          carbs_g: 0,
          fat_g: 12,
          confidence: 0.9,
        },
      ],
      total_calories: 280,
      total_protein_g: 40,
      total_carbs_g: 0,
      total_fat_g: 12,
      overall_confidence: 0.9,
      nutrition_sources: ["vision_estimate"],
      clarification_needed: false,
    };

    ledger.applyPhotoDeduction(estimate);

    const state = ledger.getState();
    const chicken = state.find((r) => r.name === "chicken breast");
    // Should have been deducted by 1 unit
    expect(chicken!.qty).toBe(3);

    // Should have logged a photo-based adjustment
    const adj = ledger.getAdjustments();
    const photoAdj = adj.find((a) => a.reason.includes("photo:"));
    expect(photoAdj).toBeDefined();
  });

  test("applyPhotoDeduction ignores non-home_inventory sources", () => {
    ledger.addFromOrder([
      { name: "chicken breast", qty: 4, unit: "lb", expiry: "2026-04-12", category: "protein" },
    ]);

    const estimate: MealEstimate = {
      image_ref: "img-002",
      person_id: "p1",
      timestamp: new Date().toISOString(),
      is_food: true,
      source: "restaurant",
      deduct_from_pantry: false,
      items: [
        {
          name: "chicken",
          portion_description: "1 breast",
          calories: 280,
          protein_g: 40,
          carbs_g: 0,
          fat_g: 12,
          confidence: 0.9,
        },
      ],
      total_calories: 280,
      total_protein_g: 40,
      total_carbs_g: 0,
      total_fat_g: 12,
      overall_confidence: 0.9,
      nutrition_sources: ["restaurant_menu"],
      clarification_needed: false,
    };

    ledger.applyPhotoDeduction(estimate);

    const state = ledger.getState();
    const chicken = state.find((r) => r.name === "chicken breast");
    expect(chicken!.qty).toBe(4); // Unchanged
  });
});

// ---------------------------------------------------------------------------
// Cross-week persistence (file-backed)
// ---------------------------------------------------------------------------

describe("PantryLedger (file-backed persistence)", () => {
  beforeEach(() => cleanup());
  afterEach(() => cleanup());

  test("state persists across class instantiations", () => {
    const ledger1 = new PantryLedger(TEST_DB);
    ledger1.addFromOrder([
      { name: "chicken breast", qty: 4, unit: "lb", expiry: "2026-04-12", category: "protein" },
      { name: "rice", qty: 5, unit: "lb", expiry: "2027-01-01", category: "grain" },
    ]);
    ledger1.addLeftover("curry", "batch cook", 6, "2026-04-05");
    ledger1.close();

    const ledger2 = new PantryLedger(TEST_DB);
    const state = ledger2.getState();
    expect(state.length).toBe(2);
    expect(state.find((r) => r.name === "chicken breast")!.qty).toBe(4);

    ledger2.deductMeal([{ name: "rice", qty: 2, unit: "lb" }]);
    const rice = ledger2.getState().find((r) => r.name === "rice");
    expect(rice!.qty).toBe(3);

    const leftovers = ledger2.getLeftoverStatus("2026-04-08");
    expect(leftovers.length).toBe(1);
    expect(leftovers[0].component).toBe("curry");
    expect(leftovers[0].days_since_made).toBe(3);

    const adj = ledger2.getAdjustments();
    expect(adj.length).toBe(4);
    ledger2.close();
  });

  test("multiple sessions build cumulative adjustment log", () => {
    const l1 = new PantryLedger(TEST_DB);
    l1.addFromOrder([
      { name: "eggs", qty: 12, unit: "ct", expiry: "2026-04-20", category: "protein" },
    ]);
    l1.close();

    const l2 = new PantryLedger(TEST_DB);
    l2.deductMeal([{ name: "eggs", qty: 3, unit: "ct", meal_label: "breakfast mon" }]);
    l2.close();

    const l3 = new PantryLedger(TEST_DB);
    l3.deductMeal([{ name: "eggs", qty: 2, unit: "ct", meal_label: "breakfast tue" }]);
    const adj = l3.getAdjustments();
    expect(adj.length).toBe(3);
    expect(adj[0].reason).toBe("order");
    expect(adj[1].reason).toBe("meal:breakfast mon");
    expect(adj[2].reason).toBe("meal:breakfast tue");
    const eggs = l3.getState().find((r) => r.name === "eggs");
    expect(eggs!.qty).toBe(7);
    l3.close();
  });
});
