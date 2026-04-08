import { Database } from "bun:sqlite";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface SearchOptions {
  query: string;
  dataType?: ("Foundation" | "Branded" | "Survey (FNDDS)")[];
  pageSize?: number;
  pageNumber?: number;
}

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
  score?: number;
  foodNutrients: FoodNutrient[];
}

export interface SearchResult {
  totalHits: number;
  foods: SearchResultFood[];
}

export interface FoodDetail {
  fdcId: number;
  description: string;
  dataType: string;
  foodNutrients: FoodNutrient[];
}

export interface MacroNutrients {
  calories: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
}

// ---------------------------------------------------------------------------
// Cache
// ---------------------------------------------------------------------------

export class UsdaCache {
  private db: Database;
  private defaultTtlMs: number;

  constructor(dbPath: string = ":memory:", ttlMs: number = 24 * 60 * 60 * 1000) {
    this.db = new Database(dbPath);
    this.defaultTtlMs = ttlMs;
    this.db.run(`
      CREATE TABLE IF NOT EXISTS cache (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        expires_at INTEGER NOT NULL
      )
    `);
  }

  get<T>(key: string): T | null {
    const row = this.db
      .query<{ value: string; expires_at: number }, [string]>(
        "SELECT value, expires_at FROM cache WHERE key = ?"
      )
      .get(key);

    if (!row) return null;
    if (Date.now() > row.expires_at) {
      this.db.run("DELETE FROM cache WHERE key = ?", [key]);
      return null;
    }
    return JSON.parse(row.value) as T;
  }

  set<T>(key: string, value: T, ttlMs?: number): void {
    const expiresAt = Date.now() + (ttlMs ?? this.defaultTtlMs);
    this.db.run(
      "INSERT OR REPLACE INTO cache (key, value, expires_at) VALUES (?, ?, ?)",
      [key, JSON.stringify(value), expiresAt]
    );
  }

  /** Manually expire an entry (set its expires_at to the past). */
  expire(key: string): void {
    this.db.run("UPDATE cache SET expires_at = 0 WHERE key = ?", [key]);
  }

  /** Return the raw row so tests can inspect expires_at. */
  raw(key: string): { value: string; expires_at: number } | null {
    return this.db
      .query<{ value: string; expires_at: number }, [string]>(
        "SELECT value, expires_at FROM cache WHERE key = ?"
      )
      .get(key);
  }

  close(): void {
    this.db.close();
  }
}

// ---------------------------------------------------------------------------
// USDA FoodData Central Client
// ---------------------------------------------------------------------------

const BASE_URL = "https://api.nal.usda.gov/fdc/v1";

function apiKey(): string {
  return process.env.USDA_API_KEY ?? "DEMO_KEY";
}

/** Simple delay helper */
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Fetch with automatic retry on 429 (rate limit). */
async function fetchWithRetry(
  input: string | URL | Request,
  init?: RequestInit,
  retries = 2
): Promise<Response> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const res = await fetch(input, init);
    if (res.status === 429 && attempt < retries) {
      // Back off: 2s, 4s
      await delay(2000 * Math.pow(2, attempt));
      continue;
    }
    return res;
  }
  // Unreachable, but satisfies TS
  throw new Error("fetchWithRetry: exhausted retries");
}

function parseNutrient(n: any): FoodNutrient {
  return {
    nutrientId: n.nutrient?.id ?? n.nutrientId ?? 0,
    nutrientName: n.nutrient?.name ?? n.nutrientName ?? n.name ?? "",
    nutrientNumber: String(n.nutrient?.number ?? n.nutrientNumber ?? n.number ?? ""),
    unitName: n.nutrient?.unitName ?? n.unitName ?? "",
    value: n.amount ?? n.value ?? 0,
  };
}

export async function searchFoods(opts: SearchOptions): Promise<SearchResult> {
  const body: Record<string, unknown> = {
    query: opts.query,
    pageSize: opts.pageSize ?? 10,
    pageNumber: opts.pageNumber ?? 1,
  };
  if (opts.dataType) {
    body.dataType = opts.dataType;
  }

  const res = await fetchWithRetry(`${BASE_URL}/foods/search?api_key=${apiKey()}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    throw new Error(`USDA search failed: ${res.status} ${res.statusText}`);
  }

  const data = (await res.json()) as any;

  return {
    totalHits: data.totalHits ?? 0,
    foods: (data.foods ?? []).map((f: any) => ({
      fdcId: f.fdcId,
      description: f.description,
      dataType: f.dataType,
      brandOwner: f.brandOwner,
      score: f.score,
      foodNutrients: (f.foodNutrients ?? []).map(parseNutrient),
    })),
  };
}

/**
 * Fetch full food detail by FDC ID.
 *
 * Tries the singular `/food/{id}` endpoint first. If that returns 404
 * (which happens for some Foundation foods), falls back to the batch
 * `/foods` POST endpoint.
 */
export async function getFood(fdcId: number): Promise<FoodDetail> {
  // Try singular endpoint
  const res = await fetchWithRetry(`${BASE_URL}/food/${fdcId}?api_key=${apiKey()}`);

  if (res.ok) {
    const data = (await res.json()) as any;
    return {
      fdcId: data.fdcId,
      description: data.description,
      dataType: data.dataType,
      foodNutrients: (data.foodNutrients ?? []).map(parseNutrient),
    };
  }

  // Fallback: batch endpoint works for Foundation IDs that 404 on singular
  if (res.status === 404) {
    const batchRes = await fetchWithRetry(`${BASE_URL}/foods?api_key=${apiKey()}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fdcIds: [fdcId] }),
    });

    if (batchRes.ok) {
      const batchData = (await batchRes.json()) as any;
      // The batch endpoint returns an array
      const items = Array.isArray(batchData) ? batchData : [];
      if (items.length > 0) {
        const data = items[0];
        return {
          fdcId: data.fdcId,
          description: data.description,
          dataType: data.dataType,
          foodNutrients: (data.foodNutrients ?? []).map(parseNutrient),
        };
      }
    }
  }

  throw new Error(`USDA getFood failed: ${res.status} ${res.statusText}`);
}

// ---------------------------------------------------------------------------
// Cached variants
// ---------------------------------------------------------------------------

export async function cachedSearch(
  cache: UsdaCache,
  opts: SearchOptions
): Promise<SearchResult> {
  const key = `search:${JSON.stringify(opts)}`;
  const cached = cache.get<SearchResult>(key);
  if (cached) return cached;

  const result = await searchFoods(opts);
  cache.set(key, result);
  return result;
}

export async function cachedGetFood(
  cache: UsdaCache,
  fdcId: number
): Promise<FoodDetail> {
  const key = `food:${fdcId}`;
  const cached = cache.get<FoodDetail>(key);
  if (cached) return cached;

  const result = await getFood(fdcId);
  cache.set(key, result);
  return result;
}

// ---------------------------------------------------------------------------
// Nutrition helpers
// ---------------------------------------------------------------------------

/**
 * Extract the big-4 macronutrients from a food's nutrient list.
 * Uses USDA nutrient numbers: 208 (Energy/kcal), 203 (Protein), 205 (Carbs), 204 (Fat).
 */
export function extractMacros(food: { foodNutrients: FoodNutrient[] }): MacroNutrients {
  const byNumber = new Map(food.foodNutrients.map((n) => [n.nutrientNumber, n.value]));
  return {
    calories: byNumber.get("208") ?? null,
    protein: byNumber.get("203") ?? null,
    carbs: byNumber.get("205") ?? null,
    fat: byNumber.get("204") ?? null,
  };
}

// ---------------------------------------------------------------------------
// Food matching — pick the best USDA result for a free-text description
// ---------------------------------------------------------------------------

/**
 * Match a free-text food description (e.g. "rotisserie chicken") to the best
 * USDA FoodData Central result. Returns the matched food and its macros.
 *
 * Extracts macros directly from the search response's inline nutrients,
 * avoiding a second API call. Falls back to getFood if search nutrients
 * are missing.
 */
export async function matchFood(
  description: string,
  cache?: UsdaCache
): Promise<{ food: SearchResultFood; macros: MacroNutrients } | null> {
  const searchOpts: SearchOptions = {
    query: description,
    dataType: ["Foundation", "Survey (FNDDS)"],
    pageSize: 5,
  };

  const results = cache
    ? await cachedSearch(cache, searchOpts)
    : await searchFoods(searchOpts);

  if (results.foods.length === 0) return null;

  // The USDA API returns results ranked by relevance score. Pick the top hit.
  const best = results.foods[0];

  // Search results include inline nutrients — try to extract macros from those first.
  const macros = extractMacros(best);
  const hasMacros =
    macros.calories !== null || macros.protein !== null || macros.fat !== null;

  if (hasMacros) {
    return { food: best, macros };
  }

  // Fallback: fetch full detail
  const detail = cache
    ? await cachedGetFood(cache, best.fdcId)
    : await getFood(best.fdcId);

  return {
    food: best,
    macros: extractMacros(detail),
  };
}
