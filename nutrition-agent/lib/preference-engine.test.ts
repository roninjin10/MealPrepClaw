import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { PreferenceEngine } from "./preference-engine";
import type { ScoringMealPlan } from "./preference-engine";

describe("PreferenceEngine", () => {
  let engine: PreferenceEngine;

  beforeEach(() => {
    engine = new PreferenceEngine(":memory:");
  });

  afterEach(() => {
    engine.close();
  });

  // -- Explicit preferences ------------------------------------------------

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

  // -- Observations & tentative tier ---------------------------------------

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
      expect(pref!.source).toBe("tentative");
    });
  });

  // -- Promotion logic -----------------------------------------------------

  describe("promotePreferences", () => {
    it("promotes to inferred after 3+ consistent observations", () => {
      engine.recordObservation("prefers:protein_source", "salmon");
      engine.recordObservation("prefers:protein_source", "salmon");
      engine.recordObservation("prefers:protein_source", "salmon");

      const promoted = engine.promotePreferences();
      expect(promoted).toBe(1);

      const pref = engine.getPreference("prefers:protein_source");
      expect(pref!.source).toBe("inferred");
      expect(pref!.confidence).toBe(1.0);
      expect(pref!.value).toBe("salmon");
    });

    it("promotes with confidence equal to agreement ratio", () => {
      engine.recordObservation("likes:cuisine", "thai");
      engine.recordObservation("likes:cuisine", "thai");
      engine.recordObservation("likes:cuisine", "thai");
      engine.recordObservation("likes:cuisine", "thai");
      engine.recordObservation("likes:cuisine", "japanese");

      const promoted = engine.promotePreferences();
      expect(promoted).toBe(1);

      const pref = engine.getPreference("likes:cuisine");
      expect(pref!.source).toBe("inferred");
      expect(pref!.confidence).toBe(0.8);
      expect(pref!.value).toBe("thai");
    });

    it("does NOT promote when below 80% agreement", () => {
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

  // -- getAll --------------------------------------------------------------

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

  // -- Scoring -------------------------------------------------------------

  describe("scoreAgainst", () => {
    it("returns 1.0 when no preferences exist", () => {
      const plan: ScoringMealPlan = {
        meals: [{ name: "Salad", ingredients: ["lettuce", "tomato"] }],
      };
      expect(engine.scoreAgainst(plan)).toBe(1.0);
    });

    it("returns 0 when allergy hard constraint is violated", () => {
      engine.recordExplicit("allergy:peanuts", "peanuts");

      const plan: ScoringMealPlan = {
        meals: [
          { name: "Pad Thai", ingredients: ["noodles", "peanuts", "tofu"] },
        ],
      };
      expect(engine.scoreAgainst(plan)).toBe(0);
    });

    it("returns 0 when forbidden food hard constraint is violated", () => {
      engine.recordExplicit("forbidden:alcohol", "alcohol");

      const plan: ScoringMealPlan = {
        meals: [
          { name: "Beer Battered Fish", ingredients: ["cod", "alcohol", "flour"] },
        ],
      };
      expect(engine.scoreAgainst(plan)).toBe(0);
    });

    it("returns 0 for allergen substring match in ingredients", () => {
      engine.recordExplicit("allergy:peanut", "peanut");

      const plan: ScoringMealPlan = {
        meals: [
          { name: "Cookies", ingredients: ["flour", "peanut butter", "sugar"] },
        ],
      };
      expect(engine.scoreAgainst(plan)).toBe(0);
    });

    it("returns 1.0 when all soft preferences are satisfied", () => {
      engine.recordExplicit("prefers:protein_source", "chicken");
      engine.recordExplicit("likes:cuisine", "mediterranean");

      const plan: ScoringMealPlan = {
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

      const plan: ScoringMealPlan = {
        meals: [
          {
            name: "Beef Pasta",
            ingredients: ["beef", "pasta", "tomato sauce"],
          },
        ],
      };
      const score = engine.scoreAgainst(plan);
      expect(score).toBeLessThan(1.0);
      expect(score).toBe(0);
    });

    it("scores partially matching plans between 0 and 1", () => {
      engine.recordExplicit("prefers:protein_source", "chicken");
      engine.recordExplicit("prefers:grain", "rice");

      const plan: ScoringMealPlan = {
        meals: [
          {
            name: "Chicken Pasta",
            ingredients: ["chicken", "pasta", "cream"],
          },
        ],
      };
      const score = engine.scoreAgainst(plan);
      expect(score).toBe(0.5);
    });

    it("weights soft preferences by confidence", () => {
      engine.recordExplicit("prefers:protein_source", "chicken");
      engine.recordObservation("prefers:grain", "rice");

      const plan: ScoringMealPlan = {
        meals: [
          {
            name: "Chicken with Quinoa",
            ingredients: ["chicken", "quinoa"],
          },
        ],
      };

      const score = engine.scoreAgainst(plan);
      expect(score).toBeGreaterThan(0.7);
      expect(score).toBeLessThan(0.8);
    });

    it("hard constraints override all soft preference matches", () => {
      engine.recordExplicit("allergy:nuts", "nuts");
      engine.recordExplicit("prefers:protein_source", "chicken");
      engine.recordExplicit("likes:cuisine", "thai");

      const plan: ScoringMealPlan = {
        meals: [
          {
            name: "Thai Chicken with Cashews",
            ingredients: ["chicken", "cashew nuts", "basil"],
            tags: ["thai"],
          },
        ],
      };
      expect(engine.scoreAgainst(plan)).toBe(0);
    });

    it("avoids preference reduces score when ingredient is present", () => {
      engine.recordExplicit("avoids:ingredient", "cilantro");

      const plan: ScoringMealPlan = {
        meals: [
          {
            name: "Burrito Bowl",
            ingredients: ["rice", "beans", "cilantro", "salsa"],
          },
        ],
      };

      const score = engine.scoreAgainst(plan);
      expect(score).toBe(0);
    });

    it("diet preference checks tags", () => {
      engine.recordExplicit("diet:type", "vegetarian");

      const planGood: ScoringMealPlan = {
        meals: [
          {
            name: "Veggie Stir Fry",
            ingredients: ["tofu", "broccoli", "soy sauce"],
            tags: ["vegetarian"],
          },
        ],
      };

      const planBad: ScoringMealPlan = {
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

  // -- Autonomy mode -------------------------------------------------------

  describe("autonomy mode", () => {
    it("defaults to approve_checkout", () => {
      expect(engine.getAutonomyMode()).toBe("approve_checkout");
    });

    it("can be set and retrieved", () => {
      engine.setAutonomyMode("autopilot");
      expect(engine.getAutonomyMode()).toBe("autopilot");
    });

    it("shouldPromoteAutonomy returns false with fewer than 5 approvals", () => {
      for (let i = 0; i < 4; i++) {
        engine.recordApproval(`plan-${i}`, true);
      }
      expect(engine.shouldPromoteAutonomy()).toBe(false);
    });

    it("shouldPromoteAutonomy returns true when last 5 accepted without changes", () => {
      for (let i = 0; i < 5; i++) {
        engine.recordApproval(`plan-${i}`, true);
      }
      expect(engine.shouldPromoteAutonomy()).toBe(true);
    });

    it("shouldPromoteAutonomy returns false if any of last 5 had changes", () => {
      for (let i = 0; i < 4; i++) {
        engine.recordApproval(`plan-${i}`, true);
      }
      engine.recordApproval("plan-4", false); // modified
      expect(engine.shouldPromoteAutonomy()).toBe(false);
    });

    it("shouldPromoteAutonomy considers only the most recent 5", () => {
      // First 2 with changes
      engine.recordApproval("plan-old-1", false);
      engine.recordApproval("plan-old-2", false);
      // Then 5 clean
      for (let i = 0; i < 5; i++) {
        engine.recordApproval(`plan-${i}`, true);
      }
      expect(engine.shouldPromoteAutonomy()).toBe(true);
    });
  });

  // -- Integration: full workflow ------------------------------------------

  describe("full workflow", () => {
    it("demonstrates the 3-tier lifecycle", () => {
      engine.recordExplicit("allergy:shellfish", "shellfish");

      engine.recordObservation("prefers:protein_source", "chicken");
      let pref = engine.getPreference("prefers:protein_source");
      expect(pref!.source).toBe("tentative");

      engine.recordObservation("prefers:protein_source", "chicken");
      engine.recordObservation("prefers:protein_source", "chicken");

      const promoted = engine.promotePreferences();
      expect(promoted).toBe(1);

      pref = engine.getPreference("prefers:protein_source");
      expect(pref!.source).toBe("inferred");
      expect(pref!.confidence).toBe(1.0);

      const goodPlan: ScoringMealPlan = {
        meals: [
          {
            name: "Grilled Chicken Salad",
            ingredients: ["chicken", "lettuce", "tomato"],
          },
        ],
      };

      const badPlan: ScoringMealPlan = {
        meals: [
          {
            name: "Shrimp Scampi",
            ingredients: ["shrimp", "shellfish", "garlic", "pasta"],
          },
        ],
      };

      expect(engine.scoreAgainst(goodPlan)).toBe(1.0);
      expect(engine.scoreAgainst(badPlan)).toBe(0);
    });
  });
});
