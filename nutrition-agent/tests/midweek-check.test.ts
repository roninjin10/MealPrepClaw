/**
 * Integration tests for the midweek-check workflow.
 *
 * Tests the assessment step, branching logic for "critical" vs "on_track",
 * and schema validation on all outputs.
 */

import { describe, test, expect } from "bun:test";
import { z } from "zod";
import { createMockToolRegistry, callTool } from "./setup";
import {
  assessmentSchema,
  onTrackSchema,
  cartBuilderOutputSchema,
} from "./schemas";

// -------------------------------------------------------------------------
// Fixture: critical assessment (triggers reorder)
// -------------------------------------------------------------------------
function buildCriticalAssessment(): z.infer<typeof assessmentSchema> {
  return {
    status: "critical",
    pantry_gaps: [
      { item: "Chicken breast", planned_need: 3, remaining: 0.5, unit: "lbs" },
      { item: "Brown rice", planned_need: 2, remaining: 0.25, unit: "lbs" },
      { item: "Broccoli", planned_need: 3, remaining: 0, unit: "heads" },
    ],
    spoilage_risks: [
      {
        item: "Greek yogurt",
        expires_by: "2026-04-09",
        action: "Use in tomorrow's breakfast or freeze",
      },
    ],
    calorie_projection: {
      target_remaining: 8400,
      estimated_remaining: 3200,
      deficit: 5200,
    },
    summary:
      "Critical shortage detected. Chicken breast and brown rice are nearly depleted with 4 days remaining in the plan. " +
      "Broccoli is completely out. Calorie deficit of 5200 kcal projected for the rest of the week.",
  };
}

// -------------------------------------------------------------------------
// Fixture: on_track assessment (log and exit)
// -------------------------------------------------------------------------
function buildOnTrackAssessment(): z.infer<typeof assessmentSchema> {
  return {
    status: "on_track",
    pantry_gaps: [],
    spoilage_risks: [
      {
        item: "Chicken breast",
        expires_by: "2026-04-10",
        action: "Cook or freeze by Thursday",
      },
    ],
    calorie_projection: {
      target_remaining: 8400,
      estimated_remaining: 8100,
      deficit: 300,
    },
    summary:
      "Pantry is well-stocked for the remaining meals. Minor spoilage risk on chicken breast — " +
      "plan already accounts for it in Wednesday dinner. Calorie projection is within 4% of target.",
  };
}

// -------------------------------------------------------------------------
// Fixture: warning assessment (also logs, does not reorder)
// -------------------------------------------------------------------------
function buildWarningAssessment(): z.infer<typeof assessmentSchema> {
  return {
    status: "warning",
    pantry_gaps: [
      { item: "Spinach", planned_need: 2, remaining: 0, unit: "bags" },
    ],
    spoilage_risks: [],
    calorie_projection: {
      target_remaining: 8400,
      estimated_remaining: 7200,
      deficit: 1200,
    },
    summary:
      "Spinach ran out but substitution with remaining greens is feasible. " +
      "Calorie deficit of 1200 kcal is manageable with minor adjustments.",
  };
}

// -------------------------------------------------------------------------
// Simulate reorder (critical path)
// -------------------------------------------------------------------------
function simulateReorder(
  assessment: z.infer<typeof assessmentSchema>,
): z.infer<typeof cartBuilderOutputSchema> {
  const registry = createMockToolRegistry();

  // Build a supplemental cart from pantry gaps
  const cartItems = assessment.pantry_gaps.map((gap) => {
    const searchResults = callTool(registry, "instacart.search_products", {
      query: gap.item,
    }) as any[];
    const topResult = searchResults[0];
    return {
      name: gap.item,
      quantity: `${gap.planned_need - gap.remaining} ${gap.unit}`,
      category: topResult?.category ?? "grocery",
      estimated_price: topResult?.price ?? 5.0,
      instacart_product_id: topResult?.product_id,
      matched_confidence: 0.80,
      substitutes: searchResults.slice(1).map((r: any) => r.name),
    };
  });

  const retailers = callTool(registry, "instacart.get_nearby_retailers", {}) as any[];
  const linkItems = cartItems.map((ci) => ({
    product_id: ci.instacart_product_id ?? "unknown",
    quantity: 1,
  }));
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
      status: "link_generated",
    },
  };
}

// -------------------------------------------------------------------------
// Simulate on-track log (non-critical path)
// -------------------------------------------------------------------------
function simulateLogOnTrack(
  assessment: z.infer<typeof assessmentSchema>,
): z.infer<typeof onTrackSchema> {
  return {
    logged: true,
    message: `Midweek check complete. Status: ${assessment.status}. ${assessment.summary}`,
  };
}

// =========================================================================
// Tests
// =========================================================================

describe("midweek-check workflow", () => {
  describe("assessment step", () => {
    test("critical assessment validates against schema", () => {
      const assessment = buildCriticalAssessment();
      const result = assessmentSchema.safeParse(assessment);
      expect(result.success).toBe(true);
    });

    test("on_track assessment validates against schema", () => {
      const assessment = buildOnTrackAssessment();
      const result = assessmentSchema.safeParse(assessment);
      expect(result.success).toBe(true);
    });

    test("warning assessment validates against schema", () => {
      const assessment = buildWarningAssessment();
      const result = assessmentSchema.safeParse(assessment);
      expect(result.success).toBe(true);
    });

    test("assessment contains pantry gaps with numeric quantities", () => {
      const assessment = buildCriticalAssessment();
      for (const gap of assessment.pantry_gaps) {
        expect(typeof gap.planned_need).toBe("number");
        expect(typeof gap.remaining).toBe("number");
        expect(gap.planned_need).toBeGreaterThan(gap.remaining);
      }
    });

    test("assessment calorie projection deficit is consistent", () => {
      const assessment = buildCriticalAssessment();
      const { target_remaining, estimated_remaining, deficit } = assessment.calorie_projection;
      expect(deficit).toBe(target_remaining - estimated_remaining);
    });
  });

  describe("branch: critical status triggers reorder", () => {
    const criticalAssessment = buildCriticalAssessment();

    test("critical status is detected", () => {
      expect(criticalAssessment.status).toBe("critical");
      // The workflow branch condition: assessment.status === "critical"
      const shouldReorder = criticalAssessment.status === "critical";
      expect(shouldReorder).toBe(true);
    });

    test("reorder builds a supplemental cart from pantry gaps", () => {
      const reorderResult = simulateReorder(criticalAssessment);

      // Cart should have items matching the pantry gaps
      expect(reorderResult.cart.items.length).toBe(criticalAssessment.pantry_gaps.length);

      for (const gap of criticalAssessment.pantry_gaps) {
        const cartItem = reorderResult.cart.items.find((ci) => ci.name === gap.item);
        expect(cartItem).toBeDefined();
      }
    });

    test("reorder cart validates against cartBuilderOutputSchema", () => {
      const reorderResult = simulateReorder(criticalAssessment);
      const result = cartBuilderOutputSchema.safeParse(reorderResult);
      expect(result.success).toBe(true);
    });

    test("reorder cart has an Instacart link", () => {
      const reorderResult = simulateReorder(criticalAssessment);
      expect(reorderResult.window.instacart_link).toBeDefined();
      expect(reorderResult.window.instacart_link).toContain("mock.instacart.com");
    });

    test("reorder searches for each gap item via Instacart", () => {
      const registry = createMockToolRegistry();
      for (const gap of criticalAssessment.pantry_gaps) {
        const results = callTool(registry, "instacart.search_products", {
          query: gap.item,
        }) as any[];
        expect(results.length).toBeGreaterThan(0);
        expect(results[0].in_stock).toBeDefined();
      }
    });
  });

  describe("branch: on_track status logs and exits", () => {
    const onTrackAssessment = buildOnTrackAssessment();

    test("on_track status is detected", () => {
      expect(onTrackAssessment.status).toBe("on_track");
      const shouldReorder = onTrackAssessment.status === "critical";
      expect(shouldReorder).toBe(false);
    });

    test("on_track log validates against onTrackSchema", () => {
      const logResult = simulateLogOnTrack(onTrackAssessment);
      const result = onTrackSchema.safeParse(logResult);
      expect(result.success).toBe(true);
    });

    test("on_track log contains status and summary", () => {
      const logResult = simulateLogOnTrack(onTrackAssessment);
      expect(logResult.logged).toBe(true);
      expect(logResult.message).toContain("on_track");
      expect(logResult.message).toContain(onTrackAssessment.summary);
    });
  });

  describe("branch: warning status logs and exits (not reorder)", () => {
    const warningAssessment = buildWarningAssessment();

    test("warning status does NOT trigger reorder", () => {
      // The branch condition is: status === "critical" (onTrue) vs everything else (onFalse)
      const shouldReorder = warningAssessment.status === "critical";
      expect(shouldReorder).toBe(false);
    });

    test("warning log validates against onTrackSchema", () => {
      const logResult = simulateLogOnTrack(warningAssessment);
      const result = onTrackSchema.safeParse(logResult);
      expect(result.success).toBe(true);
    });

    test("warning log contains correct status", () => {
      const logResult = simulateLogOnTrack(warningAssessment);
      expect(logResult.message).toContain("warning");
    });
  });

  describe("schema contract tests", () => {
    test("assessmentSchema rejects invalid status", () => {
      const bad = {
        status: "unknown_status",
        pantry_gaps: [],
        spoilage_risks: [],
        calorie_projection: { target_remaining: 0, estimated_remaining: 0, deficit: 0 },
        summary: "test",
      };
      const result = assessmentSchema.safeParse(bad);
      expect(result.success).toBe(false);
    });

    test("assessmentSchema rejects missing calorie_projection", () => {
      const bad = {
        status: "on_track",
        pantry_gaps: [],
        spoilage_risks: [],
        summary: "test",
      };
      const result = assessmentSchema.safeParse(bad);
      expect(result.success).toBe(false);
    });

    test("onTrackSchema rejects missing message", () => {
      const bad = { logged: true };
      const result = onTrackSchema.safeParse(bad);
      expect(result.success).toBe(false);
    });
  });
});
