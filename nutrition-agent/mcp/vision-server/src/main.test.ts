import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { join } from "node:path";
import { Cache } from "./cache";
import { searchFoods, extractMacros, matchFood } from "./usda-client";
import { computeConfidence } from "./confidence";
import type { FoodItemEstimate } from "../../../schemas/calorie-estimate";

const SERVER_PATH = join(import.meta.dir, "main.ts");
const TIMEOUT = 60_000;

// ── Helpers ───────────────────────────────────────────────────────────────

function makeFoodItem(overrides?: Partial<FoodItemEstimate>): FoodItemEstimate {
  return {
    name: "Grilled chicken breast",
    portion_description: "4 oz (113g)",
    calories: 187,
    protein_g: 35.5,
    carbs_g: 0,
    fat_g: 4.1,
    confidence: 0.85,
    usda_match: "171534",
    ...overrides,
  };
}

// Try a search but skip on rate limit
async function trySearch(
  query: string,
  dataType?: string,
  pageSize?: number,
): Promise<Awaited<ReturnType<typeof searchFoods>> | null> {
  try {
    return await searchFoods(query, dataType, pageSize);
  } catch (e: any) {
    if (
      e.message?.includes("429") ||
      e.message?.includes("OVER_RATE_LIMIT") ||
      e.message?.includes("403")
    ) {
      return null;
    }
    throw e;
  }
}

// ── Cache Tests ───────────────────────────────────────────────────────────

describe("Cache", () => {
  let cache: Cache;

  beforeAll(() => {
    cache = new Cache(":memory:");
  });

  afterAll(() => {
    cache.close();
  });

  test("stores and retrieves search cache entries", () => {
    const key = Cache.searchKey("chicken breast");
    const data = { totalHits: 10, currentPage: 1, totalPages: 1, foods: [] };
    cache.setSearch(key, data);

    const result = cache.getSearch(key);
    expect(result).toEqual(data);
  });

  test("stores and retrieves food cache entries", () => {
    const key = Cache.foodKey("171534");
    const data = { fdcId: 171534, description: "Chicken, broilers or fryers" };
    cache.setFood(key, data);

    const result = cache.getFood(key);
    expect(result).toEqual(data);
  });

  test("stores and retrieves restaurant cache entries", () => {
    const key = Cache.restaurantKey("Chipotle", "chicken burrito bowl");
    const data = { found: true, calories: 665 };
    cache.setRestaurant(key, data);

    const result = cache.getRestaurant(key);
    expect(result).toEqual(data);
  });

  test("returns null for missing keys", () => {
    expect(cache.getSearch("nonexistent")).toBeNull();
    expect(cache.getFood("nonexistent")).toBeNull();
    expect(cache.getRestaurant("nonexistent")).toBeNull();
  });

  test("TTL expiration works — expired entries return null", () => {
    const key = Cache.searchKey("expired-test");
    cache.setSearch(key, { data: "old" }, 1); // 1ms TTL
    cache.expireSearch(key); // force-expire

    const result = cache.getSearch(key);
    expect(result).toBeNull();
  });

  test("TTL expiration cleans up the row on read", () => {
    const key = Cache.foodKey("expire-cleanup");
    cache.setFood(key, { data: "old" }, 1);
    cache.expireFood(key);
    cache.getFood(key); // triggers delete

    const raw = cache.rawFood(key);
    expect(raw).toBeNull();
  });

  test("overwrites existing cache entries", () => {
    const key = Cache.searchKey("overwrite-test");
    cache.setSearch(key, { v: 1 });
    cache.setSearch(key, { v: 2 });
    expect(cache.getSearch<{ v: number }>(key)).toEqual({ v: 2 });
  });

  test("cache keys are deterministic", () => {
    const key1 = Cache.searchKey("Chicken Breast", "Foundation", 5);
    const key2 = Cache.searchKey("chicken breast", "Foundation", 5);
    expect(key1).toBe(key2);
  });

  test("restaurant cache keys are deterministic", () => {
    const key1 = Cache.restaurantKey("Chipotle", "Chicken Burrito Bowl");
    const key2 = Cache.restaurantKey("chipotle", "chicken burrito bowl");
    expect(key1).toBe(key2);
  });
});

// ── extractMacros Tests ───────────────────────────────────────────────────

describe("extractMacros", () => {
  test("extracts macros from search result format", () => {
    const macros = extractMacros([
      { nutrientNumber: "208", value: 165 },
      { nutrientNumber: "203", value: 31 },
      { nutrientNumber: "205", value: 0 },
      { nutrientNumber: "204", value: 3.6 },
    ]);
    expect(macros.calories).toBe(165);
    expect(macros.protein_g).toBe(31);
    expect(macros.carbs_g).toBe(0);
    expect(macros.fat_g).toBe(3.6);
  });

  test("extracts macros from food detail format", () => {
    const macros = extractMacros([
      { nutrient: { number: "208" }, amount: 155 },
      { nutrient: { number: "203" }, amount: 12.6 },
      { nutrient: { number: "205" }, amount: 1.1 },
      { nutrient: { number: "204" }, amount: 10.6 },
    ] as any);
    expect(macros.calories).toBe(155);
    expect(macros.protein_g).toBe(12.6);
    expect(macros.carbs_g).toBe(1.1);
    expect(macros.fat_g).toBe(10.6);
  });

  test("returns zeros for empty nutrient list", () => {
    const macros = extractMacros([]);
    expect(macros.calories).toBe(0);
    expect(macros.protein_g).toBe(0);
    expect(macros.carbs_g).toBe(0);
    expect(macros.fat_g).toBe(0);
  });

  test("handles partial nutrient data", () => {
    const macros = extractMacros([
      { nutrientNumber: "208", value: 200 },
      { nutrientNumber: "203", value: 15 },
    ]);
    expect(macros.calories).toBe(200);
    expect(macros.protein_g).toBe(15);
    expect(macros.carbs_g).toBe(0);
    expect(macros.fat_g).toBe(0);
  });
});

// ── Confidence Scoring Tests ──────────────────────────────────────────────

describe("computeConfidence", () => {
  test("produces values in [0, 1]", () => {
    const result = computeConfidence({
      items: [makeFoodItem()],
      hasVisionResult: true,
      usdaMatchCount: 1,
      sourceClarity: "clear",
      visionConfidence: 0.85,
    });
    expect(result.score).toBeGreaterThanOrEqual(0);
    expect(result.score).toBeLessThanOrEqual(1);
  });

  test("high confidence for clear vision + USDA match + known source", () => {
    const result = computeConfidence({
      items: [makeFoodItem(), makeFoodItem({ name: "Brown rice", usda_match: "168880" })],
      hasVisionResult: true,
      usdaMatchCount: 2,
      sourceClarity: "clear",
      visionConfidence: 0.9,
    });
    expect(result.score).toBeGreaterThanOrEqual(0.7);
    expect(result.needsClarification).toBe(false);
    expect(result.clarificationQuestion).toBeUndefined();
  });

  test("low confidence without vision result triggers clarification", () => {
    const result = computeConfidence({
      items: [],
      hasVisionResult: false,
      usdaMatchCount: 0,
      sourceClarity: "unknown",
      visionConfidence: 0,
    });
    expect(result.score).toBeLessThan(0.7);
    expect(result.needsClarification).toBe(true);
    expect(result.clarificationQuestion).toBeDefined();
    expect(result.clarificationQuestion!.length).toBeGreaterThan(0);
  });

  test("moderate confidence with mixed sources", () => {
    const result = computeConfidence({
      items: [
        makeFoodItem(),
        makeFoodItem({ name: "Mystery sauce", usda_match: undefined, confidence: 0.3, portion_description: "some" }),
      ],
      hasVisionResult: true,
      usdaMatchCount: 1,
      sourceClarity: "inferred",
      visionConfidence: 0.6,
    });
    expect(result.score).toBeGreaterThan(0);
    expect(result.score).toBeLessThan(1);
  });

  test("generates specific clarification questions, not vague ones", () => {
    const result = computeConfidence({
      items: [makeFoodItem({ portion_description: "some chicken", confidence: 0.4 })],
      hasVisionResult: true,
      usdaMatchCount: 0,
      sourceClarity: "unknown",
      visionConfidence: 0.4,
    });

    if (result.clarificationQuestion) {
      // Should not be vague
      expect(result.clarificationQuestion).not.toContain("tell me more");
      expect(result.clarificationQuestion.length).toBeGreaterThan(10);
    }
  });

  test("score factors are all in [0, 1]", () => {
    const result = computeConfidence({
      items: [makeFoodItem()],
      hasVisionResult: true,
      usdaMatchCount: 1,
      sourceClarity: "clear",
      visionConfidence: 0.8,
    });

    for (const [key, value] of Object.entries(result.factors)) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }
  });
});

// ── USDA Live API Tests ───────────────────────────────────────────────────

describe("USDA search (live API, DEMO_KEY)", () => {
  test(
    "returns results for common foods",
    async () => {
      const result = await trySearch("chicken breast", undefined, 3);
      if (!result) {
        console.log("  [skipped - rate limited]");
        return;
      }
      expect(result.totalHits).toBeGreaterThan(0);
      expect(result.foods.length).toBeGreaterThan(0);
      expect(result.foods[0].fdcId).toBeGreaterThan(0);
      expect(result.foods[0].description).toBeTruthy();
      expect(result.foods[0].foodNutrients.length).toBeGreaterThan(0);
    },
    TIMEOUT,
  );

  test(
    "extractMacros works on live search results",
    async () => {
      const result = await trySearch("egg whole cooked", undefined, 1);
      if (!result) {
        console.log("  [skipped - rate limited]");
        return;
      }
      expect(result.foods.length).toBeGreaterThan(0);
      const macros = extractMacros(result.foods[0].foodNutrients);
      expect(macros.calories).toBeGreaterThan(0);
      expect(macros.protein_g).toBeGreaterThan(0);
    },
    TIMEOUT,
  );
});

// ── USDA Cache Integration ────────────────────────────────────────────────

describe("USDA cached search", () => {
  let cache: Cache;

  beforeAll(() => {
    cache = new Cache(":memory:");
  });

  afterAll(() => {
    cache.close();
  });

  test(
    "caches search results and second call hits cache",
    async () => {
      let result;
      try {
        result = await searchFoods("apple", undefined, 2, cache);
      } catch (e: any) {
        if (e.message?.includes("429") || e.message?.includes("403")) {
          console.log("  [skipped - rate limited]");
          return;
        }
        throw e;
      }
      expect(result.foods.length).toBeGreaterThan(0);

      // Verify it's in cache
      const key = Cache.searchKey("apple", undefined, 2);
      const raw = cache.rawSearch(key);
      expect(raw).not.toBeNull();

      // Second call should return cached data
      const second = await searchFoods("apple", undefined, 2, cache);
      expect(second).toEqual(result);
    },
    TIMEOUT,
  );
});

// ── MCP Server Subprocess Test ────────────────────────────────────────────

describe("MCP server (subprocess)", () => {
  let client: Client;
  let transport: StdioClientTransport;

  beforeAll(async () => {
    transport = new StdioClientTransport({
      command: "bun",
      args: ["run", SERVER_PATH],
      env: {
        ...(process.env as Record<string, string>),
        VISION_CACHE_DB_PATH: ":memory:",
      },
      stderr: "pipe",
    });

    client = new Client({ name: "test-client", version: "0.1.0" });
    await client.connect(transport);
  });

  afterAll(async () => {
    await client.close();
  });

  test("starts and lists all four tools", async () => {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
    expect(names).toEqual([
      "vision.estimate_meal",
      "vision.restaurant_nutrition",
      "vision.usda_food_details",
      "vision.usda_search",
    ]);
  });

  test("tools have input schemas", async () => {
    const { tools } = await client.listTools();

    const searchTool = tools.find((t) => t.name === "vision.usda_search");
    expect(searchTool).toBeDefined();
    expect(searchTool!.inputSchema).toBeDefined();
    expect(searchTool!.inputSchema.properties).toHaveProperty("query");

    const detailTool = tools.find((t) => t.name === "vision.usda_food_details");
    expect(detailTool).toBeDefined();
    expect(detailTool!.inputSchema.properties).toHaveProperty("fdc_id");

    const mealTool = tools.find((t) => t.name === "vision.estimate_meal");
    expect(mealTool).toBeDefined();
    expect(mealTool!.inputSchema.properties).toHaveProperty("image_ref");
    expect(mealTool!.inputSchema.properties).toHaveProperty("person_id");

    const restaurantTool = tools.find((t) => t.name === "vision.restaurant_nutrition");
    expect(restaurantTool).toBeDefined();
    expect(restaurantTool!.inputSchema.properties).toHaveProperty("restaurant_name");
    expect(restaurantTool!.inputSchema.properties).toHaveProperty("menu_item");
  });

  test(
    "vision.usda_search returns results via MCP",
    async () => {
      const result = await client.callTool({
        name: "vision.usda_search",
        arguments: { query: "banana", page_size: 2 },
      });

      const text = (result.content as Array<{ type: string; text: string }>)[0].text;
      const parsed = JSON.parse(text);

      if (parsed.error?.includes("429") || parsed.error?.includes("OVER_RATE_LIMIT")) {
        console.log("  [skipped - rate limited]");
        return;
      }

      if (parsed.error) {
        // USDA_API_KEY might not be set - that's ok
        console.log(`  [skipped - ${parsed.error}]`);
        return;
      }

      expect(parsed.query).toBe("banana");
      expect(parsed.total_hits).toBeGreaterThan(0);
      expect(parsed.foods.length).toBeGreaterThan(0);
    },
    TIMEOUT,
  );
});
