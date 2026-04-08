/**
 * Mock implementations of vision.* MCP tools.
 * Covers Claude Vision meal estimation, USDA search, and USDA food details.
 */

export interface VisionMealEstimate {
  items: Array<{
    name: string;
    estimated_quantity: string;
    confidence: number;
  }>;
  source: "home_inventory" | "restaurant" | "event" | "takeout";
  overall_confidence: number;
  clarifying_question?: string;
}

export interface USDASearchResult {
  fdc_id: number;
  description: string;
  data_type: string;
  brand_owner?: string;
  score: number;
}

export interface USDAFoodDetails {
  fdc_id: number;
  description: string;
  serving_size: number;
  serving_size_unit: string;
  nutrients: Array<{
    nutrient_name: string;
    value: number;
    unit: string;
  }>;
}

// ---------------------------------------------------------------------------
// Deterministic vision estimates keyed by image_ref
// ---------------------------------------------------------------------------
const mealEstimates: Record<string, VisionMealEstimate> = {
  "photo-lunch-salad": {
    items: [
      { name: "Grilled chicken breast", estimated_quantity: "6 oz", confidence: 0.92 },
      { name: "Mixed greens", estimated_quantity: "2 cups", confidence: 0.88 },
      { name: "Cherry tomatoes", estimated_quantity: "0.5 cup", confidence: 0.85 },
      { name: "Olive oil dressing", estimated_quantity: "2 tbsp", confidence: 0.75 },
    ],
    source: "home_inventory",
    overall_confidence: 0.85,
  },
  "photo-dinner-pasta": {
    items: [
      { name: "Spaghetti", estimated_quantity: "8 oz dry", confidence: 0.82 },
      { name: "Marinara sauce", estimated_quantity: "1 cup", confidence: 0.78 },
      { name: "Ground beef", estimated_quantity: "4 oz", confidence: 0.70 },
      { name: "Parmesan cheese", estimated_quantity: "2 tbsp", confidence: 0.65 },
    ],
    source: "home_inventory",
    overall_confidence: 0.74,
  },
  "photo-blurry-meal": {
    items: [
      { name: "Unknown grain", estimated_quantity: "1 cup", confidence: 0.40 },
      { name: "Possible protein", estimated_quantity: "4 oz", confidence: 0.35 },
      { name: "Vegetable side", estimated_quantity: "0.5 cup", confidence: 0.45 },
    ],
    source: "restaurant",
    overall_confidence: 0.40,
    clarifying_question: "The image is blurry. Can you describe what you ate? It looks like it might be a rice bowl with some protein and vegetables.",
  },
  "photo-takeout-sushi": {
    items: [
      { name: "Salmon nigiri", estimated_quantity: "4 pieces", confidence: 0.90 },
      { name: "California roll", estimated_quantity: "6 pieces", confidence: 0.88 },
      { name: "Edamame", estimated_quantity: "1 cup", confidence: 0.82 },
      { name: "Miso soup", estimated_quantity: "1 bowl", confidence: 0.78 },
    ],
    source: "takeout",
    overall_confidence: 0.85,
  },
};

// ---------------------------------------------------------------------------
// USDA search results keyed by query
// ---------------------------------------------------------------------------
const usdaSearchResults: Record<string, USDASearchResult[]> = {
  "grilled chicken breast": [
    { fdc_id: 171077, description: "Chicken, broilers or fryers, breast, meat only, cooked, grilled", data_type: "SR Legacy", score: 0.95 },
    { fdc_id: 174608, description: "Chicken breast, rotisserie, skin not eaten", data_type: "Survey (FNDDS)", score: 0.82 },
  ],
  "mixed greens": [
    { fdc_id: 169247, description: "Salad greens, mixed", data_type: "SR Legacy", score: 0.91 },
  ],
  "cherry tomatoes": [
    { fdc_id: 170457, description: "Tomatoes, grape, raw", data_type: "SR Legacy", score: 0.93 },
  ],
  "olive oil": [
    { fdc_id: 171413, description: "Oil, olive, salad or cooking", data_type: "SR Legacy", score: 0.97 },
  ],
  "spaghetti": [
    { fdc_id: 168878, description: "Spaghetti, cooked, enriched, without added salt", data_type: "SR Legacy", score: 0.94 },
  ],
  "marinara sauce": [
    { fdc_id: 170907, description: "Sauce, pasta, spaghetti/marinara, ready-to-serve", data_type: "SR Legacy", score: 0.96 },
  ],
  "ground beef": [
    { fdc_id: 174032, description: "Beef, ground, 85% lean meat / 15% fat, pan-browned", data_type: "SR Legacy", score: 0.93 },
  ],
  "salmon nigiri": [
    { fdc_id: 175167, description: "Fish, salmon, Atlantic, farmed, cooked, dry heat", data_type: "SR Legacy", score: 0.88 },
  ],
};

// ---------------------------------------------------------------------------
// USDA food details keyed by fdc_id
// ---------------------------------------------------------------------------
const usdaFoodDetails: Record<number, USDAFoodDetails> = {
  171077: {
    fdc_id: 171077,
    description: "Chicken, broilers or fryers, breast, meat only, cooked, grilled",
    serving_size: 100,
    serving_size_unit: "g",
    nutrients: [
      { nutrient_name: "Energy", value: 165, unit: "kcal" },
      { nutrient_name: "Protein", value: 31.0, unit: "g" },
      { nutrient_name: "Total lipid (fat)", value: 3.6, unit: "g" },
      { nutrient_name: "Carbohydrate, by difference", value: 0, unit: "g" },
      { nutrient_name: "Fiber, total dietary", value: 0, unit: "g" },
    ],
  },
  169247: {
    fdc_id: 169247,
    description: "Salad greens, mixed",
    serving_size: 100,
    serving_size_unit: "g",
    nutrients: [
      { nutrient_name: "Energy", value: 17, unit: "kcal" },
      { nutrient_name: "Protein", value: 1.5, unit: "g" },
      { nutrient_name: "Total lipid (fat)", value: 0.2, unit: "g" },
      { nutrient_name: "Carbohydrate, by difference", value: 2.9, unit: "g" },
      { nutrient_name: "Fiber, total dietary", value: 1.5, unit: "g" },
    ],
  },
  170457: {
    fdc_id: 170457,
    description: "Tomatoes, grape, raw",
    serving_size: 100,
    serving_size_unit: "g",
    nutrients: [
      { nutrient_name: "Energy", value: 18, unit: "kcal" },
      { nutrient_name: "Protein", value: 0.9, unit: "g" },
      { nutrient_name: "Total lipid (fat)", value: 0.2, unit: "g" },
      { nutrient_name: "Carbohydrate, by difference", value: 3.9, unit: "g" },
      { nutrient_name: "Fiber, total dietary", value: 1.2, unit: "g" },
    ],
  },
  171413: {
    fdc_id: 171413,
    description: "Oil, olive, salad or cooking",
    serving_size: 100,
    serving_size_unit: "g",
    nutrients: [
      { nutrient_name: "Energy", value: 884, unit: "kcal" },
      { nutrient_name: "Protein", value: 0, unit: "g" },
      { nutrient_name: "Total lipid (fat)", value: 100, unit: "g" },
      { nutrient_name: "Carbohydrate, by difference", value: 0, unit: "g" },
      { nutrient_name: "Fiber, total dietary", value: 0, unit: "g" },
    ],
  },
  168878: {
    fdc_id: 168878,
    description: "Spaghetti, cooked, enriched, without added salt",
    serving_size: 100,
    serving_size_unit: "g",
    nutrients: [
      { nutrient_name: "Energy", value: 158, unit: "kcal" },
      { nutrient_name: "Protein", value: 5.8, unit: "g" },
      { nutrient_name: "Total lipid (fat)", value: 0.9, unit: "g" },
      { nutrient_name: "Carbohydrate, by difference", value: 30.9, unit: "g" },
      { nutrient_name: "Fiber, total dietary", value: 1.8, unit: "g" },
    ],
  },
  170907: {
    fdc_id: 170907,
    description: "Sauce, pasta, spaghetti/marinara, ready-to-serve",
    serving_size: 100,
    serving_size_unit: "g",
    nutrients: [
      { nutrient_name: "Energy", value: 51, unit: "kcal" },
      { nutrient_name: "Protein", value: 1.3, unit: "g" },
      { nutrient_name: "Total lipid (fat)", value: 1.5, unit: "g" },
      { nutrient_name: "Carbohydrate, by difference", value: 8.7, unit: "g" },
      { nutrient_name: "Fiber, total dietary", value: 1.5, unit: "g" },
    ],
  },
  174032: {
    fdc_id: 174032,
    description: "Beef, ground, 85% lean meat / 15% fat, pan-browned",
    serving_size: 100,
    serving_size_unit: "g",
    nutrients: [
      { nutrient_name: "Energy", value: 250, unit: "kcal" },
      { nutrient_name: "Protein", value: 25.6, unit: "g" },
      { nutrient_name: "Total lipid (fat)", value: 15.4, unit: "g" },
      { nutrient_name: "Carbohydrate, by difference", value: 0, unit: "g" },
      { nutrient_name: "Fiber, total dietary", value: 0, unit: "g" },
    ],
  },
  175167: {
    fdc_id: 175167,
    description: "Fish, salmon, Atlantic, farmed, cooked, dry heat",
    serving_size: 100,
    serving_size_unit: "g",
    nutrients: [
      { nutrient_name: "Energy", value: 206, unit: "kcal" },
      { nutrient_name: "Protein", value: 20.4, unit: "g" },
      { nutrient_name: "Total lipid (fat)", value: 13.4, unit: "g" },
      { nutrient_name: "Carbohydrate, by difference", value: 0, unit: "g" },
      { nutrient_name: "Fiber, total dietary", value: 0, unit: "g" },
    ],
  },
};

export interface VisionToolRegistry {
  "vision.estimate_meal": (params: { image_ref: string; context?: string }) => VisionMealEstimate;
  "vision.usda_search": (params: { query: string; limit?: number }) => USDASearchResult[];
  "vision.usda_food_details": (params: { fdc_id: number }) => USDAFoodDetails;
}

export const mockVisionTools: VisionToolRegistry = {
  "vision.estimate_meal": ({ image_ref, context: _context }: { image_ref: string; context?: string }): VisionMealEstimate => {
    const estimate = mealEstimates[image_ref];
    if (!estimate) {
      // Return a low-confidence default for unknown images
      return {
        items: [
          { name: "Unknown food item", estimated_quantity: "1 serving", confidence: 0.30 },
        ],
        source: "restaurant",
        overall_confidence: 0.30,
        clarifying_question: `Could not identify the meal in image "${image_ref}". Can you describe what this is?`,
      };
    }
    return { ...estimate, items: estimate.items.map((i) => ({ ...i })) };
  },

  "vision.usda_search": ({ query, limit = 5 }: { query: string; limit?: number }): USDASearchResult[] => {
    const normalizedQuery = query.toLowerCase().trim();
    let results = usdaSearchResults[normalizedQuery];
    if (!results) {
      const partialKey = Object.keys(usdaSearchResults).find(
        (key) => normalizedQuery.includes(key) || key.includes(normalizedQuery),
      );
      results = partialKey ? usdaSearchResults[partialKey] : [];
    }
    if (results.length === 0) {
      results = [
        {
          fdc_id: 999999,
          description: `Generic: ${query}`,
          data_type: "SR Legacy",
          score: 0.50,
        },
      ];
    }
    return results.slice(0, limit);
  },

  "vision.usda_food_details": ({ fdc_id }: { fdc_id: number }): USDAFoodDetails => {
    const details = usdaFoodDetails[fdc_id];
    if (!details) {
      return {
        fdc_id,
        description: `Unknown food (fdc_id: ${fdc_id})`,
        serving_size: 100,
        serving_size_unit: "g",
        nutrients: [
          { nutrient_name: "Energy", value: 200, unit: "kcal" },
          { nutrient_name: "Protein", value: 10, unit: "g" },
          { nutrient_name: "Total lipid (fat)", value: 8, unit: "g" },
          { nutrient_name: "Carbohydrate, by difference", value: 20, unit: "g" },
          { nutrient_name: "Fiber, total dietary", value: 2, unit: "g" },
        ],
      };
    }
    return { ...details, nutrients: details.nutrients.map((n) => ({ ...n })) };
  },
};

/**
 * Direct access to fixture data for assertions.
 */
export { mealEstimates, usdaSearchResults, usdaFoodDetails };
