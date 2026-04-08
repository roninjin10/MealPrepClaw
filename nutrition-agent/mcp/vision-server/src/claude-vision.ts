import Anthropic from "@anthropic-ai/sdk";
import type { FoodItemEstimate } from "../../../schemas/calorie-estimate";

// ── Types ─────────────────────────────────────────────────────────────────

export type SourceClassification =
  | "home_inventory"
  | "restaurant"
  | "takeout"
  | "event"
  | "other";

export interface VisionAnalysisResult {
  is_food: boolean;
  items: FoodItemEstimate[];
  source: SourceClassification;
  restaurant_name?: string;
  menu_item?: string;
  branded_product_name?: string;
  clarification_question?: string;
  raw_confidence: number;
}

// ── Prompt ─────────────────────────────────────────────────────────────────

const SYSTEM_PROMPT = `You are a nutrition analysis assistant. When given a food image, identify each food item, estimate portion sizes, and provide calorie and macronutrient estimates.

You MUST respond with ONLY a valid JSON object matching this exact schema (no markdown, no code fences, no extra text):

{
  "is_food": true,
  "source": "home_inventory | restaurant | takeout | event | other",
  "restaurant_name": "string or null — if restaurant/takeout is identified",
  "menu_item": "string or null — specific menu item if identifiable",
  "branded_product_name": "string or null — packaged product if visible",
  "items": [
    {
      "name": "string — name of the food item",
      "portion_description": "string — e.g. '1 cup', '200g', '1 medium slice'",
      "calories": "number — estimated kcal for this portion",
      "protein_g": "number — grams of protein",
      "carbs_g": "number — grams of carbohydrates",
      "fat_g": "number — grams of fat",
      "confidence": "number between 0 and 1 — confidence for this specific item"
    }
  ],
  "overall_confidence": "number between 0 and 1",
  "clarification_question": "string or null — if overall_confidence < 0.7, ask one specific question"
}

Source classification guidelines:
- "home_inventory": Home-cooked meal, food from groceries, eating at home
- "restaurant": Eating at a sit-down restaurant
- "takeout": Takeout containers, delivery packaging, fast food
- "event": Party food, catering, potluck, buffet
- "other": Gift, sample, unable to determine

Confidence scoring guidelines:
- 0.9-1.0: Clearly visible, common food with obvious portion size
- 0.7-0.89: Identifiable food but portion size is uncertain
- 0.5-0.69: Food is partially obscured or uncommon
- 0.3-0.49: Blurry, heavily processed, or very unusual food
- Below 0.3: Cannot meaningfully identify

Clarification questions should be specific and actionable:
- "Was that half or the whole container?"
- "Was butter or oil added during cooking?"
- "Regular or large size?"
- "Is that a 6-inch or 12-inch portion?"
Do NOT ask vague questions like "Can you tell me more about this food?"

If the image does not contain food, return: { "is_food": false, "source": "other", "items": [], "overall_confidence": 1.0 }`;

// ── Helpers ───────────────────────────────────────────────────────────────

type ImageMediaType = "image/jpeg" | "image/png" | "image/gif" | "image/webp";

function detectMediaType(data: string): ImageMediaType {
  // Check base64 magic bytes
  if (data.startsWith("/9j/")) return "image/jpeg";
  if (data.startsWith("iVBOR")) return "image/png";
  if (data.startsWith("R0lGOD")) return "image/gif";
  if (data.startsWith("UklGR")) return "image/webp";
  // Default to JPEG
  return "image/jpeg";
}

function isUrl(input: string): boolean {
  return input.startsWith("http://") || input.startsWith("https://");
}

function isBase64(input: string): boolean {
  // Heuristic: if it's long and doesn't look like a path/URL, treat as base64
  return !isUrl(input) && !input.includes("/") && input.length > 100;
}

async function buildImageBlock(
  imageRef: string,
): Promise<Anthropic.ImageBlockParam> {
  if (isUrl(imageRef)) {
    return {
      type: "image",
      source: { type: "url", url: imageRef },
    };
  }

  let base64Data: string;

  if (isBase64(imageRef)) {
    // Already base64 encoded
    base64Data = imageRef;
  } else {
    // File path — read and encode
    const file = Bun.file(imageRef);
    if (!(await file.exists())) {
      throw new Error(`Image file not found: ${imageRef}`);
    }
    const buffer = Buffer.from(await file.arrayBuffer());
    base64Data = buffer.toString("base64");
  }

  const mediaType = detectMediaType(base64Data);

  return {
    type: "image",
    source: { type: "base64", media_type: mediaType, data: base64Data },
  };
}

// ── Main Vision Function ──────────────────────────────────────────────────

/**
 * Send an image to Claude Vision API with a structured prompt for food analysis.
 * Returns typed food item estimates with confidence scores and source classification.
 */
export async function analyzeImage(
  imageRef: string,
  context?: string,
): Promise<VisionAnalysisResult> {
  const client = new Anthropic();

  const imageBlock = await buildImageBlock(imageRef);

  let userPrompt =
    "Analyze this food image. Identify every food item visible, estimate portion sizes, " +
    "and provide calorie and macronutrient estimates. Respond with ONLY the JSON object.";

  if (context) {
    userPrompt += `\n\nAdditional context from the user: "${context}"`;
  }

  const response = await client.messages.create({
    model: "claude-sonnet-4-20250514",
    max_tokens: 2048,
    system: SYSTEM_PROMPT,
    messages: [
      {
        role: "user",
        content: [
          imageBlock,
          { type: "text", text: userPrompt },
        ],
      },
    ],
  });

  const textBlock = response.content.find((b) => b.type === "text");
  if (!textBlock || textBlock.type !== "text") {
    throw new Error("No text response received from Claude Vision");
  }

  const raw = textBlock.text.trim();
  const jsonStr = raw.replace(/^```(?:json)?\s*/, "").replace(/\s*```$/, "");

  let parsed: any;
  try {
    parsed = JSON.parse(jsonStr);
  } catch {
    throw new Error(`Failed to parse Claude Vision response as JSON:\n${raw}`);
  }

  return normalizeVisionResult(parsed);
}

function normalizeVisionResult(data: any): VisionAnalysisResult {
  const items: FoodItemEstimate[] = (data.items ?? []).map((item: any) => ({
    name: String(item.name ?? "Unknown food"),
    portion_description: String(item.portion_description ?? "1 serving"),
    calories: Math.round(Number(item.calories) || 0),
    protein_g: Math.round((Number(item.protein_g) || 0) * 10) / 10,
    carbs_g: Math.round((Number(item.carbs_g) || 0) * 10) / 10,
    fat_g: Math.round((Number(item.fat_g) || 0) * 10) / 10,
    confidence: Math.max(0, Math.min(1, Number(item.confidence) || 0.5)),
    usda_match: item.usda_match,
  }));

  const validSources = ["home_inventory", "restaurant", "takeout", "event", "other"] as const;
  const source = validSources.includes(data.source) ? data.source : "other";

  return {
    is_food: data.is_food !== false,
    items,
    source,
    restaurant_name: data.restaurant_name || undefined,
    menu_item: data.menu_item || undefined,
    branded_product_name: data.branded_product_name || undefined,
    clarification_question: data.clarification_question || undefined,
    raw_confidence: Math.max(0, Math.min(1, Number(data.overall_confidence) || 0.5)),
  };
}
