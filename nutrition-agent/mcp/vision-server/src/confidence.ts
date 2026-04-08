import type { FoodItemEstimate } from "../../../schemas/calorie-estimate";

// ── Types ─────────────────────────────────────────────────────────────────

export interface ConfidenceInput {
  /** Items identified from vision analysis */
  items: FoodItemEstimate[];
  /** Was the image successfully analyzed by vision? */
  hasVisionResult: boolean;
  /** How many items were matched to USDA data? */
  usdaMatchCount: number;
  /** Was the source clearly identified? (restaurant name, home context, etc.) */
  sourceClarity: "clear" | "inferred" | "unknown";
  /** Raw confidence from vision model */
  visionConfidence: number;
}

export interface ConfidenceResult {
  /** Final confidence score between 0 and 1 */
  score: number;
  /** Whether clarification is needed (score < 0.7) */
  needsClarification: boolean;
  /** Specific clarification question if needed */
  clarificationQuestion?: string;
  /** Breakdown of individual scoring factors */
  factors: {
    itemCount: number;
    portionSpecificity: number;
    usdaMatchQuality: number;
    sourceClarity: number;
    visionConfidence: number;
  };
}

// ── Scoring Functions ─────────────────────────────────────────────────────

/**
 * Score based on number of items identified.
 * More items = lower confidence per item (harder to estimate all accurately).
 * 1-3 items is ideal.
 */
function scoreItemCount(count: number): number {
  if (count === 0) return 0;
  if (count <= 3) return 1.0;
  if (count <= 6) return 0.8;
  if (count <= 10) return 0.6;
  return 0.4;
}

/**
 * Score based on how specific the portion descriptions are.
 * Looks for numeric quantities, units, and standard measures.
 */
function scorePortionSpecificity(items: FoodItemEstimate[]): number {
  if (items.length === 0) return 0;

  let totalScore = 0;

  for (const item of items) {
    const desc = item.portion_description.toLowerCase();
    let itemScore = 0.3; // Base score for having any description

    // Has a numeric quantity
    if (/\d/.test(desc)) itemScore += 0.2;

    // Has a unit of measure (g, oz, cup, tbsp, etc.)
    if (/\b(g|oz|cup|tbsp|tsp|ml|liter|piece|slice|serving)\b/i.test(desc)) {
      itemScore += 0.2;
    }

    // Has gram weight (most precise)
    if (/\d+\s*g\b/.test(desc)) itemScore += 0.2;

    // Has a reference size (small/medium/large)
    if (/\b(small|medium|large|regular)\b/i.test(desc)) itemScore += 0.1;

    totalScore += Math.min(1, itemScore);
  }

  return totalScore / items.length;
}

/**
 * Score based on how many items have USDA matches.
 * USDA-verified data is more trustworthy than vision-only estimates.
 */
function scoreUsdaMatchQuality(matchCount: number, totalItems: number): number {
  if (totalItems === 0) return 0;
  return matchCount / totalItems;
}

/**
 * Score based on how clearly the food source was identified.
 */
function scoreSourceClarity(clarity: "clear" | "inferred" | "unknown"): number {
  switch (clarity) {
    case "clear":
      return 1.0;
    case "inferred":
      return 0.6;
    case "unknown":
      return 0.3;
  }
}

// ── Clarification Questions ───────────────────────────────────────────────

/**
 * Generate a specific, actionable clarification question based on what's
 * uncertain in the estimate.
 */
function generateClarificationQuestion(
  input: ConfidenceInput,
  factors: ConfidenceResult["factors"],
): string {
  // No items identified at all
  if (input.items.length === 0) {
    return "Could you describe what foods are in this meal and approximate portion sizes (e.g., '1 cup of rice, 4oz grilled chicken')?";
  }

  // Source is unclear
  if (factors.sourceClarity < 0.5) {
    return "Is this a home-cooked meal, restaurant food, or takeout/delivery?";
  }

  // Poor portion specificity
  if (factors.portionSpecificity < 0.5) {
    const vaguePortion = input.items.find((i) => !/\d/.test(i.portion_description));
    if (vaguePortion) {
      return `How much ${vaguePortion.name} is in this portion? (e.g., half a plate, one cup, 6 ounces)`;
    }
    return "Could you estimate the portion sizes? For example, was the serving half a cup or a full cup?";
  }

  // Low USDA match rate
  if (factors.usdaMatchQuality < 0.5 && input.items.length > 0) {
    const unmatchedItem = input.items.find((i) => !i.usda_match);
    if (unmatchedItem) {
      return `Could you confirm what "${unmatchedItem.name}" is? Was it prepared with added oil or butter?`;
    }
  }

  // Many items (complex meal)
  if (input.items.length > 5) {
    return "This looks like a complex meal. Are there any items I might have missed or misidentified?";
  }

  // Low vision confidence
  if (factors.visionConfidence < 0.5) {
    return "The image is a bit unclear. Could you describe the main items and whether they were fried, baked, or grilled?";
  }

  // Generic fallback — still specific
  return "Was butter, oil, or sauce added to any of these items? That can significantly affect the calorie count.";
}

// ── Main Scoring Pipeline ─────────────────────────────────────────────────

/**
 * Compute an overall confidence score from multiple factors, and generate
 * a targeted clarification question if confidence is below threshold.
 *
 * Weights:
 *   - Vision confidence: 30%
 *   - Item count: 15%
 *   - Portion specificity: 25%
 *   - USDA match quality: 20%
 *   - Source clarity: 10%
 */
export function computeConfidence(input: ConfidenceInput): ConfidenceResult {
  const factors = {
    itemCount: scoreItemCount(input.items.length),
    portionSpecificity: scorePortionSpecificity(input.items),
    usdaMatchQuality: scoreUsdaMatchQuality(input.usdaMatchCount, input.items.length),
    sourceClarity: scoreSourceClarity(input.sourceClarity),
    visionConfidence: input.hasVisionResult ? input.visionConfidence : 0,
  };

  const score = Math.max(0, Math.min(1,
    factors.visionConfidence * 0.30 +
    factors.itemCount * 0.15 +
    factors.portionSpecificity * 0.25 +
    factors.usdaMatchQuality * 0.20 +
    factors.sourceClarity * 0.10
  ));

  // Round to 2 decimal places
  const roundedScore = Math.round(score * 100) / 100;

  const needsClarification = roundedScore < 0.7;

  return {
    score: roundedScore,
    needsClarification,
    clarificationQuestion: needsClarification
      ? generateClarificationQuestion(input, factors)
      : undefined,
    factors,
  };
}
