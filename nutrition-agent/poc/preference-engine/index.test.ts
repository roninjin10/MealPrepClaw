import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { PreferenceEngine } from "./engine";
import type { MealPlan } from "./engine";

describe("PreferenceEngine", () => {
  let engine: PreferenceEngine;

  beforeEach(() => {
    engine = new PreferenceEngine(":memory:");
  });

  afterEach(() => {
    engine.close();
  });

  // ── Explicit preferences ───────────────────────────────────────────

  describe("recordExplicit", () => {
    it("stores explicit preference with confidence 1.0", () => {
      engine.recordExplicit("allergy:peanuts", "peanuts");

      const pref = engine.getPreference("allergy:peanuts");
      expect(pref).not.toBeNull();
      expect(pref!.confidence).toBe(1.0);
      expect(pref!.source).toBe("explicit");
      expect(pref!.value).toBe("peanuts");
    });

    it("overwrites previous value but keeps explicit source", () => {
      engine.recordExplicit("diet:type", "keto");
      engine.recordExplicit("diet:type", "paleo");

      const pref = engine.getPreference("diet:type");
      expect(pref!.value).toBe("paleo");
      expect(pref!.source).toBe("explicit");
      expect(pref!.confidence).toBe(1.0);
    });

    it("is never demoted by observations", () => {
      engine.recordExplicit("allergy:shellfish", "shellfish");

      // Record several conflicting observations
      engine.recordObservation("allergy:shellfish", "none");
      engine.recordObservation("allergy:shellfish", "none");
      engine.recordObservation("allergy:shellfish", "none");
      engine.promotePreferences();

      const pref = engine.getPreference("allergy:shellfish");
      expect(pref!.source).toBe("explicit");
      expect(pref!.confidence).toBe(1.0);
      expect(pref!.value).toBe("shellfish");
    });
  });

  // ── Observations & tentative tier ──────────────────────────────────

  describe("recordObservation", () => {
    it("creates tentative preference from single observation", () => {
      engine.recordObservation("prefers:protein_source", "chicken");

      const pref = engine.getPreference("prefers:protein_source");
      expect(pref).not.toBeNull();
      expect(pref!.source).toBe("tentative");
      expect(pref!.value).toBe("chicken");
      expect(pref!.confidence).toBeLessThan(1.0);
    });

    it("tracks observation_count across multiple observations", () => {
      engine.recordObservation("prefers:cuisine", "italian");
      engine.recordObservation("prefers:cuisine", "italian");

      const pref = engine.getPreference("prefers:cuisine");
      expect(pref!.observation_count).toBe(2);
      expect(pref!.source).toBe("tentative"); // not enough for promotion yet
    });
  });

  // ── Promotion logic ────────────────────────────────────────────────

  describe("promotePreferences", () => {
    it("promotes to inferred after 3+ consistent observations", () => {
      engine.recordObservation("prefers:protein_source", "salmon");
      engine.recordObservation("prefers:protein_source", "salmon");
      engine.recordObservation("prefers:protein_source", "salmon");

      const promoted = engine.promotePreferences();
      expect(promoted).toBe(1);

      const pref = engine.getPreference("prefers:protein_source");
      expect(pref!.source).toBe("inferred");
      expect(pref!.confidence).toBe(1.0); // 3/3 = 100% agreement
      expect(pref!.value).toBe("salmon");
    });

    it("promotes with confidence equal to agreement ratio", () => {
      // 4 out of 5 agree => 0.8
      engine.recordObservation("likes:cuisine", "thai");
      engine.recordObservation("likes:cuisine", "thai");
      engine.recordObservation("likes:cuisine", "thai");
      engine.recordObservation("likes:cuisine", "thai");
      engine.recordObservation("likes:cuisine", "japanese");

      const promoted = engine.promotePreferences();
      expect(promoted).toBe(1);

      const pref = engine.getPreference("likes:cuisine");
      expect(pref!.source).toBe("inferred");
      expect(pref!.confidence).toBe(0.8); // 4/5
      expect(pref!.value).toBe("thai");
    });

    it("does NOT promote when below 80% agreement", () => {
      // 2 out of 4 agree => 0.5 (below threshold)
      engine.recordObservation("prefers:grain", "rice");
      engine.recordObservation("prefers:grain", "rice");
      engine.recordObservation("prefers:grain", "quinoa");
      engine.recordObservation("prefers:grain", "pasta");

      const promoted = engine.promotePreferences();
      expect(promoted).toBe(0);

      const pref = engine.getPreference("prefers:grain");
      expect(pref!.source).toBe("tentative");
    });

    it("does NOT promote with only 2 observations even if consistent", () => {
      engine.recordObservation("prefers:vegetable", "broccoli");
      engine.recordObservation("prefers:vegetable", "broccoli");

      const promoted = engine.promotePreferences();
      expect(promoted).toBe(0);

      const pref = engine.getPreference("prefers:vegetable");
      expect(pref!.source).toBe("tentative");
    });

    it("promotes multiple preferences at once", () => {
      for (let i = 0; i < 3; i++) {
        engine.recordObservation("likes:spice_level", "medium");
        engine.recordObservation("prefers:cooking_method", "grilled");
      }

      const promoted = engine.promotePreferences();
      expect(promoted).toBe(2);
    });
  });

  // ── getAll ─────────────────────────────────────────────────────────

  describe("getAll", () => {
    it("returns all preferences when no minConfidence specified", () => {
      engine.recordExplicit("allergy:gluten", "gluten");
      engine.recordObservation("prefers:fruit", "apple");

      const all = engine.getAll();
      expect(all.length).toBe(2);
    });

    it("filters by minConfidence", () => {
      engine.recordExplicit("allergy:dairy", "dairy");
      engine.recordObservation("prefers:fruit", "banana");

      const highConf = engine.getAll(0.5);
      expect(highConf.length).toBe(1);
      expect(highConf[0].key).toBe("allergy:dairy");
    });
  });

  // ── Scoring ────────────────────────────────────────────────────────

  describe("scoreAgainst", () => {
    it("returns 1.0 when no preferences exist", () => {
      const plan: MealPlan = {
        meals: [{ name: "Salad", ingredients: ["lettuce", "tomato"] }],
      };
      expect(engine.scoreAgainst(plan)).toBe(1.0);
    });

    it("returns 0 when allergy hard constraint is violated", () => {
      engine.recordExplicit("allergy:peanuts", "peanuts");

      const plan: MealPlan = {
        meals: [
          { name: "Pad Thai", ingredients: ["noodles", "peanuts", "tofu"] },
        ],
      };
      expect(engine.scoreAgainst(plan)).toBe(0);
    });

    it("returns 0 when forbidden food hard constraint is violated", () => {
      engine.recordExplicit("forbidden:alcohol", "alcohol");

      const plan: MealPlan = {
        meals: [
          { name: "Beer Battered Fish", ingredients: ["cod", "alcohol", "flour"] },
        ],
      };
      expect(engine.scoreAgainst(plan)).toBe(0);
    });

    it("returns 0 for allergen substring match in ingredients", () => {
      engine.recordExplicit("allergy:peanut", "peanut");

      const plan: MealPlan = {
        meals: [
          { name: "Cookies", ingredients: ["flour", "peanut butter", "sugar"] },
        ],
      };
      expect(engine.scoreAgainst(plan)).toBe(0);
    });

    it("returns 1.0 when all soft preferences are satisfied", () => {
      engine.recordExplicit("prefers:protein_source", "chicken");
      engine.recordExplicit("likes:cuisine", "mediterranean");

      const plan: MealPlan = {
        meals: [
          {
            name: "Greek Chicken Bowl",
            ingredients: ["chicken", "rice", "feta"],
            tags: ["mediterranean"],
          },
        ],
      };
      expect(engine.scoreAgainst(plan)).toBe(1.0);
    });

    it("penalizes plans that violate soft preferences", () => {
      engine.recordExplicit("prefers:protein_source", "chicken");
      engine.recordExplicit("prefers:grain", "rice");

      const plan: MealPlan = {
        meals: [
          {
            name: "Beef Pasta",
            ingredients: ["beef", "pasta", "tomato sauce"],
          },
        ],
      };
      // Neither chicken nor rice present => score < 1.0
      const score = engine.scoreAgainst(plan);
      expect(score).toBeLessThan(1.0);
      expect(score).toBe(0); // neither preference satisfied
    });

    it("scores partially matching plans between 0 and 1", () => {
      engine.recordExplicit("prefers:protein_source", "chicken");
      engine.recordExplicit("prefers:grain", "rice");

      const plan: MealPlan = {
        meals: [
          {
            name: "Chicken Pasta",
            ingredients: ["chicken", "pasta", "cream"],
          },
        ],
      };
      // chicken matches, rice doesn't => 0.5
      const score = engine.scoreAgainst(plan);
      expect(score).toBe(0.5);
    });

    it("weights soft preferences by confidence", () => {
      // Explicit preference (confidence 1.0) satisfied
      engine.recordExplicit("prefers:protein_source", "chicken");

      // Tentative preference (confidence 0.3) not satisfied
      engine.recordObservation("prefers:grain", "rice");

      const plan: MealPlan = {
        meals: [
          {
            name: "Chicken with Quinoa",
            ingredients: ["chicken", "quinoa"],
          },
        ],
      };

      const score = engine.scoreAgainst(plan);
      // chicken satisfied (weight 1.0), rice not satisfied (weight 0.3)
      // score = 1.0 / (1.0 + 0.3) ≈ 0.769
      expect(score).toBeGreaterThan(0.7);
      expect(score).toBeLessThan(0.8);
    });

    it("hard constraints override all soft preference matches", () => {
      engine.recordExplicit("allergy:nuts", "nuts");
      engine.recordExplicit("prefers:protein_source", "chicken");
      engine.recordExplicit("likes:cuisine", "thai");

      const plan: MealPlan = {
        meals: [
          {
            name: "Thai Chicken with Cashews",
            ingredients: ["chicken", "cashew nuts", "basil"],
            tags: ["thai"],
          },
        ],
      };
      // Even though soft prefs match perfectly, the allergy kills it
      expect(engine.scoreAgainst(plan)).toBe(0);
    });

    it("avoids preference reduces score when ingredient is present", () => {
      engine.recordExplicit("avoids:ingredient", "cilantro");

      const plan: MealPlan = {
        meals: [
          {
            name: "Burrito Bowl",
            ingredients: ["rice", "beans", "cilantro", "salsa"],
          },
        ],
      };

      const score = engine.scoreAgainst(plan);
      expect(score).toBe(0); // avoids check fails => not satisfied
    });

    it("diet preference checks tags", () => {
      engine.recordExplicit("diet:type", "vegetarian");

      const planGood: MealPlan = {
        meals: [
          {
            name: "Veggie Stir Fry",
            ingredients: ["tofu", "broccoli", "soy sauce"],
            tags: ["vegetarian"],
          },
        ],
      };

      const planBad: MealPlan = {
        meals: [
          {
            name: "Steak",
            ingredients: ["beef", "salt"],
            tags: ["carnivore"],
          },
        ],
      };

      expect(engine.scoreAgainst(planGood)).toBe(1.0);
      expect(engine.scoreAgainst(planBad)).toBe(0);
    });
  });

  // ── Integration: full workflow ─────────────────────────────────────

  describe("full workflow", () => {
    it("demonstrates the 3-tier lifecycle", () => {
      // User explicitly states allergy
      engine.recordExplicit("allergy:shellfish", "shellfish");

      // System observes user selecting chicken meals repeatedly
      engine.recordObservation("prefers:protein_source", "chicken");
      let pref = engine.getPreference("prefers:protein_source");
      expect(pref!.source).toBe("tentative");

      engine.recordObservation("prefers:protein_source", "chicken");
      engine.recordObservation("prefers:protein_source", "chicken");

      // Promote — should upgrade to inferred
      const promoted = engine.promotePreferences();
      expect(promoted).toBe(1);

      pref = engine.getPreference("prefers:protein_source");
      expect(pref!.source).toBe("inferred");
      expect(pref!.confidence).toBe(1.0);

      // Score a plan
      const goodPlan: MealPlan = {
        meals: [
          {
            name: "Grilled Chicken Salad",
            ingredients: ["chicken", "lettuce", "tomato"],
          },
        ],
      };

      const badPlan: MealPlan = {
        meals: [
          {
            name: "Shrimp Scampi",
            ingredients: ["shrimp", "shellfish", "garlic", "pasta"],
          },
        ],
      };

      expect(engine.scoreAgainst(goodPlan)).toBe(1.0);
      expect(engine.scoreAgainst(badPlan)).toBe(0); // shellfish allergy
    });
  });
});
