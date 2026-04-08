/**
 * In-process MCP tool implementations.
 *
 * These mirror the tool signatures from the standalone MCP servers
 * (healthkit-server, instacart-bridge, vision-server) but run in the
 * same Bun process as the main server. Smithers workflows call them
 * as tool functions rather than through subprocess MCP transport.
 */

import { z } from "zod";
import { stmts, healthDb, cacheDb } from "./db.ts";
import { dbAll, dbGet, dbRun } from "./db-utils.ts";
import { dailyHealthSchema, type DailyHealth } from "./schemas/health-summary.ts";

// ── Configuration ───────────────────────────────────────────────────

const USDA_API_BASE = "https://api.nal.usda.gov/fdc/v1";
const USDA_API_KEY = process.env.USDA_API_KEY;
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
const INSTACART_API_KEY = process.env.INSTACART_API_KEY;
const INSTACART_BASE_URL = process.env.INSTACART_BASE_URL ?? "https://connect.instacart.com/idp/v1";
const CACHE_TTL_HOURS = 24;
const USDA_CACHE_TTL_HOURS = 168; // 7 days

// ── Tool result type ────────────────────────────────────────────────

type ToolResult = {
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
};

function textResult(data: unknown, isError = false): ToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(data) }],
    ...(isError ? { isError: true } : {}),
  };
}

// ── Health tools ────────────────────────────────────────────────────

interface HealthRow {
  person_id: string;
  date: string;
  active_kcal: number;
  basal_kcal: number;
  steps: number;
  exercise_minutes: number;
  weight_kg: number | null;
  workouts_json: string;
}

function rowToDailyHealth(row: HealthRow): DailyHealth {
  return {
    person_id: row.person_id,
    date: row.date,
    active_kcal: row.active_kcal,
    basal_kcal: row.basal_kcal,
    steps: row.steps,
    exercise_minutes: row.exercise_minutes,
    weight_kg: row.weight_kg ?? undefined,
    workouts: JSON.parse(row.workouts_json || "[]"),
  };
}

export async function healthReceiveDaily(args: {
  summary: z.infer<typeof dailyHealthSchema>;
}): Promise<ToolResult> {
  try {
    const parsed = dailyHealthSchema.parse(args.summary);
    dbRun(
      stmts.upsertDailyHealth,
      "tools.healthReceiveDaily.upsertDailyHealth",
      parsed.person_id,
      parsed.date,
      parsed.active_kcal,
      parsed.basal_kcal,
      parsed.steps,
      parsed.exercise_minutes,
      parsed.weight_kg ?? null,
      JSON.stringify(parsed.workouts),
      null,
    );

    return textResult({
      status: "stored",
      person_id: parsed.person_id,
      date: parsed.date,
      total_kcal: parsed.active_kcal + parsed.basal_kcal,
    });
  } catch (err) {
    return textResult({ status: "error", error: String(err) }, true);
  }
}

export async function healthGetDaily(args: {
  person_id: string;
  date: string;
}): Promise<ToolResult> {
  const row = dbGet(
    stmts.getHealthDay,
    "tools.healthGetDaily.getHealthDay",
    args.person_id,
    args.date,
  ) as HealthRow | null;
  if (!row) {
    return textResult({ status: "not_found", person_id: args.person_id, date: args.date });
  }
  const day = rowToDailyHealth(row);
  return textResult({ status: "found", ...day, total_kcal: day.active_kcal + day.basal_kcal });
}

export async function healthGetWeeklySummary(args: {
  person_id: string;
  period_start: string;
  period_end: string;
}): Promise<ToolResult> {
  const rows = dbAll(
    stmts.getHealthRange,
    "tools.healthGetWeeklySummary.getHealthRange",
    args.person_id,
    args.period_start,
    args.period_end,
  ) as HealthRow[];
  if (rows.length === 0) {
    return textResult({
      status: "no_data",
      person_id: args.person_id,
      period_start: args.period_start,
      period_end: args.period_end,
    });
  }

  const days = rows.map(rowToDailyHealth);
  const avg = (arr: number[]) => arr.length === 0 ? 0 : arr.reduce((a, b) => a + b, 0) / arr.length;

  const daysWithWeight = days.filter((d) => d.weight_kg != null);
  const weightTrend = daysWithWeight.length > 0 ? daysWithWeight[daysWithWeight.length - 1].weight_kg : undefined;

  return textResult({
    person_id: args.person_id,
    period_start: args.period_start,
    period_end: args.period_end,
    avg_active_kcal: Math.round(avg(days.map((d) => d.active_kcal))),
    avg_basal_kcal: Math.round(avg(days.map((d) => d.basal_kcal))),
    avg_total_kcal: Math.round(avg(days.map((d) => d.active_kcal + d.basal_kcal))),
    avg_steps: Math.round(avg(days.map((d) => d.steps))),
    avg_exercise_minutes: Math.round(avg(days.map((d) => d.exercise_minutes))),
    workout_count: days.reduce((sum, d) => sum + d.workouts.length, 0),
    weight_trend_kg: weightTrend,
    days,
  });
}

export async function healthListPersons(): Promise<ToolResult> {
  const rows = dbAll(
    stmts.listHealthPersons,
    "tools.healthListPersons.listHealthPersons",
  ) as Array<{
    person_id: string;
    earliest_date: string;
    latest_date: string;
    day_count: number;
  }>;

  return textResult({
    count: rows.length,
    persons: rows.map((r) => ({
      person_id: r.person_id,
      earliest_date: r.earliest_date,
      latest_date: r.latest_date,
      day_count: r.day_count,
    })),
  });
}

// ── Instacart tools ─────────────────────────────────────────────────

async function instacartFetch(path: string, options: RequestInit = {}): Promise<Response> {
  if (!INSTACART_API_KEY) {
    throw new Error("INSTACART_API_KEY not configured");
  }
  const url = `${INSTACART_BASE_URL}${path}`;
  const response = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${INSTACART_API_KEY}`,
      "Content-Type": "application/json",
      Accept: "application/json",
      ...options.headers,
    },
  });
  if (!response.ok) {
    // Log status only — never include response bodies that might echo API keys
    throw new Error(`Instacart API returned ${response.status}`);
  }
  return response;
}

// Cache helpers for instacart
const getInstacartCache = cacheDb.prepare(`
  SELECT response_json, fetched_at FROM instacart_product_cache
  WHERE cache_key = ?1
    AND datetime(fetched_at, '+' || ?2 || ' hours') > datetime('now')
`);

const setInstacartCache = cacheDb.prepare(`
  INSERT OR REPLACE INTO instacart_product_cache (cache_key, query, response_json)
  VALUES (?1, ?2, ?3)
`);

export async function instacartSearchProducts(args: {
  query: string;
  store_name?: string;
  location?: string;
}): Promise<ToolResult> {
  const cacheKey = `search:${args.query.toLowerCase().trim()}:${args.store_name?.toLowerCase() ?? "any"}:${args.location ?? "any"}`;

  const cached = dbGet(
    getInstacartCache,
    "tools.instacartSearchProducts.getInstacartCache",
    cacheKey,
    CACHE_TTL_HOURS,
  ) as { response_json: string } | null;
  if (cached) {
    return textResult({ ...JSON.parse(cached.response_json), cached: true });
  }

  try {
    const body: Record<string, unknown> = { query: args.query };
    if (args.store_name) body.store_name = args.store_name;
    if (args.location) body.location = args.location;

    const response = await instacartFetch("/products/search", {
      method: "POST",
      body: JSON.stringify(body),
    });
    const data = await response.json() as { products?: Array<Record<string, unknown>> };

    const result = {
      query: args.query,
      result_count: data.products?.length ?? 0,
      products: (data.products ?? []).map((p) => ({
        instacart_product_id: p.id,
        name: p.name,
        brand: p.brand ?? null,
        price: p.price ?? null,
        size: p.size ?? null,
        in_stock: p.in_stock ?? true,
      })),
    };

    dbRun(
      setInstacartCache,
      "tools.instacartSearchProducts.setInstacartCache",
      cacheKey,
      args.query,
      JSON.stringify(result),
    );
    return textResult(result);
  } catch (err) {
    return textResult({ query: args.query, error: String(err), products: [] }, true);
  }
}

export async function instacartBuildCartLink(args: {
  items: Array<{
    product_name: string;
    quantity: number;
    instacart_product_id?: string;
    notes?: string;
  }>;
  store_preference?: string;
  zip_code: string;
}): Promise<ToolResult> {
  const linkId = `link_${Date.now()}`;
  try {
    const body: Record<string, unknown> = {
      line_items: args.items.map((item) => ({
        name: item.product_name,
        quantity: item.quantity,
        product_id: item.instacart_product_id ?? null,
        note: item.notes ?? null,
      })),
      zip_code: args.zip_code,
    };
    if (args.store_preference) body.store_name = args.store_preference;

    const response = await instacartFetch("/carts", {
      method: "POST",
      body: JSON.stringify(body),
    });
    const data = await response.json() as Record<string, unknown>;
    const instacartUrl = (data.url ?? data.cart_url ?? data.checkout_url) as string;

    // Store the link
    const insertLink = cacheDb.prepare(`
      INSERT INTO instacart_cart_links (link_id, items_json, instacart_url)
      VALUES (?1, ?2, ?3)
    `);
    dbRun(
      insertLink,
      "tools.instacartBuildCartLink.insertLink",
      linkId,
      JSON.stringify(args.items),
      instacartUrl,
    );

    return textResult({
      link_id: linkId,
      instacart_link: instacartUrl,
      items_count: args.items.length,
      status: "link_generated",
    });
  } catch (err) {
    return textResult({ link_id: linkId, error: String(err) }, true);
  }
}

export async function instacartCreateRecipePage(args: {
  title: string;
  items: Array<{ name: string; quantity?: string; notes?: string }>;
  instructions?: string;
}): Promise<ToolResult> {
  try {
    const body: Record<string, unknown> = {
      title: args.title,
      line_items: args.items.map((item) => ({
        name: item.name,
        quantity: item.quantity ?? null,
        note: item.notes ?? null,
      })),
    };
    if (args.instructions) body.instructions = args.instructions;

    const response = await instacartFetch("/recipes", {
      method: "POST",
      body: JSON.stringify(body),
    });
    const data = await response.json() as Record<string, unknown>;

    return textResult({
      title: args.title,
      recipe_url: data.url ?? data.recipe_url,
      item_count: args.items.length,
    });
  } catch (err) {
    return textResult({ title: args.title, error: String(err) }, true);
  }
}

export async function instacartGetNearbyRetailers(args: {
  zip_code: string;
}): Promise<ToolResult> {
  try {
    const response = await instacartFetch(`/retailers?zip_code=${encodeURIComponent(args.zip_code)}`);
    const data = await response.json() as { retailers?: Array<Record<string, unknown>> };

    return textResult({
      zip_code: args.zip_code,
      retailer_count: data.retailers?.length ?? 0,
      retailers: (data.retailers ?? []).map((r) => ({
        retailer_id: r.id,
        retailer_name: r.name,
        delivery_available: r.delivery_available ?? true,
        pickup_available: r.pickup_available ?? false,
      })),
    });
  } catch (err) {
    return textResult({ zip_code: args.zip_code, error: String(err), retailers: [] }, true);
  }
}

// ── Vision tools ────────────────────────────────────────────────────

// USDA cache helpers
const getUsdaSearchCache = cacheDb.prepare(`
  SELECT response_json, fetched_at FROM usda_search_cache
  WHERE cache_key = ?1
    AND datetime(fetched_at, '+' || ?2 || ' hours') > datetime('now')
`);

const setUsdaSearchCache = cacheDb.prepare(`
  INSERT OR REPLACE INTO usda_search_cache (cache_key, query, response_json)
  VALUES (?1, ?2, ?3)
`);

const getUsdaFoodCache = cacheDb.prepare(`
  SELECT response_json, fetched_at FROM usda_food_cache
  WHERE fdc_id = ?1
    AND datetime(fetched_at, '+' || ?2 || ' hours') > datetime('now')
`);

const setUsdaFoodCache = cacheDb.prepare(`
  INSERT OR REPLACE INTO usda_food_cache (fdc_id, response_json)
  VALUES (?1, ?2)
`);

interface UsdaSearchFood {
  fdcId: number;
  description: string;
  dataType: string;
  brandName?: string;
  brandOwner?: string;
  foodNutrients: Array<{
    nutrientNumber?: string;
    value?: number;
  }>;
  score?: number;
}

function extractMacros(nutrients: Array<{ nutrientNumber?: string; value?: number; nutrient?: { number: string }; amount?: number }>) {
  const result = { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 };
  for (const n of nutrients) {
    const num = n.nutrientNumber ?? n.nutrient?.number ?? "";
    const val = n.value ?? n.amount ?? 0;
    switch (num) {
      case "208": result.calories = val; break;
      case "203": result.protein_g = val; break;
      case "205": result.carbs_g = val; break;
      case "204": result.fat_g = val; break;
    }
  }
  return result;
}

export async function visionEstimateMeal(args: {
  image_ref: string;
  person_id: string;
  context?: string;
}): Promise<ToolResult> {
  const contextLower = (args.context ?? "").toLowerCase();
  let source: string = "home_inventory";
  if (/restaurant|dining out/i.test(contextLower)) source = "restaurant";
  else if (/takeout|delivery|doordash/i.test(contextLower)) source = "takeout";
  else if (/event|party|potluck/i.test(contextLower)) source = "event";
  else if (/gift|sample/i.test(contextLower)) source = "other";

  // Try to read image
  let imageBase64: string | null = null;
  try {
    if (args.image_ref.startsWith("http://") || args.image_ref.startsWith("https://")) {
      const resp = await fetch(args.image_ref);
      if (resp.ok) {
        imageBase64 = Buffer.from(await resp.arrayBuffer()).toString("base64");
      }
    } else {
      const file = Bun.file(args.image_ref);
      if (await file.exists()) {
        imageBase64 = Buffer.from(await file.arrayBuffer()).toString("base64");
      }
    }
  } catch {
    // Image loading failed
  }

  // If we have the image and API key, use Claude Vision
  if (imageBase64 && ANTHROPIC_API_KEY) {
    try {
      const ext = args.image_ref.split(".").pop()?.toLowerCase();
      const mediaType = ext === "png" ? "image/png" : "image/jpeg";
      const contextLine = args.context ? `\nAdditional context: "${args.context}"` : "";

      const response = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "x-api-key": ANTHROPIC_API_KEY,
          "anthropic-version": "2023-06-01",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: "claude-sonnet-4-20250514",
          max_tokens: 2048,
          messages: [{
            role: "user",
            content: [
              { type: "image", source: { type: "base64", media_type: mediaType, data: imageBase64 } },
              { type: "text", text: `Analyze this food photo. Identify each food item, estimate portion size, and provide calorie/macro estimates.${contextLine}\n\nReturn ONLY a JSON object: { "is_food": boolean, "items": [{"name": string, "portion_description": string, "calories": number, "protein_g": number, "carbs_g": number, "fat_g": number, "confidence": number}], "total_calories": number, "total_protein_g": number, "total_carbs_g": number, "total_fat_g": number, "overall_confidence": number }` },
            ],
          }],
        }),
      });

      if (response.ok) {
        const result = await response.json() as { content: Array<{ text: string }> };
        const text = result.content?.[0]?.text ?? "{}";
        const jsonMatch = text.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]);
          return textResult({
            image_ref: args.image_ref,
            person_id: args.person_id,
            timestamp: new Date().toISOString(),
            source,
            deduct_from_pantry: source === "home_inventory",
            ...parsed,
            nutrition_sources: ["vision_estimate"],
          });
        }
      }
    } catch (err) {
      // Log message only — never log full error objects that might contain API keys
      console.error("[tools/vision] Vision API error:", err instanceof Error ? err.message : "unknown error");
    }
  }

  // Fallback: text-based estimate from context
  return textResult({
    image_ref: args.image_ref,
    person_id: args.person_id,
    timestamp: new Date().toISOString(),
    is_food: false,
    source,
    deduct_from_pantry: source === "home_inventory",
    items: [],
    total_calories: 0,
    total_protein_g: 0,
    total_carbs_g: 0,
    total_fat_g: 0,
    overall_confidence: 0.1,
    nutrition_sources: ["vision_estimate"],
    clarification_needed: true,
    clarification_question: "Could you describe what's in this meal?",
  });
}

export async function visionUsdaSearch(args: {
  query: string;
  data_type?: string;
  page_size?: number;
}): Promise<ToolResult> {
  if (!USDA_API_KEY) {
    return textResult({ error: "USDA_API_KEY not configured", query: args.query }, true);
  }

  const pageSize = args.page_size ?? 5;
  const cacheKey = `search:${args.query.toLowerCase().trim()}:${args.data_type ?? "all"}:${pageSize}`;

  const cached = dbGet(
    getUsdaSearchCache,
    "tools.visionUsdaSearch.getUsdaSearchCache",
    cacheKey,
    USDA_CACHE_TTL_HOURS,
  ) as { response_json: string } | null;
  if (cached) {
    return textResult(JSON.parse(cached.response_json));
  }

  try {
    const params = new URLSearchParams({
      api_key: USDA_API_KEY,
      query: args.query,
      pageSize: String(pageSize),
    });
    if (args.data_type) params.set("dataType", args.data_type);

    const response = await fetch(`${USDA_API_BASE}/foods/search?${params}`);
    if (!response.ok) {
      throw new Error(`USDA API returned ${response.status}`);
    }

    const data = await response.json() as {
      totalHits: number;
      foods: UsdaSearchFood[];
    };

    const result = {
      query: args.query,
      total_hits: data.totalHits,
      returned: data.foods.length,
      foods: data.foods.map((food) => {
        const macros = extractMacros(food.foodNutrients);
        return {
          fdc_id: food.fdcId,
          description: food.description,
          data_type: food.dataType,
          brand_name: food.brandName ?? null,
          per_100g: {
            calories: Math.round(macros.calories),
            protein_g: Math.round(macros.protein_g * 10) / 10,
            carbs_g: Math.round(macros.carbs_g * 10) / 10,
            fat_g: Math.round(macros.fat_g * 10) / 10,
          },
        };
      }),
    };

    dbRun(
      setUsdaSearchCache,
      "tools.visionUsdaSearch.setUsdaSearchCache",
      cacheKey,
      args.query,
      JSON.stringify(result),
    );
    return textResult(result);
  } catch (err) {
    return textResult({ error: String(err), query: args.query }, true);
  }
}

export async function visionUsdaFoodDetails(args: {
  fdc_id: string;
}): Promise<ToolResult> {
  if (!USDA_API_KEY) {
    return textResult({ error: "USDA_API_KEY not configured", fdc_id: args.fdc_id }, true);
  }

  const cached = dbGet(
    getUsdaFoodCache,
    "tools.visionUsdaFoodDetails.getUsdaFoodCache",
    args.fdc_id,
    USDA_CACHE_TTL_HOURS,
  ) as { response_json: string } | null;
  if (cached) {
    return textResult(JSON.parse(cached.response_json));
  }

  try {
    const response = await fetch(`${USDA_API_BASE}/food/${args.fdc_id}?api_key=${USDA_API_KEY}`);
    if (!response.ok) {
      throw new Error(`USDA API returned ${response.status}`);
    }

    const data = await response.json() as {
      fdcId: number;
      description: string;
      dataType: string;
      foodNutrients: Array<{ nutrient?: { number: string; name: string; unitName: string }; amount?: number }>;
      servingSize?: number;
      servingSizeUnit?: string;
      foodPortions?: Array<{ gramWeight: number; portionDescription: string; amount: number; measureUnit: { name: string } }>;
    };

    const macros = extractMacros(data.foodNutrients);

    const result = {
      fdc_id: data.fdcId,
      description: data.description,
      data_type: data.dataType,
      serving_size: data.servingSize ? `${data.servingSize}${data.servingSizeUnit ?? "g"}` : null,
      macros_per_100g: {
        calories: Math.round(macros.calories),
        protein_g: Math.round(macros.protein_g * 10) / 10,
        carbs_g: Math.round(macros.carbs_g * 10) / 10,
        fat_g: Math.round(macros.fat_g * 10) / 10,
      },
      portions: (data.foodPortions ?? []).map((p) => ({
        description: p.portionDescription,
        gram_weight: p.gramWeight,
        amount: p.amount,
        unit: p.measureUnit?.name,
      })),
    };

    dbRun(
      setUsdaFoodCache,
      "tools.visionUsdaFoodDetails.setUsdaFoodCache",
      args.fdc_id,
      JSON.stringify(result),
    );
    return textResult(result);
  } catch (err) {
    return textResult({ error: String(err), fdc_id: args.fdc_id }, true);
  }
}

// ── Tool registry ───────────────────────────────────────────────────

export type ToolName =
  | "health.receive_daily"
  | "health.get_daily"
  | "health.get_weekly_summary"
  | "health.list_persons"
  | "instacart.search_products"
  | "instacart.build_cart_link"
  | "instacart.create_recipe_page"
  | "instacart.get_nearby_retailers"
  | "vision.estimate_meal"
  | "vision.usda_search"
  | "vision.usda_food_details";

/**
 * Registry of all tool functions. Used by the gateway to execute tool
 * calls from smithers workflows.
 */
export const toolRegistry: Record<ToolName, (args: any) => Promise<ToolResult>> = {
  "health.receive_daily": healthReceiveDaily,
  "health.get_daily": healthGetDaily,
  "health.get_weekly_summary": healthGetWeeklySummary,
  "health.list_persons": healthListPersons,
  "instacart.search_products": instacartSearchProducts,
  "instacart.build_cart_link": instacartBuildCartLink,
  "instacart.create_recipe_page": instacartCreateRecipePage,
  "instacart.get_nearby_retailers": instacartGetNearbyRetailers,
  "vision.estimate_meal": visionEstimateMeal,
  "vision.usda_search": visionUsdaSearch,
  "vision.usda_food_details": visionUsdaFoodDetails,
};

/**
 * Execute a tool by name. Returns the tool result or an error result.
 */
export async function executeTool(name: string, args: unknown): Promise<ToolResult> {
  const fn = toolRegistry[name as ToolName];
  if (!fn) {
    return textResult({ error: `Unknown tool: ${name}` }, true);
  }
  try {
    return await fn(args);
  } catch (err) {
    return textResult({ error: `Tool execution failed: ${err}` }, true);
  }
}
