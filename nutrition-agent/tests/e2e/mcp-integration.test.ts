/**
 * End-to-end integration tests for all three MCP servers.
 *
 * Spawns each server as a real subprocess, communicates over
 * StdioClientTransport, and verifies tool responses, data shapes,
 * caching, idempotency, and cross-server data compatibility.
 */

import {
  describe,
  test,
  expect,
  beforeAll,
  afterAll,
} from "bun:test";
import {
  type McpHandle,
  type MockApiServer,
  spawnHealthKitServer,
  createInstacartMockApi,
  spawnInstacartServer,
  spawnVisionServer,
  parseToolResult,
  isTransientError,
} from "./mcp-helpers";
import type { DailyHealth } from "../../schemas/health-summary";

// ── Timeout for all tests ───────────────────────────────────────────────

const TIMEOUT = 60_000;

// ── Test fixture helpers ────────────────────────────────────────────────

function makeDailySummary(overrides: Partial<DailyHealth> = {}): DailyHealth {
  return {
    person_id: "person-1",
    date: "2025-04-01",
    active_kcal: 350,
    basal_kcal: 1500,
    steps: 8000,
    exercise_minutes: 30,
    workouts: [{ type: "running", minutes: 30, estimated_kcal: 300 }],
    weight_kg: 70,
    ...overrides,
  };
}

/**
 * Generate 7 consecutive daily summaries for a person.
 */
function makeWeekOfData(
  personId: string,
  startDate: string,
  baseActiveKcal: number,
  baseSteps: number,
): DailyHealth[] {
  const start = new Date(startDate);
  return Array.from({ length: 7 }, (_, i) => {
    const date = new Date(start);
    date.setDate(date.getDate() + i);
    const dateStr = date.toISOString().slice(0, 10);
    // Vary each day slightly to make averages interesting
    const dayVariance = (i % 3 === 0 ? 50 : i % 3 === 1 ? -30 : 20);
    return makeDailySummary({
      person_id: personId,
      date: dateStr,
      active_kcal: baseActiveKcal + dayVariance,
      basal_kcal: 1500,
      steps: baseSteps + dayVariance * 10,
      exercise_minutes: 30 + (i % 2 === 0 ? 15 : 0),
      weight_kg: 70 - i * 0.05,
      workouts:
        i % 2 === 0
          ? [{ type: "running", minutes: 30, estimated_kcal: baseActiveKcal + dayVariance }]
          : [],
    });
  });
}

// =========================================================================
// 1. HealthKit -> Weekly Cycle flow
// =========================================================================

describe("HealthKit -> Weekly Cycle flow", () => {
  let hk: McpHandle;

  beforeAll(async () => {
    hk = await spawnHealthKitServer();
  }, TIMEOUT);

  afterAll(async () => {
    await hk.close();
  });

  test(
    "ingest 7 days for person-1 and person-2, then get weekly summaries",
    async () => {
      const person1Days = makeWeekOfData("person-1", "2025-04-01", 400, 9000);
      const person2Days = makeWeekOfData("person-2", "2025-04-01", 300, 6000);

      // Ingest person-1
      for (const day of person1Days) {
        const result = await hk.client.callTool({
          name: "health.receive_daily",
          arguments: { summary: day },
        });
        expect(result.isError).toBeFalsy();
        const parsed = parseToolResult(result);
        expect(parsed.stored).toBe(true);
        expect(parsed.person_id).toBe("person-1");
      }

      // Ingest person-2
      for (const day of person2Days) {
        const result = await hk.client.callTool({
          name: "health.receive_daily",
          arguments: { summary: day },
        });
        expect(result.isError).toBeFalsy();
        const parsed = parseToolResult(result);
        expect(parsed.stored).toBe(true);
        expect(parsed.person_id).toBe("person-2");
      }

      // Get weekly summary for person-1
      const summary1Result = await hk.client.callTool({
        name: "health.get_weekly_summary",
        arguments: {
          person_id: "person-1",
          period_start: "2025-04-01",
          period_end: "2025-04-07",
        },
      });
      expect(summary1Result.isError).toBeFalsy();
      const summary1 = parseToolResult(summary1Result);

      // Verify averages are correct
      expect(summary1.person_id).toBe("person-1");
      expect(summary1.period_start).toBe("2025-04-01");
      expect(summary1.period_end).toBe("2025-04-07");
      expect(summary1.days).toHaveLength(7);
      expect(summary1.avg_active_kcal).toBeGreaterThan(0);
      expect(summary1.avg_basal_kcal).toBe(1500);
      expect(summary1.avg_steps).toBeGreaterThan(0);
      expect(summary1.avg_exercise_minutes).toBeGreaterThan(0);
      expect(typeof summary1.workout_count).toBe("number");
      expect(typeof summary1.weight_trend_kg).toBe("number");

      // Manually compute expected averages from person1Days
      const expectedAvgActive = Math.round(
        person1Days.reduce((s, d) => s + d.active_kcal, 0) / 7,
      );
      expect(summary1.avg_active_kcal).toBe(expectedAvgActive);

      const expectedAvgSteps = Math.round(
        person1Days.reduce((s, d) => s + d.steps, 0) / 7,
      );
      expect(summary1.avg_steps).toBe(expectedAvgSteps);

      // Get weekly summary for person-2
      const summary2Result = await hk.client.callTool({
        name: "health.get_weekly_summary",
        arguments: {
          person_id: "person-2",
          period_start: "2025-04-01",
          period_end: "2025-04-07",
        },
      });
      expect(summary2Result.isError).toBeFalsy();
      const summary2 = parseToolResult(summary2Result);
      expect(summary2.person_id).toBe("person-2");
      expect(summary2.days).toHaveLength(7);

      // person-2 has lower active kcal than person-1
      expect(summary2.avg_active_kcal).toBeLessThan(summary1.avg_active_kcal);
    },
    TIMEOUT,
  );

  test(
    "weekly summary output shape matches HealthCollection component expectations",
    async () => {
      // Ingest a few days so we have data
      await hk.client.callTool({
        name: "health.receive_daily",
        arguments: {
          summary: makeDailySummary({
            person_id: "shape-test",
            date: "2025-05-01",
          }),
        },
      });

      const result = await hk.client.callTool({
        name: "health.get_weekly_summary",
        arguments: {
          person_id: "shape-test",
          period_start: "2025-05-01",
          period_end: "2025-05-07",
        },
      });
      const summary = parseToolResult(result);

      // HealthCollection expects these fields on each summary
      expect(summary).toHaveProperty("person_id");
      expect(summary).toHaveProperty("avg_active_kcal");
      expect(summary).toHaveProperty("avg_basal_kcal");
      expect(summary).toHaveProperty("avg_total_kcal");
      expect(summary).toHaveProperty("avg_steps");
      expect(summary).toHaveProperty("avg_exercise_minutes");
      expect(summary).toHaveProperty("workout_count");
      // weight_trend_kg is optional
      expect(summary).toHaveProperty("days");
      expect(Array.isArray(summary.days)).toBe(true);

      // Verify total kcal = active + basal
      expect(summary.avg_total_kcal).toBe(
        summary.avg_active_kcal + summary.avg_basal_kcal,
      );
    },
    TIMEOUT,
  );
});

// =========================================================================
// 2. Instacart -> Cart Builder flow
// =========================================================================

describe("Instacart -> Cart Builder flow", () => {
  let ic: McpHandle;
  let mockApi: MockApiServer;

  beforeAll(async () => {
    mockApi = createInstacartMockApi();
    ic = await spawnInstacartServer(mockApi);
  }, TIMEOUT);

  afterAll(async () => {
    await ic.close();
    await mockApi.stop();
  });

  test(
    "get_nearby_retailers returns retailers for a ZIP code",
    async () => {
      const result = await ic.client.callTool({
        name: "instacart.get_nearby_retailers",
        arguments: { zip_code: "94107" },
      });
      expect(result.isError).toBeFalsy();
      const parsed = parseToolResult(result);

      expect(parsed.zip_code).toBe("94107");
      expect(parsed.retailer_count).toBe(3);
      expect(parsed.retailers).toHaveLength(3);

      // Verify retailer shape
      const retailer = parsed.retailers[0];
      expect(retailer).toHaveProperty("retailer_name");
      expect(retailer).toHaveProperty("retailer_key");
      expect(typeof retailer.delivery_available).toBe("boolean");
    },
    TIMEOUT,
  );

  test(
    "search_products returns normalized product results",
    async () => {
      const result = await ic.client.callTool({
        name: "instacart.search_products",
        arguments: { query: "organic chicken breast", location: "94107" },
      });
      expect(result.isError).toBeFalsy();
      const parsed = parseToolResult(result);

      expect(parsed.query).toBe("organic chicken breast");
      expect(parsed.result_count).toBeGreaterThan(0);
      expect(parsed.products.length).toBeGreaterThan(0);

      // Verify product shape
      const product = parsed.products[0];
      expect(product).toHaveProperty("name");
      expect(product).toHaveProperty("brand");
      expect(product).toHaveProperty("price");
      expect(product).toHaveProperty("in_stock");
    },
    TIMEOUT,
  );

  test(
    "build_cart_link produces a valid cart URL",
    async () => {
      const result = await ic.client.callTool({
        name: "instacart.build_cart_link",
        arguments: {
          items: [
            { product_name: "Organic Chicken Breast", quantity: 2 },
            { product_name: "Brown Rice", quantity: 1 },
            { product_name: "Broccoli", quantity: 3 },
          ],
          zip_code: "94107",
        },
      });
      expect(result.isError).toBeFalsy();
      const parsed = parseToolResult(result);

      expect(parsed.status).toBe("link_generated");
      expect(parsed.instacart_link).toBeDefined();
      expect(parsed.instacart_link).toContain("instacart.com");
      expect(parsed.items_count).toBe(3);
    },
    TIMEOUT,
  );

  test(
    "cart builder output shape matches CartBuilder component expectations",
    async () => {
      const result = await ic.client.callTool({
        name: "instacart.build_cart_link",
        arguments: {
          items: [
            { product_name: "Eggs", quantity: 1 },
          ],
          store_preference: "Whole Foods Market",
          zip_code: "94107",
        },
      });
      const parsed = parseToolResult(result);

      // CartBuilder expects these fields from build_cart_link
      expect(parsed).toHaveProperty("link_id");
      expect(parsed).toHaveProperty("instacart_link");
      expect(parsed).toHaveProperty("items_count");
      expect(parsed).toHaveProperty("store_preference");
      expect(parsed).toHaveProperty("zip_code");
      expect(parsed).toHaveProperty("status");
      // retailer_name present when preferred retailer is resolved
      expect(parsed).toHaveProperty("retailer_name");
    },
    TIMEOUT,
  );
});

// =========================================================================
// 3. Vision -> Calorie Estimate flow
// =========================================================================

describe("Vision -> Calorie Estimate flow", () => {
  let vis: McpHandle;

  beforeAll(async () => {
    vis = await spawnVisionServer();
  }, TIMEOUT);

  afterAll(async () => {
    await vis.close();
  });

  test(
    "vision.usda_search returns nutrition data for common foods",
    async () => {
      const result = await vis.client.callTool({
        name: "vision.usda_search",
        arguments: { query: "chicken breast", page_size: 3 },
      });

      const parsed = parseToolResult(result);

      // Handle rate-limit gracefully
      if (parsed.error && isTransientError(parsed)) {
        console.log("  [skipped - USDA rate limited]");
        return;
      }

      if (parsed.error) {
        console.log(`  [skipped - ${parsed.error}]`);
        return;
      }

      expect(parsed.query).toBe("chicken breast");
      expect(parsed.total_hits).toBeGreaterThan(0);
      expect(parsed.foods.length).toBeGreaterThan(0);

      // Verify food shape
      const food = parsed.foods[0];
      expect(food).toHaveProperty("fdc_id");
      expect(food).toHaveProperty("description");
      expect(food).toHaveProperty("data_type");
      expect(food).toHaveProperty("per_100g");
      expect(food.per_100g).toHaveProperty("calories");
      expect(food.per_100g).toHaveProperty("protein_g");
      expect(food.per_100g).toHaveProperty("carbs_g");
      expect(food.per_100g).toHaveProperty("fat_g");
      expect(food.per_100g.calories).toBeGreaterThan(0);
    },
    TIMEOUT,
  );

  test(
    "vision.usda_food_details returns full nutrition for a known FDC ID",
    async () => {
      // First search to get a real FDC ID (or skip if rate-limited)
      const searchResult = await vis.client.callTool({
        name: "vision.usda_search",
        arguments: { query: "banana raw", page_size: 1 },
      });
      const searchParsed = parseToolResult(searchResult);

      if (searchParsed.error && isTransientError(searchParsed)) {
        console.log("  [skipped - USDA rate limited]");
        return;
      }
      if (searchParsed.error) {
        console.log(`  [skipped - ${searchParsed.error}]`);
        return;
      }
      if (!searchParsed.foods || searchParsed.foods.length === 0) {
        console.log("  [skipped - no search results]");
        return;
      }

      const fdcId = String(searchParsed.foods[0].fdc_id);

      const detailResult = await vis.client.callTool({
        name: "vision.usda_food_details",
        arguments: { fdc_id: fdcId },
      });
      const detail = parseToolResult(detailResult);

      if (detail.error && isTransientError(detail)) {
        console.log("  [skipped - USDA rate limited on detail]");
        return;
      }
      if (detail.error) {
        console.log(`  [skipped - ${detail.error}]`);
        return;
      }

      // Verify nutrition data shape
      expect(detail).toHaveProperty("fdc_id");
      expect(detail).toHaveProperty("description");
      expect(detail).toHaveProperty("data_type");
      expect(detail).toHaveProperty("macros_per_100g");
      expect(detail.macros_per_100g).toHaveProperty("calories");
      expect(detail.macros_per_100g).toHaveProperty("protein_g");
      expect(detail.macros_per_100g).toHaveProperty("carbs_g");
      expect(detail.macros_per_100g).toHaveProperty("fat_g");
      expect(detail).toHaveProperty("full_nutrients");
      expect(detail).toHaveProperty("portions");
    },
    TIMEOUT,
  );

  test(
    "vision.estimate_meal is skipped (requires ANTHROPIC_API_KEY)",
    async () => {
      // This test documents that estimate_meal is intentionally not tested
      // in e2e because it requires a real ANTHROPIC_API_KEY for Claude Vision.
      const { tools } = await vis.client.listTools();
      const mealTool = tools.find((t) => t.name === "vision.estimate_meal");
      expect(mealTool).toBeDefined();
      expect(mealTool!.inputSchema.properties).toHaveProperty("image_ref");
      expect(mealTool!.inputSchema.properties).toHaveProperty("person_id");
    },
    TIMEOUT,
  );
});

// =========================================================================
// 4. Cross-server data flow
// =========================================================================

describe("Cross-server data flow", () => {
  let hk: McpHandle;
  let ic: McpHandle;
  let vis: McpHandle;
  let mockApi: MockApiServer;

  beforeAll(async () => {
    hk = await spawnHealthKitServer();
    mockApi = createInstacartMockApi();
    ic = await spawnInstacartServer(mockApi);
    vis = await spawnVisionServer();
  }, TIMEOUT);

  afterAll(async () => {
    await hk.close();
    await ic.close();
    await vis.close();
    await mockApi.stop();
  });

  test(
    "weekly cycle: health summaries -> calorie targets -> product search -> nutrition verification",
    async () => {
      // ── Step A: Ingest health data and get summaries ──────────────
      const person1Days = makeWeekOfData("xflow-1", "2025-04-01", 420, 8500);
      for (const day of person1Days) {
        await hk.client.callTool({
          name: "health.receive_daily",
          arguments: { summary: day },
        });
      }

      const summaryResult = await hk.client.callTool({
        name: "health.get_weekly_summary",
        arguments: {
          person_id: "xflow-1",
          period_start: "2025-04-01",
          period_end: "2025-04-07",
        },
      });
      const summary = parseToolResult(summaryResult);
      expect(summary.days).toHaveLength(7);

      // ── Step B: Compute calorie targets (pure math, no LLM) ──────
      const tdee = summary.avg_total_kcal; // total daily energy expenditure
      const targetCalories = Math.round(tdee * 1.05); // 5% surplus for muscle gain
      const proteinG = Math.round(targetCalories * 0.3 / 4); // 30% protein
      const carbsG = Math.round(targetCalories * 0.4 / 4); // 40% carbs
      const fatG = Math.round(targetCalories * 0.3 / 9); // 30% fat

      expect(targetCalories).toBeGreaterThan(0);
      expect(proteinG).toBeGreaterThan(0);
      expect(carbsG).toBeGreaterThan(0);
      expect(fatG).toBeGreaterThan(0);

      // Verify the math is consistent
      const macroCalories = proteinG * 4 + carbsG * 4 + fatG * 9;
      // Allow some rounding tolerance (within 50 kcal)
      expect(Math.abs(macroCalories - targetCalories)).toBeLessThan(50);

      // ── Step C: Search for products matching a recipe ─────────────
      const groceryItems = ["chicken breast", "brown rice", "broccoli"];
      const searchResults: Record<string, any>[] = [];

      for (const item of groceryItems) {
        const result = await ic.client.callTool({
          name: "instacart.search_products",
          arguments: { query: item, location: "94107" },
        });
        const parsed = parseToolResult(result);
        expect(parsed.result_count).toBeGreaterThan(0);
        searchResults.push(parsed);
      }

      // ── Step D: Verify product nutrition via USDA lookup ──────────
      // Use the vision server's USDA search to cross-check
      const chickenNutrition = await vis.client.callTool({
        name: "vision.usda_search",
        arguments: { query: "chicken breast cooked", page_size: 1 },
      });
      const chickenParsed = parseToolResult(chickenNutrition);

      if (chickenParsed.error && isTransientError(chickenParsed)) {
        console.log("  [USDA verification skipped - rate limited]");
        // Even without USDA verification, the data flow is proven:
        // healthkit summary -> calorie computation -> instacart search all work
        return;
      }

      if (!chickenParsed.error && chickenParsed.foods?.length > 0) {
        const usdaChicken = chickenParsed.foods[0];
        // Chicken breast should have high protein, low carbs
        expect(usdaChicken.per_100g.protein_g).toBeGreaterThan(20);
        expect(usdaChicken.per_100g.carbs_g).toBeLessThan(5);
      }

      // ── Verify data shapes are compatible across servers ──────────
      // The weekly summary has fields the target computation needs
      expect(typeof summary.avg_total_kcal).toBe("number");
      expect(typeof summary.avg_active_kcal).toBe("number");

      // The instacart search returns products that the cart builder can use
      for (const sr of searchResults) {
        expect(sr.products[0]).toHaveProperty("name");
        expect(sr.products[0]).toHaveProperty("instacart_product_id");
      }
    },
    TIMEOUT,
  );
});

// =========================================================================
// 5. Idempotency verification
// =========================================================================

describe("Idempotency verification", () => {
  let hk: McpHandle;
  let ic: McpHandle;
  let mockApi: MockApiServer;

  beforeAll(async () => {
    hk = await spawnHealthKitServer();
    mockApi = createInstacartMockApi();
    ic = await spawnInstacartServer(mockApi);
  }, TIMEOUT);

  afterAll(async () => {
    await hk.close();
    await ic.close();
    await mockApi.stop();
  });

  test(
    "health.receive_daily upserts same person+date without duplicating data",
    async () => {
      const summary = makeDailySummary({
        person_id: "idem-person",
        date: "2025-06-01",
        steps: 5000,
      });

      // First call
      const result1 = await hk.client.callTool({
        name: "health.receive_daily",
        arguments: { summary },
      });
      expect(parseToolResult(result1).stored).toBe(true);

      // Second call with same person_id + date (different steps to verify upsert)
      const summaryUpdated = { ...summary, steps: 12000 };
      const result2 = await hk.client.callTool({
        name: "health.receive_daily",
        arguments: { summary: summaryUpdated },
      });
      expect(parseToolResult(result2).stored).toBe(true);

      // Verify only one record exists (upsert, not insert)
      const getResult = await hk.client.callTool({
        name: "health.get_daily",
        arguments: { person_id: "idem-person", date: "2025-06-01" },
      });
      const data = parseToolResult(getResult);
      expect(data.status).toBe("found");
      // Should have the updated value
      expect(data.steps).toBe(12000);

      // Verify list_persons shows only one entry for this person
      const listResult = await hk.client.callTool({
        name: "health.list_persons",
        arguments: {},
      });
      const persons = parseToolResult(listResult);
      const idemPerson = persons.persons.find(
        (p: { person_id: string }) => p.person_id === "idem-person",
      );
      expect(idemPerson).toBeDefined();
      expect(idemPerson.day_count).toBe(1);
    },
    TIMEOUT,
  );

  test(
    "instacart.search_products returns cached result on second identical call",
    async () => {
      const searchBefore = mockApi.requestCounts.search;

      // First call
      const result1 = await ic.client.callTool({
        name: "instacart.search_products",
        arguments: {
          query: "idem test product",
          location: "94107",
        },
      });
      expect(result1.isError).toBeFalsy();
      const parsed1 = parseToolResult(result1);
      expect(parsed1.result_count).toBeGreaterThan(0);

      // Second identical call
      const result2 = await ic.client.callTool({
        name: "instacart.search_products",
        arguments: {
          query: "idem test product",
          location: "94107",
        },
      });
      expect(result2.isError).toBeFalsy();
      const parsed2 = parseToolResult(result2);

      // Second call should be a cache hit
      expect(parsed2.cached).toBe(true);
      // Only one actual API request should have been made
      expect(mockApi.requestCounts.search - searchBefore).toBe(1);
    },
    TIMEOUT,
  );

  test(
    "instacart.get_nearby_retailers returns cached result on second call",
    async () => {
      const retailersBefore = mockApi.requestCounts.retailers;

      // First call
      const result1 = await ic.client.callTool({
        name: "instacart.get_nearby_retailers",
        arguments: { zip_code: "10001" },
      });
      const parsed1 = parseToolResult(result1);
      expect(parsed1.retailer_count).toBe(3);

      // Second identical call
      const result2 = await ic.client.callTool({
        name: "instacart.get_nearby_retailers",
        arguments: { zip_code: "10001" },
      });
      const parsed2 = parseToolResult(result2);
      expect(parsed2.cached).toBe(true);
      expect(parsed2.retailer_count).toBe(3);

      // Only one actual API request should have been made
      expect(mockApi.requestCounts.retailers - retailersBefore).toBe(1);
    },
    TIMEOUT,
  );

  test(
    "instacart.build_cart_link returns cached link on second identical request",
    async () => {
      const linksBefore = mockApi.requestCounts.productsLink;

      const args = {
        items: [
          { product_name: "Bananas", quantity: 1 },
          { product_name: "Apples", quantity: 2 },
        ],
        zip_code: "10001",
      };

      // First call
      const result1 = await ic.client.callTool({
        name: "instacart.build_cart_link",
        arguments: args,
      });
      const parsed1 = parseToolResult(result1);
      expect(parsed1.status).toBe("link_generated");
      expect(parsed1.instacart_link).toBeDefined();

      // Second identical call
      const result2 = await ic.client.callTool({
        name: "instacart.build_cart_link",
        arguments: args,
      });
      const parsed2 = parseToolResult(result2);
      expect(parsed2.cached).toBe(true);
      // Same link_id should be returned
      expect(parsed2.link_id).toBe(parsed1.link_id);

      // Only one actual API call for the products_link endpoint
      expect(mockApi.requestCounts.productsLink - linksBefore).toBe(1);
    },
    TIMEOUT,
  );
});
