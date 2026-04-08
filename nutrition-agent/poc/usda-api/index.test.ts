import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import {
  searchFoods,
  getFood,
  extractMacros,
  matchFood,
  cachedSearch,
  cachedGetFood,
  UsdaCache,
} from "./index";
import type {
  SearchOptions,
  SearchResult,
  SearchResultFood,
  FoodDetail,
  FoodNutrient,
} from "./index";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const TIMEOUT = 60_000;

/** Build a FoodDetail with the given macros for unit-testing extractMacros / cache. */
function makeFoodDetail(overrides?: Partial<FoodDetail>): FoodDetail {
  return {
    fdcId: 123456,
    description: "Test food",
    dataType: "Foundation",
    foodNutrients: [
      { nutrientId: 1008, nutrientName: "Energy", nutrientNumber: "208", unitName: "KCAL", value: 155 },
      { nutrientId: 1003, nutrientName: "Protein", nutrientNumber: "203", unitName: "G", value: 12.6 },
      { nutrientId: 1005, nutrientName: "Carbohydrate, by difference", nutrientNumber: "205", unitName: "G", value: 1.1 },
      { nutrientId: 1004, nutrientName: "Total lipid (fat)", nutrientNumber: "204", unitName: "G", value: 10.6 },
    ],
    ...overrides,
  };
}

function makeSearchResult(overrides?: Partial<SearchResult>): SearchResult {
  return {
    totalHits: 1,
    foods: [
      {
        fdcId: 123456,
        description: "Egg, whole, cooked, hard-boiled",
        dataType: "Foundation",
        score: 100,
        foodNutrients: [
          { nutrientId: 1008, nutrientName: "Energy", nutrientNumber: "208", unitName: "KCAL", value: 155 },
          { nutrientId: 1003, nutrientName: "Protein", nutrientNumber: "203", unitName: "G", value: 12.6 },
          { nutrientId: 1005, nutrientName: "Carbohydrate, by difference", nutrientNumber: "205", unitName: "G", value: 1.1 },
          { nutrientId: 1004, nutrientName: "Total lipid (fat)", nutrientNumber: "204", unitName: "G", value: 10.6 },
        ],
      },
    ],
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Unit tests — cache (no network)
// ---------------------------------------------------------------------------

describe("UsdaCache", () => {
  let cache: UsdaCache;

  beforeAll(() => {
    cache = new UsdaCache(":memory:");
  });
  afterAll(() => {
    cache.close();
  });

  test("stores and retrieves a value", () => {
    cache.set("test-key", { hello: "world" });
    const val = cache.get<{ hello: string }>("test-key");
    expect(val).toEqual({ hello: "world" });
  });

  test("returns null for missing keys", () => {
    expect(cache.get("nonexistent")).toBeNull();
  });

  test("respects TTL — expired entries return null", () => {
    cache.set("expires-fast", { data: 1 }, 1);
    cache.expire("expires-fast");
    const val = cache.get("expires-fast");
    expect(val).toBeNull();
  });

  test("TTL expiration cleans up the row on read", () => {
    cache.set("cleanup-test", { data: 2 }, 1);
    cache.expire("cleanup-test");
    cache.get("cleanup-test"); // triggers delete
    const raw = cache.raw("cleanup-test");
    expect(raw).toBeNull();
  });

  test("overwrites existing keys", () => {
    cache.set("ow", { v: 1 });
    cache.set("ow", { v: 2 });
    expect(cache.get<{ v: number }>("ow")).toEqual({ v: 2 });
  });

  test("stores and retrieves complex objects (SearchResult)", () => {
    const sr = makeSearchResult();
    cache.set("sr", sr);
    expect(cache.get<SearchResult>("sr")).toEqual(sr);
  });

  test("stores and retrieves FoodDetail", () => {
    const fd = makeFoodDetail();
    cache.set("fd", fd);
    expect(cache.get<FoodDetail>("fd")).toEqual(fd);
  });
});

// ---------------------------------------------------------------------------
// Unit tests — extractMacros (no network)
// ---------------------------------------------------------------------------

describe("extractMacros", () => {
  test("extracts all four macros from a FoodDetail", () => {
    const macros = extractMacros(makeFoodDetail());
    expect(macros.calories).toBe(155);
    expect(macros.protein).toBe(12.6);
    expect(macros.carbs).toBe(1.1);
    expect(macros.fat).toBe(10.6);
  });

  test("returns null for missing nutrients", () => {
    const macros = extractMacros({
      fdcId: 1,
      description: "empty",
      dataType: "Foundation",
      foodNutrients: [],
    });
    expect(macros.calories).toBeNull();
    expect(macros.protein).toBeNull();
    expect(macros.carbs).toBeNull();
    expect(macros.fat).toBeNull();
  });

  test("works with search result foods (inline nutrients)", () => {
    const sr = makeSearchResult();
    const macros = extractMacros(sr.foods[0]);
    expect(macros.calories).toBe(155);
    expect(macros.protein).toBe(12.6);
  });
});

// ---------------------------------------------------------------------------
// Unit tests — cached variants with pre-seeded cache (no network)
// ---------------------------------------------------------------------------

describe("cached variants (pre-seeded, no network)", () => {
  let cache: UsdaCache;

  beforeAll(() => {
    cache = new UsdaCache(":memory:");
  });
  afterAll(() => {
    cache.close();
  });

  test("cachedSearch returns pre-seeded result without network call", async () => {
    const opts: SearchOptions = { query: "seeded-food", pageSize: 1 };
    const key = `search:${JSON.stringify(opts)}`;
    const sr = makeSearchResult();
    cache.set(key, sr);

    const result = await cachedSearch(cache, opts);
    expect(result).toEqual(sr);
  });

  test("cachedGetFood returns pre-seeded result without network call", async () => {
    const fd = makeFoodDetail({ fdcId: 999999 });
    cache.set("food:999999", fd);

    const result = await cachedGetFood(cache, 999999);
    expect(result).toEqual(fd);
  });

  test("cache miss followed by cache hit returns same data", async () => {
    // Pre-seed so no network call happens
    const opts: SearchOptions = { query: "cache-miss-test", pageSize: 1 };
    const key = `search:${JSON.stringify(opts)}`;
    const sr = makeSearchResult();
    cache.set(key, sr);

    const first = await cachedSearch(cache, opts);
    const second = await cachedSearch(cache, opts);
    expect(first).toEqual(second);
  });
});

// ---------------------------------------------------------------------------
// Integration tests — hit the live USDA API
//
// DEMO_KEY has aggressive rate limits (~30 req/hour). If the API returns 429
// even after retries, these tests are skipped rather than failing the suite.
// Set USDA_API_KEY to a real key for reliable integration testing.
// ---------------------------------------------------------------------------

async function trySearch(opts: SearchOptions): Promise<SearchResult | null> {
  try {
    return await searchFoods(opts);
  } catch (e: any) {
    if (e.message?.includes("429")) return null;
    throw e;
  }
}

async function tryGetFood(fdcId: number): Promise<FoodDetail | null> {
  try {
    return await getFood(fdcId);
  } catch (e: any) {
    if (e.message?.includes("429") || e.message?.includes("404")) return null;
    throw e;
  }
}

describe("live API: searchFoods", () => {
  test(
    "returns results for 'chicken breast'",
    async () => {
      const result = await trySearch({ query: "chicken breast", pageSize: 3 });
      if (!result) {
        console.log("  [skipped — rate limited]");
        return;
      }
      expect(result.totalHits).toBeGreaterThan(0);
      expect(result.foods.length).toBeGreaterThan(0);
      expect(result.foods[0].fdcId).toBeGreaterThan(0);
      expect(result.foods[0].description).toBeTruthy();
      expect(result.foods[0].foodNutrients.length).toBeGreaterThan(0);
    },
    TIMEOUT
  );

  test(
    "can filter by dataType (Foundation)",
    async () => {
      const result = await trySearch({ query: "banana", dataType: ["Foundation"], pageSize: 3 });
      if (!result) {
        console.log("  [skipped — rate limited]");
        return;
      }
      expect(result.foods.length).toBeGreaterThan(0);
      for (const food of result.foods) {
        expect(food.dataType).toBe("Foundation");
      }
    },
    TIMEOUT
  );

  test(
    "can filter by dataType (Branded)",
    async () => {
      const result = await trySearch({ query: "protein bar", dataType: ["Branded"], pageSize: 3 });
      if (!result) {
        console.log("  [skipped — rate limited]");
        return;
      }
      expect(result.foods.length).toBeGreaterThan(0);
      for (const food of result.foods) {
        expect(food.dataType).toBe("Branded");
      }
    },
    TIMEOUT
  );

  test(
    "can filter by dataType (FNDDS)",
    async () => {
      const result = await trySearch({ query: "rice", dataType: ["Survey (FNDDS)"], pageSize: 3 });
      if (!result) {
        console.log("  [skipped — rate limited]");
        return;
      }
      expect(result.foods.length).toBeGreaterThan(0);
      for (const food of result.foods) {
        expect(food.dataType).toBe("Survey (FNDDS)");
      }
    },
    TIMEOUT
  );
});

describe("live API: getFood + extractMacros", () => {
  test(
    "returns nutrition data with macros for an FNDDS food",
    async () => {
      const searchResult = await trySearch({
        query: "whole egg cooked",
        dataType: ["Survey (FNDDS)"],
        pageSize: 1,
      });
      if (!searchResult) {
        console.log("  [skipped — rate limited on search]");
        return;
      }
      expect(searchResult.foods.length).toBeGreaterThan(0);

      const food = await tryGetFood(searchResult.foods[0].fdcId);
      if (!food) {
        console.log("  [skipped — rate limited on getFood]");
        return;
      }

      expect(food.foodNutrients.length).toBeGreaterThan(0);
      const macros = extractMacros(food);
      expect(macros.calories).not.toBeNull();
      expect(macros.protein).not.toBeNull();
      expect(macros.calories!).toBeGreaterThan(0);
      expect(macros.protein!).toBeGreaterThan(0);
    },
    TIMEOUT
  );

  test(
    "extracts macros from search result inline nutrients",
    async () => {
      const searchResult = await trySearch({
        query: "cheddar cheese",
        dataType: ["Foundation"],
        pageSize: 1,
      });
      if (!searchResult) {
        console.log("  [skipped — rate limited]");
        return;
      }
      expect(searchResult.foods.length).toBeGreaterThan(0);
      const macros = extractMacros(searchResult.foods[0]);
      expect(macros.calories).not.toBeNull();
      expect(macros.protein).not.toBeNull();
      expect(macros.fat).not.toBeNull();
      expect(macros.protein!).toBeGreaterThan(0);
    },
    TIMEOUT
  );
});

describe("live API: cached calls", () => {
  let cache: UsdaCache;

  beforeAll(() => {
    cache = new UsdaCache(":memory:");
  });
  afterAll(() => {
    cache.close();
  });

  test(
    "cachedSearch stores result and second call hits cache",
    async () => {
      const opts: SearchOptions = { query: "apple", pageSize: 2 };
      let first: SearchResult;
      try {
        first = await cachedSearch(cache, opts);
      } catch (e: any) {
        if (e.message?.includes("429")) {
          console.log("  [skipped — rate limited]");
          return;
        }
        throw e;
      }
      expect(first.foods.length).toBeGreaterThan(0);

      const key = `search:${JSON.stringify(opts)}`;
      expect(cache.raw(key)).not.toBeNull();

      // Second call — should be instant from cache
      const second = await cachedSearch(cache, opts);
      expect(second).toEqual(first);
    },
    TIMEOUT
  );
});

describe("live API: matchFood", () => {
  test(
    "matches 'rotisserie chicken' to a relevant USDA food with macros",
    async () => {
      let result;
      try {
        result = await matchFood("rotisserie chicken");
      } catch (e: any) {
        if (e.message?.includes("429")) {
          console.log("  [skipped — rate limited]");
          return;
        }
        throw e;
      }
      expect(result).not.toBeNull();
      expect(result!.food.description.toLowerCase()).toContain("chicken");
      expect(result!.macros.protein).not.toBeNull();
      expect(result!.macros.protein!).toBeGreaterThan(0);
    },
    TIMEOUT
  );

  test(
    "matches 'brown rice cooked' to a relevant USDA food",
    async () => {
      let result;
      try {
        result = await matchFood("brown rice cooked");
      } catch (e: any) {
        if (e.message?.includes("429")) {
          console.log("  [skipped — rate limited]");
          return;
        }
        throw e;
      }
      expect(result).not.toBeNull();
      expect(result!.food.description.toLowerCase()).toContain("rice");
      expect(result!.macros.carbs).not.toBeNull();
      expect(result!.macros.carbs!).toBeGreaterThan(0);
    },
    TIMEOUT
  );

  test(
    "works with a cache instance",
    async () => {
      const localCache = new UsdaCache(":memory:");
      try {
        const result = await matchFood("salmon fillet", localCache);
        expect(result).not.toBeNull();
        expect(result!.food.description.toLowerCase()).toContain("salmon");
        expect(result!.macros.protein!).toBeGreaterThan(0);
      } catch (e: any) {
        if (e.message?.includes("429")) {
          console.log("  [skipped — rate limited]");
          return;
        }
        throw e;
      } finally {
        localCache.close();
      }
    },
    TIMEOUT
  );
});
