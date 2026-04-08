import Anthropic from "@anthropic-ai/sdk";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";

// ── Types ──────────────────────────────────────────────────────────────────────

export interface FoodItem {
  name: string;
  estimatedPortion: string;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
}

export interface CalorieEstimate {
  foodItems: FoodItem[];
  totalCalories: number;
  totalProtein_g: number;
  totalCarbs_g: number;
  totalFat_g: number;
  confidence: number;
  clarificationQuestion?: string;
}

// ── Prompt ──────────────────────────────────────────────────────────────────────

const SYSTEM_PROMPT = `You are a nutrition analysis assistant. When given a food image, identify each food item, estimate portion sizes, and provide calorie and macronutrient estimates.

You MUST respond with ONLY a valid JSON object matching this exact schema (no markdown, no code fences, no extra text):

{
  "foodItems": [
    {
      "name": "string — name of the food item",
      "estimatedPortion": "string — e.g. '1 cup', '200g', '1 medium slice'",
      "calories": "number — estimated kcal for this portion",
      "protein_g": "number — grams of protein",
      "carbs_g": "number — grams of carbohydrates",
      "fat_g": "number — grams of fat"
    }
  ],
  "totalCalories": "number — sum of all item calories",
  "totalProtein_g": "number — sum of all protein",
  "totalCarbs_g": "number — sum of all carbs",
  "totalFat_g": "number — sum of all fat",
  "confidence": "number between 0 and 1 — how confident you are in the identification. 1.0 = clearly identifiable common food with visible portion. 0.3 = blurry, obscured, or very unusual food.",
  "clarificationQuestion": "string or null — if confidence < 0.7, ask one question that would help improve the estimate"
}

Guidelines for confidence scoring:
- 0.9-1.0: Clearly visible, common food with obvious portion size
- 0.7-0.89: Identifiable food but portion size is uncertain
- 0.5-0.69: Food is partially obscured or uncommon; include a clarificationQuestion
- 0.3-0.49: Blurry, heavily processed, or very unusual food; include a clarificationQuestion
- Below 0.3: Cannot meaningfully identify; include a clarificationQuestion`;

const USER_PROMPT =
  "Analyze this food image. Identify every food item visible, estimate portion sizes, and provide calorie and macronutrient estimates. Respond with ONLY the JSON object.";

// ── Helpers ─────────────────────────────────────────────────────────────────────

type ImageMediaType = "image/jpeg" | "image/png" | "image/gif" | "image/webp";

const MIME_MAP: Record<string, ImageMediaType> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".webp": "image/webp",
};

function isUrl(input: string): boolean {
  return input.startsWith("http://") || input.startsWith("https://");
}

async function buildImageBlock(
  input: string,
): Promise<Anthropic.ImageBlockParam> {
  if (isUrl(input)) {
    return {
      type: "image",
      source: { type: "url", url: input },
    };
  }

  // Local file path — read and base64-encode
  const ext = extname(input).toLowerCase();
  const mediaType = MIME_MAP[ext];
  if (!mediaType) {
    throw new Error(
      `Unsupported image format: ${ext}. Supported: ${Object.keys(MIME_MAP).join(", ")}`,
    );
  }

  const buffer = await readFile(input);
  const data = buffer.toString("base64");

  return {
    type: "image",
    source: { type: "base64", media_type: mediaType, data },
  };
}

// ── Main function ───────────────────────────────────────────────────────────────

export async function estimateCalories(
  imagePathOrUrl: string,
  options?: { apiKey?: string; model?: string },
): Promise<CalorieEstimate> {
  const client = new Anthropic({
    apiKey: options?.apiKey ?? process.env.ANTHROPIC_API_KEY,
  });

  const imageBlock = await buildImageBlock(imagePathOrUrl);

  const response = await client.messages.create({
    model: options?.model ?? "claude-sonnet-4-20250514",
    max_tokens: 1024,
    system: SYSTEM_PROMPT,
    messages: [
      {
        role: "user",
        content: [
          imageBlock,
          { type: "text", text: USER_PROMPT },
        ],
      },
    ],
  });

  // Extract text from the response
  const textBlock = response.content.find((b) => b.type === "text");
  if (!textBlock || textBlock.type !== "text") {
    throw new Error("No text response received from Claude");
  }

  const raw = textBlock.text.trim();

  // Strip markdown code fences if the model wraps the JSON anyway
  const jsonStr = raw.replace(/^```(?:json)?\s*/, "").replace(/\s*```$/, "");

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonStr);
  } catch {
    throw new Error(`Failed to parse Claude response as JSON:\n${raw}`);
  }

  return validateEstimate(parsed);
}

// ── Validation ──────────────────────────────────────────────────────────────────

function validateEstimate(data: unknown): CalorieEstimate {
  if (typeof data !== "object" || data === null) {
    throw new Error("Response is not an object");
  }

  const obj = data as Record<string, unknown>;

  if (!Array.isArray(obj.foodItems) || obj.foodItems.length === 0) {
    throw new Error("foodItems must be a non-empty array");
  }

  const foodItems: FoodItem[] = obj.foodItems.map(
    (item: unknown, i: number) => {
      if (typeof item !== "object" || item === null) {
        throw new Error(`foodItems[${i}] is not an object`);
      }
      const fi = item as Record<string, unknown>;
      return {
        name: String(fi.name),
        estimatedPortion: String(fi.estimatedPortion),
        calories: requirePositiveNumber(fi.calories, `foodItems[${i}].calories`),
        protein_g: requireNonNegativeNumber(fi.protein_g, `foodItems[${i}].protein_g`),
        carbs_g: requireNonNegativeNumber(fi.carbs_g, `foodItems[${i}].carbs_g`),
        fat_g: requireNonNegativeNumber(fi.fat_g, `foodItems[${i}].fat_g`),
      };
    },
  );

  const totalCalories = requirePositiveNumber(obj.totalCalories, "totalCalories");
  const totalProtein_g = requireNonNegativeNumber(obj.totalProtein_g, "totalProtein_g");
  const totalCarbs_g = requireNonNegativeNumber(obj.totalCarbs_g, "totalCarbs_g");
  const totalFat_g = requireNonNegativeNumber(obj.totalFat_g, "totalFat_g");

  const confidence = requireNumber(obj.confidence, "confidence");
  if (confidence < 0 || confidence > 1) {
    throw new Error(`confidence must be between 0 and 1, got ${confidence}`);
  }

  const result: CalorieEstimate = {
    foodItems,
    totalCalories,
    totalProtein_g,
    totalCarbs_g,
    totalFat_g,
    confidence,
  };

  if (confidence < 0.7 && typeof obj.clarificationQuestion === "string") {
    result.clarificationQuestion = obj.clarificationQuestion;
  } else if (typeof obj.clarificationQuestion === "string" && obj.clarificationQuestion.length > 0) {
    result.clarificationQuestion = obj.clarificationQuestion;
  }

  return result;
}

function requireNumber(value: unknown, label: string): number {
  const n = Number(value);
  if (Number.isNaN(n)) {
    throw new Error(`${label} must be a number, got ${typeof value}`);
  }
  return n;
}

function requirePositiveNumber(value: unknown, label: string): number {
  const n = requireNumber(value, label);
  if (n <= 0) {
    throw new Error(`${label} must be positive, got ${n}`);
  }
  return n;
}

function requireNonNegativeNumber(value: unknown, label: string): number {
  const n = requireNumber(value, label);
  if (n < 0) {
    throw new Error(`${label} must be non-negative, got ${n}`);
  }
  return n;
}
