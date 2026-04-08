/**
 * Calorie Estimator Service — shared pipeline for meal estimation.
 *
 * Handles the full flow:
 *   1. Vision analysis (photo) or text-based estimation via Claude
 *   2. USDA cross-reference for each identified food item
 *   3. Confidence scoring with clarification generation
 *   4. Pantry deduction for home_inventory meals
 */

import { appDb } from "../db.ts";
import type { MealEstimate, FoodItemEstimate } from "../../schemas/calorie-estimate.ts";

// ── Configuration ──────────────────────────────────────────────────────

const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
const USDA_API_KEY = process.env.USDA_API_KEY;
const USDA_API_BASE = "https://api.nal.usda.gov/fdc/v1";

// ── Types ──────────────────────────────────────────────────────────────

export type SourceClassification =
  | "home_inventory"
  | "restaurant"
  | "takeout"
  | "event"
  | "other";

export type NutritionSource =
  | "usda_foundation"
  | "usda_branded"
  | "restaurant_menu"
  | "product_label"
  | "vision_estimate";

interface VisionResult {
  is_food: boolean;
  items: Array<{
    name: string;
    portion_description: string;
    calories: number;
    protein_g: number;
    carbs_g: number;
    fat_g: number;
    confidence: number;
  }>;
  source?: string;
  restaurant_name?: string;
  menu_item?: string;
  branded_product_name?: string;
  overall_confidence: number;
  clarification_question?: string;
}

interface UsdaMacros {
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
}

interface UsdaSearchFood {
  fdcId: number;
  description: string;
  dataType: string;
  brandName?: string;
  foodNutrients: Array<{
    nutrientNumber?: string;
    value?: number;
  }>;
  score?: number;
}

export interface PantryDeductionResult {
  deducted: boolean;
  items_deducted: Array<{ name: string; qty: number; unit: string }>;
}

export interface EstimationResult {
  meal_log_id: string;
  estimate: MealEstimate;
  pantry_deduction?: PantryDeductionResult;
}

// ── USDA helpers ───────────────────────────────────────────────────────

function extractMacros(nutrients: Array<{ nutrientNumber?: string; value?: number }>): UsdaMacros {
  const result: UsdaMacros = { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 };
  for (const n of nutrients) {
    const num = n.nutrientNumber ?? "";
    const val = n.value ?? 0;
    switch (num) {
      case "208": result.calories = val; break;
      case "203": result.protein_g = val; break;
      case "205": result.carbs_g = val; break;
      case "204": result.fat_g = val; break;
    }
  }
  return result;
}

async function searchUSDA(query: string): Promise<{ food: UsdaSearchFood; macros: UsdaMacros; dataType: string } | null> {
  if (!USDA_API_KEY) return null;

  try {
    const res = await fetch(`${USDA_API_BASE}/foods/search?api_key=${USDA_API_KEY}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, pageSize: 3 }),
    });

    if (!res.ok) return null;

    const data = await res.json() as { foods?: UsdaSearchFood[] };
    const foods = data.foods ?? [];
    if (foods.length === 0) return null;

    const best = foods[0];
    const macros = extractMacros(best.foodNutrients);

    // Only use USDA data if we got meaningful macros
    if (macros.calories > 0 || macros.protein_g > 0) {
      return { food: best, macros, dataType: best.dataType };
    }

    return null;
  } catch (error) {
    console.error("[calorie-estimator] USDA search error:", error instanceof Error ? error.message : "unknown");
    return null;
  }
}

// ── Confidence scoring ─────────────────────────────────────────────────

function scorePortionSpecificity(items: FoodItemEstimate[]): number {
  if (items.length === 0) return 0;
  let total = 0;
  for (const item of items) {
    const desc = item.portion_description.toLowerCase();
    let score = 0.3;
    if (/\d/.test(desc)) score += 0.2;
    if (/\b(g|oz|cup|tbsp|tsp|ml|liter|piece|slice|serving)\b/i.test(desc)) score += 0.2;
    if (/\d+\s*g\b/.test(desc)) score += 0.2;
    if (/\b(small|medium|large|regular)\b/i.test(desc)) score += 0.1;
    total += Math.min(1, score);
  }
  return total / items.length;
}

function computeConfidence(
  items: FoodItemEstimate[],
  usdaMatchCount: number,
  visionConfidence: number,
  sourceClarity: "clear" | "inferred" | "unknown",
): { score: number; needsClarification: boolean; clarificationQuestion?: string } {
  const itemCount = items.length === 0 ? 0 : items.length <= 3 ? 1.0 : items.length <= 6 ? 0.8 : 0.6;
  const portionSpec = scorePortionSpecificity(items);
  const usdaQuality = items.length > 0 ? usdaMatchCount / items.length : 0;
  const sourceClarityScore = sourceClarity === "clear" ? 1.0 : sourceClarity === "inferred" ? 0.6 : 0.3;

  const score = Math.max(0, Math.min(1,
    visionConfidence * 0.30 +
    itemCount * 0.15 +
    portionSpec * 0.25 +
    usdaQuality * 0.20 +
    sourceClarityScore * 0.10
  ));

  const roundedScore = Math.round(score * 100) / 100;
  const needsClarification = roundedScore < 0.7;

  let clarificationQuestion: string | undefined;
  if (needsClarification) {
    if (items.length === 0) {
      clarificationQuestion = "Could you describe what foods are in this meal and approximate portion sizes?";
    } else if (sourceClarityScore < 0.5) {
      clarificationQuestion = "Is this a home-cooked meal, restaurant food, or takeout/delivery?";
    } else if (portionSpec < 0.5) {
      const vague = items.find((i) => !/\d/.test(i.portion_description));
      clarificationQuestion = vague
        ? `How much ${vague.name} is in this portion? (e.g., half a plate, one cup, 6 ounces)`
        : "Could you estimate the portion sizes more precisely?";
    } else if (usdaQuality < 0.5 && items.length > 0) {
      const unmatched = items.find((i) => !i.usda_match);
      clarificationQuestion = unmatched
        ? `Could you confirm what "${unmatched.name}" is? Was it prepared with added oil or butter?`
        : "Was butter, oil, or sauce added to any of these items?";
    } else {
      clarificationQuestion = "Was butter, oil, or sauce added to any of these items? That can significantly affect the calorie count.";
    }
  }

  return { score: roundedScore, needsClarification, clarificationQuestion };
}

// ── Source classification ──────────────────────────────────────────────

function classifySource(raw: string | undefined, context?: string): { source: SourceClassification; clarity: "clear" | "inferred" | "unknown" } {
  const validSources = ["home_inventory", "restaurant", "takeout", "event", "other"] as const;
  if (raw && (validSources as readonly string[]).includes(raw)) {
    return { source: raw as SourceClassification, clarity: "clear" };
  }

  const ctx = (context ?? "").toLowerCase();
  if (/restaurant|dining out/i.test(ctx)) return { source: "restaurant", clarity: "inferred" };
  if (/takeout|delivery|doordash/i.test(ctx)) return { source: "takeout", clarity: "inferred" };
  if (/event|party|potluck/i.test(ctx)) return { source: "event", clarity: "inferred" };
  if (/gift|sample/i.test(ctx)) return { source: "other", clarity: "inferred" };
  if (/home|cooked|kitchen|made/i.test(ctx)) return { source: "home_inventory", clarity: "inferred" };

  return { source: "other", clarity: "unknown" };
}

// ── Vision prompt ──────────────────────────────────────────────────────

const VISION_SYSTEM_PROMPT = `You are a nutrition analysis assistant. When given a food image, identify each food item, estimate portion sizes, and provide calorie and macronutrient estimates.

You MUST respond with ONLY a valid JSON object matching this exact schema (no markdown, no code fences, no extra text):

{
  "is_food": true,
  "source": "home_inventory | restaurant | takeout | event | other",
  "restaurant_name": "string or null",
  "menu_item": "string or null",
  "branded_product_name": "string or null",
  "items": [
    {
      "name": "string",
      "portion_description": "string, e.g. '1 cup', '200g', '1 medium slice'",
      "calories": "number (kcal)",
      "protein_g": "number",
      "carbs_g": "number",
      "fat_g": "number",
      "confidence": "number between 0 and 1"
    }
  ],
  "overall_confidence": "number between 0 and 1",
  "clarification_question": "string or null"
}

Source classification:
- "home_inventory": Home-cooked meal, groceries
- "restaurant": Sit-down restaurant
- "takeout": Takeout, delivery, fast food
- "event": Party, catering, potluck
- "other": Gift, sample, unknown

If the image does not contain food, return: { "is_food": false, "source": "other", "items": [], "overall_confidence": 1.0 }`;

const TEXT_SYSTEM_PROMPT = `You are a nutrition analysis assistant. When given a text description of a meal, identify each food item, estimate portion sizes, and provide calorie and macronutrient estimates.

You MUST respond with ONLY a valid JSON object matching this exact schema (no markdown, no code fences, no extra text):

{
  "is_food": true,
  "source": "home_inventory | restaurant | takeout | event | other",
  "restaurant_name": "string or null",
  "menu_item": "string or null",
  "branded_product_name": "string or null",
  "items": [
    {
      "name": "string",
      "portion_description": "string, e.g. '1 cup', '200g', '1 medium slice'",
      "calories": "number (kcal)",
      "protein_g": "number",
      "carbs_g": "number",
      "fat_g": "number",
      "confidence": "number between 0 and 1"
    }
  ],
  "overall_confidence": "number between 0 and 1",
  "clarification_question": "string or null"
}

Be specific with portion sizes. Use standard measurements where possible.
If the description mentions a restaurant or brand, set the source accordingly.`;

// ── Core estimation functions ──────────────────────────────────────────

async function callClaudeVision(imageBase64: string, mediaType: string, context?: string): Promise<VisionResult | null> {
  if (!ANTHROPIC_API_KEY) return null;

  try {
    const contextLine = context ? `\nAdditional context: "${context}"` : "";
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
        system: VISION_SYSTEM_PROMPT,
        messages: [{
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: mediaType, data: imageBase64 } },
            { type: "text", text: `Analyze this food image. Identify every food item, estimate portion sizes, and provide calorie/macro estimates.${contextLine}\n\nRespond with ONLY the JSON object.` },
          ],
        }],
      }),
    });

    if (!response.ok) {
      console.error(`[calorie-estimator] Vision request failed: ${response.status}`);
      return null;
    }

    const result = await response.json() as { content?: Array<{ type: string; text: string }> };
    const text = result.content?.[0]?.text ?? "{}";
    const jsonStr = text.replace(/^```(?:json)?\s*/, "").replace(/\s*```$/, "");
    const jsonMatch = jsonStr.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;

    return JSON.parse(jsonMatch[0]) as VisionResult;
  } catch (error) {
    console.error("[calorie-estimator] Vision error:", error instanceof Error ? error.message : "unknown");
    return null;
  }
}

async function callClaudeText(description: string, context?: string): Promise<VisionResult | null> {
  if (!ANTHROPIC_API_KEY) return null;

  try {
    const contextLine = context ? `\nAdditional context: "${context}"` : "";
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
        system: TEXT_SYSTEM_PROMPT,
        messages: [{
          role: "user",
          content: `Estimate the calories and macros for this meal: "${description}"${contextLine}\n\nRespond with ONLY the JSON object.`,
        }],
      }),
    });

    if (!response.ok) {
      console.error(`[calorie-estimator] Text estimation request failed: ${response.status}`);
      return null;
    }

    const result = await response.json() as { content?: Array<{ type: string; text: string }> };
    const text = result.content?.[0]?.text ?? "{}";
    const jsonStr = text.replace(/^```(?:json)?\s*/, "").replace(/\s*```$/, "");
    const jsonMatch = jsonStr.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;

    return JSON.parse(jsonMatch[0]) as VisionResult;
  } catch (error) {
    console.error("[calorie-estimator] Text estimation error:", error instanceof Error ? error.message : "unknown");
    return null;
  }
}

// ── USDA cross-reference ───────────────────────────────────────────────

async function crossReferenceUSDA(items: FoodItemEstimate[]): Promise<{
  items: FoodItemEstimate[];
  nutritionSources: NutritionSource[];
  usdaMatchCount: number;
}> {
  const nutritionSources = new Set<NutritionSource>(["vision_estimate"]);
  let usdaMatchCount = 0;

  const enrichedItems = await Promise.all(items.map(async (item) => {
    const usdaResult = await searchUSDA(item.name);
    if (!usdaResult) return item;

    const { macros, dataType } = usdaResult;

    // Determine the USDA data source type
    const usdaSource: NutritionSource = dataType === "Branded" ? "usda_branded" : "usda_foundation";

    // Calculate a match confidence — USDA macros are per 100g,
    // so we use them as a sanity check / refinement rather than
    // blindly replacing. If the USDA data has meaningful values
    // and vision estimate is reasonably close, prefer USDA.
    const hasGoodMatch = macros.calories > 0;
    if (!hasGoodMatch) return item;

    usdaMatchCount++;
    nutritionSources.add(usdaSource);

    // Prefer USDA macros — scale from per-100g to the vision-estimated portion.
    // Use vision calories as a rough portion scaler if USDA per-100g data differs.
    const visionCal = item.calories || 1;
    const usdaCal100g = macros.calories || 1;
    const portionScale = visionCal / usdaCal100g;

    return {
      ...item,
      calories: Math.round(macros.calories * portionScale),
      protein_g: Math.round(macros.protein_g * portionScale * 10) / 10,
      carbs_g: Math.round(macros.carbs_g * portionScale * 10) / 10,
      fat_g: Math.round(macros.fat_g * portionScale * 10) / 10,
      usda_match: `${usdaSource}:${usdaResult.food.fdcId}`,
    };
  }));

  return {
    items: enrichedItems,
    nutritionSources: Array.from(nutritionSources),
    usdaMatchCount,
  };
}

// ── Pantry deduction ───────────────────────────────────────────────────

/**
 * Deduct consumed food items from the household's pantry.
 *
 * Uses the server's pantry_items table (in appDb) directly rather than
 * PantryLedger's standalone items table, since the server stores pantry
 * state in pantry_items.
 *
 * Matching is case-insensitive substring. For each matched pantry row we
 * deduct 1 unit (a rough heuristic; the vision model does not give us exact
 * pantry-unit quantities).
 */
function deductFromPantry(estimate: MealEstimate, householdId: string): PantryDeductionResult {
  if (estimate.source !== "home_inventory" || !estimate.deduct_from_pantry) {
    return { deducted: false, items_deducted: [] };
  }

  try {
    const deducted: Array<{ name: string; qty: number; unit: string }> = [];

    const findStmt = appDb.prepare(
      "SELECT id, item, qty, unit FROM pantry_items WHERE household_id = ? AND LOWER(item) LIKE ? AND qty > 0 ORDER BY expiry ASC LIMIT 1",
    );
    const updateStmt = appDb.prepare(
      "UPDATE pantry_items SET qty = MAX(0, qty - 1), updated_at = datetime('now') WHERE id = ?",
    );

    for (const item of estimate.items) {
      const pattern = `%${item.name.toLowerCase()}%`;
      const row = findStmt.get(householdId, pattern) as {
        id: string;
        item: string;
        qty: number;
        unit: string;
      } | null;

      if (row && row.qty > 0) {
        updateStmt.run(row.id);
        deducted.push({ name: row.item, qty: 1, unit: row.unit });
      }
    }

    return { deducted: deducted.length > 0, items_deducted: deducted };
  } catch (error) {
    console.error("[calorie-estimator] Pantry deduction error:", error instanceof Error ? error.message : "unknown");
    return { deducted: false, items_deducted: [] };
  }
}

// ── Main pipeline ──────────────────────────────────────────────────────

export async function estimateFromPhoto(
  imageBase64: string,
  mediaType: string,
  personId: string,
  householdId: string,
  context?: string,
  imageRef?: string,
): Promise<EstimationResult> {
  const mealLogId = crypto.randomUUID();
  const timestamp = new Date().toISOString();

  // Step 1: Claude Vision analysis
  const visionResult = await callClaudeVision(imageBase64, mediaType, context);

  if (!visionResult || !visionResult.is_food) {
    const estimate: MealEstimate = {
      image_ref: imageRef ?? mealLogId,
      person_id: personId,
      timestamp,
      is_food: false,
      source: "other",
      deduct_from_pantry: false,
      items: [],
      total_calories: 0,
      total_protein_g: 0,
      total_carbs_g: 0,
      total_fat_g: 0,
      overall_confidence: visionResult?.overall_confidence ?? 0.1,
      nutrition_sources: ["vision_estimate"],
      clarification_needed: true,
      clarification_question: "Could you describe what's in this meal?",
    };

    saveMealLog(mealLogId, personId, householdId, "photo", estimate);
    return { meal_log_id: mealLogId, estimate };
  }

  return buildEstimate(visionResult, mealLogId, personId, householdId, timestamp, context, imageRef ?? mealLogId, "photo");
}

export async function estimateFromText(
  description: string,
  personId: string,
  householdId: string,
  context?: string,
): Promise<EstimationResult> {
  const mealLogId = crypto.randomUUID();
  const timestamp = new Date().toISOString();

  // Step 1: Claude text analysis
  const visionResult = await callClaudeText(description, context);

  if (!visionResult || !visionResult.is_food) {
    const estimate: MealEstimate = {
      image_ref: `text:${mealLogId}`,
      person_id: personId,
      timestamp,
      is_food: false,
      source: "other",
      deduct_from_pantry: false,
      items: [],
      total_calories: 0,
      total_protein_g: 0,
      total_carbs_g: 0,
      total_fat_g: 0,
      overall_confidence: 0.1,
      nutrition_sources: ["vision_estimate"],
      clarification_needed: true,
      clarification_question: "Could you describe what foods are in this meal?",
    };

    saveMealLog(mealLogId, personId, householdId, "text", estimate);
    return { meal_log_id: mealLogId, estimate };
  }

  return buildEstimate(visionResult, mealLogId, personId, householdId, timestamp, context, `text:${mealLogId}`, "text");
}

async function buildEstimate(
  visionResult: VisionResult,
  mealLogId: string,
  personId: string,
  householdId: string,
  timestamp: string,
  context: string | undefined,
  imageRef: string,
  inputType: "photo" | "text",
): Promise<EstimationResult> {
  // Step 2: Classify source
  const { source, clarity } = classifySource(visionResult.source, context);

  // Step 3: Normalize items from vision
  const rawItems: FoodItemEstimate[] = (visionResult.items ?? []).map((item) => ({
    name: String(item.name ?? "Unknown food"),
    portion_description: String(item.portion_description ?? "1 serving"),
    calories: Math.round(Number(item.calories) || 0),
    protein_g: Math.round((Number(item.protein_g) || 0) * 10) / 10,
    carbs_g: Math.round((Number(item.carbs_g) || 0) * 10) / 10,
    fat_g: Math.round((Number(item.fat_g) || 0) * 10) / 10,
    confidence: Math.max(0, Math.min(1, Number(item.confidence) || 0.5)),
  }));

  // Step 4: USDA cross-reference
  const { items: enrichedItems, nutritionSources, usdaMatchCount } = await crossReferenceUSDA(rawItems);

  // Step 5: Compute totals
  const totalCalories = enrichedItems.reduce((sum, i) => sum + i.calories, 0);
  const totalProtein = Math.round(enrichedItems.reduce((sum, i) => sum + i.protein_g, 0) * 10) / 10;
  const totalCarbs = Math.round(enrichedItems.reduce((sum, i) => sum + i.carbs_g, 0) * 10) / 10;
  const totalFat = Math.round(enrichedItems.reduce((sum, i) => sum + i.fat_g, 0) * 10) / 10;

  // Step 6: Confidence scoring
  const visionConfidence = Math.max(0, Math.min(1, Number(visionResult.overall_confidence) || 0.5));
  const { score: overallConfidence, needsClarification, clarificationQuestion } = computeConfidence(
    enrichedItems,
    usdaMatchCount,
    visionConfidence,
    clarity,
  );

  const deductFromPantryFlag = source === "home_inventory";

  const estimate: MealEstimate = {
    image_ref: imageRef,
    person_id: personId,
    timestamp,
    is_food: true,
    source,
    deduct_from_pantry: deductFromPantryFlag,
    restaurant_name: visionResult.restaurant_name ?? undefined,
    menu_item: visionResult.menu_item ?? undefined,
    branded_product_name: visionResult.branded_product_name ?? undefined,
    items: enrichedItems,
    total_calories: totalCalories,
    total_protein_g: totalProtein,
    total_carbs_g: totalCarbs,
    total_fat_g: totalFat,
    overall_confidence: overallConfidence,
    nutrition_sources: nutritionSources,
    clarification_needed: needsClarification,
    clarification_question: needsClarification
      ? (clarificationQuestion ?? visionResult.clarification_question)
      : undefined,
  };

  // Step 7: Save meal log
  saveMealLog(mealLogId, personId, householdId, inputType, estimate);

  // Step 8: Pantry deduction
  let pantryDeduction: PantryDeductionResult | undefined;
  if (deductFromPantryFlag && !needsClarification) {
    pantryDeduction = deductFromPantry(estimate, householdId);
  }

  return { meal_log_id: mealLogId, estimate, pantry_deduction: pantryDeduction };
}

// ── Re-estimation with clarification ───────────────────────────────────

export async function reEstimateWithClarification(
  mealLogId: string,
  answer: string,
  householdId: string,
): Promise<EstimationResult | null> {
  // Load the existing meal log
  const row = appDb.prepare(
    "SELECT * FROM meal_logs WHERE id = ?",
  ).get(mealLogId) as {
    id: string;
    person_id: string;
    household_id: string;
    input_type: string;
    estimate_json: string;
  } | null;

  if (!row) return null;

  const previousEstimate = JSON.parse(row.estimate_json) as MealEstimate;
  const personId = row.person_id;

  // Build context from previous estimate + user answer
  const itemNames = previousEstimate.items.map((i) => `${i.name} (${i.portion_description})`).join(", ");
  const clarificationContext = `Previous estimate identified: ${itemNames}. The user was asked: "${previousEstimate.clarification_question}" and answered: "${answer}"`;

  // Re-estimate using text with the enriched context
  const visionResult = await callClaudeText(
    `${itemNames}. Additional info: ${answer}`,
    clarificationContext,
  );

  if (!visionResult) {
    // If re-estimation fails, just mark the existing one as clarified
    previousEstimate.clarification_needed = false;
    previousEstimate.clarification_question = undefined;
    saveMealLog(mealLogId, personId, householdId, row.input_type, previousEstimate);
    return { meal_log_id: mealLogId, estimate: previousEstimate };
  }

  const timestamp = new Date().toISOString();
  const result = await buildEstimate(
    visionResult,
    mealLogId,
    personId,
    householdId,
    timestamp,
    clarificationContext,
    previousEstimate.image_ref,
    row.input_type as "photo" | "text",
  );

  // Override — the clarification response should have higher confidence
  result.estimate.clarification_needed = false;
  result.estimate.clarification_question = undefined;

  // Now do pantry deduction if applicable (was deferred due to low confidence)
  if (result.estimate.source === "home_inventory" && result.estimate.deduct_from_pantry) {
    result.pantry_deduction = deductFromPantry(result.estimate, householdId);
  }

  // Update the meal log
  saveMealLog(mealLogId, personId, householdId, row.input_type, result.estimate);

  return result;
}

// ── Database helpers ───────────────────────────────────────────────────

function saveMealLog(
  id: string,
  personId: string,
  householdId: string,
  inputType: string,
  estimate: MealEstimate,
): void {
  try {
    const stmt = appDb.prepare(`
      INSERT INTO meal_logs (id, person_id, household_id, input_type, estimate_json, status, created_at)
      VALUES (?1, ?2, ?3, ?4, ?5, ?6, datetime('now'))
      ON CONFLICT (id) DO UPDATE SET
        estimate_json = excluded.estimate_json,
        status = excluded.status
    `);
    stmt.run(
      id,
      personId,
      householdId,
      inputType,
      JSON.stringify(estimate),
      estimate.clarification_needed ? "needs_clarification" : "estimated",
    );
  } catch (error) {
    console.error("[calorie-estimator] Failed to save meal log:", error instanceof Error ? error.message : "unknown");
  }
}
