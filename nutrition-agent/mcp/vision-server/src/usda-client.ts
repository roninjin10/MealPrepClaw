import { Cache } from "./cache";

// ── Configuration ─────────────────────────────────────────────────────────

const USDA_API_BASE = "https://api.nal.usda.gov/fdc/v1";

function apiKey(): string {
  return process.env.USDA_API_KEY ?? "DEMO_KEY";
}

// ── Types ─────────────────────────────────────────────────────────────────

export interface FoodNutrient {
  nutrientId: number;
  nutrientName: string;
  nutrientNumber: string;
  unitName: string;
  value: number;
}

export interface SearchResultFood {
  fdcId: number;
  description: string;
  dataType: string;
  brandOwner?: string;
  brandName?: string;
  score?: number;
  foodNutrients: FoodNutrient[];
}

export interface SearchResult {
  totalHits: number;
  currentPage: number;
  totalPages: number;
  foods: SearchResultFood[];
}

export interface FoodDetail {
  fdcId: number;
  description: string;
  dataType: string;
  foodNutrients: Array<{
    nutrient: {
      id: number;
      name: string;
      number: string;
      unitName: string;
    };
    amount?: number;
  }>;
  servingSize?: number;
  servingSizeUnit?: string;
  labelNutrients?: Record<string, { value: number }>;
  foodPortions?: Array<{
    gramWeight: number;
    portionDescription: string;
    modifier: string;
    amount: number;
    measureUnit: { name: string };
  }>;
}

export interface Macros {
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
}

// ── Retry helper ──────────────────────────────────────────────────────────

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithRetry(
  input: string | URL | Request,
  init?: RequestInit,
  retries = 3,
): Promise<Response> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const res = await fetch(input, init);
    if (res.status === 429 && attempt < retries) {
      await delay(1000 * Math.pow(2, attempt)); // 1s, 2s, 4s
      continue;
    }
    return res;
  }
  throw new Error("fetchWithRetry: exhausted retries");
}

// ── Nutrient parser ───────────────────────────────────────────────────────

function parseNutrient(n: any): FoodNutrient {
  return {
    nutrientId: n.nutrient?.id ?? n.nutrientId ?? 0,
    nutrientName: n.nutrient?.name ?? n.nutrientName ?? n.name ?? "",
    nutrientNumber: String(n.nutrient?.number ?? n.nutrientNumber ?? n.number ?? ""),
    unitName: n.nutrient?.unitName ?? n.unitName ?? "",
    value: n.amount ?? n.value ?? 0,
  };
}

// ── Core API functions ────────────────────────────────────────────────────

/**
 * Search USDA FoodData Central.
 * Uses POST to /fdc/v1/foods/search for richer query options.
 */
export async function searchFoods(
  query: string,
  dataType?: string,
  pageSize = 5,
  cache?: Cache,
): Promise<SearchResult> {
  const key = Cache.searchKey(query, dataType, pageSize);

  // Check cache
  if (cache) {
    const cached = cache.getSearch<SearchResult>(key);
    if (cached) return cached;
  }

  const body: Record<string, unknown> = {
    query,
    pageSize,
  };
  if (dataType) {
    body.dataType = [dataType];
  }

  const res = await fetchWithRetry(`${USDA_API_BASE}/foods/search?api_key=${apiKey()}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    throw new Error(`USDA search failed: ${res.status} ${await res.text()}`);
  }

  const data = (await res.json()) as any;

  const result: SearchResult = {
    totalHits: data.totalHits ?? 0,
    currentPage: data.currentPage ?? 1,
    totalPages: data.totalPages ?? 1,
    foods: (data.foods ?? []).map((f: any) => ({
      fdcId: f.fdcId,
      description: f.description,
      dataType: f.dataType,
      brandOwner: f.brandOwner,
      brandName: f.brandName,
      score: f.score,
      foodNutrients: (f.foodNutrients ?? []).map(parseNutrient),
    })),
  };

  if (cache) {
    cache.setSearch(key, result);
  }

  return result;
}

/**
 * Fetch full food detail by FDC ID.
 * Tries the singular /food/{id} endpoint first.
 * Falls back to the batch /foods POST endpoint on 404.
 */
export async function getFoodDetails(
  fdcId: string,
  cache?: Cache,
): Promise<FoodDetail> {
  const key = Cache.foodKey(fdcId);

  // Check cache
  if (cache) {
    const cached = cache.getFood<FoodDetail>(key);
    if (cached) return cached;
  }

  const res = await fetchWithRetry(`${USDA_API_BASE}/food/${fdcId}?api_key=${apiKey()}`);

  if (res.ok) {
    const data = (await res.json()) as any;
    const result: FoodDetail = {
      fdcId: data.fdcId,
      description: data.description,
      dataType: data.dataType,
      foodNutrients: (data.foodNutrients ?? []).map((n: any) => ({
        nutrient: {
          id: n.nutrient?.id ?? n.nutrientId ?? 0,
          name: n.nutrient?.name ?? n.nutrientName ?? "",
          number: String(n.nutrient?.number ?? n.nutrientNumber ?? ""),
          unitName: n.nutrient?.unitName ?? n.unitName ?? "",
        },
        amount: n.amount ?? n.value ?? undefined,
      })),
      servingSize: data.servingSize,
      servingSizeUnit: data.servingSizeUnit,
      labelNutrients: data.labelNutrients,
      foodPortions: data.foodPortions,
    };

    if (cache) {
      cache.setFood(key, result);
    }

    return result;
  }

  // Fallback: batch endpoint for Foundation IDs that 404 on singular
  if (res.status === 404) {
    const batchRes = await fetchWithRetry(`${USDA_API_BASE}/foods?api_key=${apiKey()}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fdcIds: [Number(fdcId)] }),
    });

    if (batchRes.ok) {
      const batchData = (await batchRes.json()) as any;
      const items = Array.isArray(batchData) ? batchData : [];
      if (items.length > 0) {
        const data = items[0];
        const result: FoodDetail = {
          fdcId: data.fdcId,
          description: data.description,
          dataType: data.dataType,
          foodNutrients: (data.foodNutrients ?? []).map((n: any) => ({
            nutrient: {
              id: n.nutrient?.id ?? n.nutrientId ?? 0,
              name: n.nutrient?.name ?? n.nutrientName ?? "",
              number: String(n.nutrient?.number ?? n.nutrientNumber ?? ""),
              unitName: n.nutrient?.unitName ?? n.unitName ?? "",
            },
            amount: n.amount ?? n.value ?? undefined,
          })),
          servingSize: data.servingSize,
          servingSizeUnit: data.servingSizeUnit,
          labelNutrients: data.labelNutrients,
          foodPortions: data.foodPortions,
        };

        if (cache) {
          cache.setFood(key, result);
        }

        return result;
      }
    }
  }

  throw new Error(`USDA getFood failed: ${res.status}`);
}

/**
 * Extract the big-4 macronutrients from a food's nutrient list.
 * Works with both search result format (flat nutrientNumber) and
 * food detail format (nested nutrient.number).
 *
 * USDA nutrient numbers: 208=Energy(kcal), 203=Protein, 205=Carbs, 204=Total Fat
 */
export function extractMacros(
  nutrients: Array<{ nutrientNumber?: string; value?: number }> |
             Array<{ nutrient?: { number: string }; amount?: number }>,
): Macros {
  const result: Macros = { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 };

  for (const n of nutrients) {
    const nutrientNumber = ("nutrientNumber" in n ? n.nutrientNumber : (n as any).nutrient?.number) ?? "";
    const value = ("value" in n && n.value != null ? n.value : (n as any).amount) ?? 0;

    switch (nutrientNumber) {
      case "208":
        result.calories = value;
        break;
      case "203":
        result.protein_g = value;
        break;
      case "205":
        result.carbs_g = value;
        break;
      case "204":
        result.fat_g = value;
        break;
    }
  }

  return result;
}

/**
 * Search for a food by free-text description and return the best match with macros.
 */
export async function matchFood(
  description: string,
  cache?: Cache,
): Promise<{ food: SearchResultFood; macros: Macros } | null> {
  const results = await searchFoods(description, undefined, 5, cache);

  if (results.foods.length === 0) return null;

  const best = results.foods[0];
  const macros = extractMacros(best.foodNutrients);

  // Check if we got meaningful macros from inline nutrients
  if (macros.calories > 0 || macros.protein_g > 0) {
    return { food: best, macros };
  }

  // Fallback: fetch full detail
  const detail = await getFoodDetails(String(best.fdcId), cache);
  return {
    food: best,
    macros: extractMacros(detail.foodNutrients),
  };
}
