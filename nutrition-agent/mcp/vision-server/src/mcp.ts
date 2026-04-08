import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { MealEstimate, FoodItemEstimate } from "../../../schemas/calorie-estimate";
import { Cache } from "./cache";
import { searchFoods, getFoodDetails, extractMacros, matchFood } from "./usda-client";
import { analyzeImage } from "./claude-vision";
import { computeConfidence } from "./confidence";
import type { SourceClassification } from "./claude-vision";

// ── Configuration ─────────────────────────────────────────────────────────

const CACHE_DB_PATH = process.env.VISION_CACHE_DB_PATH ?? ":memory:";
const CACHE_TTL_MS = Number(process.env.USDA_CACHE_TTL_HOURS ?? 168) * 60 * 60 * 1000;

// ── Factory ───────────────────────────────────────────────────────────────

export function createServer(): { server: McpServer; cache: Cache } {
  const cache = new Cache(CACHE_DB_PATH, CACHE_TTL_MS);

  const server = new McpServer({
    name: "vision-nutrition",
    version: "0.2.0",
  });

  // ── Tool: vision.estimate_meal ──────────────────────────────────────

  server.registerTool(
    "vision.estimate_meal",
    {
      description:
        "Analyze a food photo and estimate calories/macros. Uses Claude Vision for food detection " +
        "and portion estimation, then cross-references with USDA FoodData Central for verified " +
        "nutrition data. Returns per-item and total estimates with confidence scores.",
      inputSchema: {
        image_ref: z.string().describe("URL, file path, or base64-encoded image data"),
        person_id: z.string().describe("Person this meal belongs to"),
        context: z
          .string()
          .optional()
          .describe(
            "Additional context: 'at restaurant X', 'dinner at home', 'leftover pasta', etc.",
          ),
      },
    },
    async ({ image_ref, person_id, context }) => {
      const items: FoodItemEstimate[] = [];
      const nutritionSources: MealEstimate["nutrition_sources"] = [];
      let source: MealEstimate["source"] = "home_inventory";
      let restaurantName: string | undefined;
      let menuItem: string | undefined;
      let brandedProductName: string | undefined;
      let visionConfidence = 0;
      let hasVisionResult = false;
      let visionClarification: string | undefined;

      // Step 1: Try Claude Vision analysis
      try {
        const visionResult = await analyzeImage(image_ref, context);
        hasVisionResult = true;
        visionConfidence = visionResult.raw_confidence;
        source = visionResult.source;
        restaurantName = visionResult.restaurant_name;
        menuItem = visionResult.menu_item;
        brandedProductName = visionResult.branded_product_name;
        visionClarification = visionResult.clarification_question;

        if (!visionResult.is_food) {
          const estimate: MealEstimate = {
            image_ref,
            person_id,
            timestamp: new Date().toISOString(),
            is_food: false,
            source: "other",
            deduct_from_pantry: false,
            items: [],
            total_calories: 0,
            total_protein_g: 0,
            total_carbs_g: 0,
            total_fat_g: 0,
            overall_confidence: 1.0,
            nutrition_sources: ["vision_estimate"],
            clarification_needed: false,
          };
          return {
            content: [{ type: "text", text: JSON.stringify(estimate) }],
          };
        }

        // Step 2: Cross-reference each vision item with USDA data
        for (const visionItem of visionResult.items) {
          try {
            const match = await matchFood(visionItem.name, cache);
            if (match && match.macros.calories > 0) {
              items.push({
                name: visionItem.name,
                portion_description: visionItem.portion_description,
                calories: Math.round(match.macros.calories),
                protein_g: Math.round(match.macros.protein_g * 10) / 10,
                carbs_g: Math.round(match.macros.carbs_g * 10) / 10,
                fat_g: Math.round(match.macros.fat_g * 10) / 10,
                confidence: visionItem.confidence,
                usda_match: String(match.food.fdcId),
              });
              nutritionSources.push(
                match.food.dataType === "Branded" ? "usda_branded" : "usda_foundation",
              );
              continue;
            }
          } catch {
            // USDA match failed — use vision estimate
          }

          // Fall back to vision-only estimate
          items.push(visionItem);
          nutritionSources.push("vision_estimate");
        }
      } catch (visionErr) {
        // Vision failed — fall back to context-based lookup
        console.error(`[vision-server] Vision analysis failed: ${visionErr}`);

        // Infer source from context
        const contextLower = (context ?? "").toLowerCase();
        if (/restaurant|dining out|dine out/i.test(contextLower)) source = "restaurant";
        else if (/takeout|take-out|delivery|doordash|ubereats|grubhub/i.test(contextLower))
          source = "takeout";
        else if (/event|party|potluck|catering/i.test(contextLower)) source = "event";
        else if (/gift|sample|free/i.test(contextLower)) source = "other";

        // Try USDA lookups from context if available
        if (context) {
          const foodMentions = context
            .replace(/at |from |with |for |dinner|lunch|breakfast|snack/gi, "")
            .split(/[,;&]/)
            .map((s) => s.trim())
            .filter((s) => s.length > 2 && s.length < 60);

          for (const mention of foodMentions.slice(0, 5)) {
            try {
              const match = await matchFood(mention, cache);
              if (match && match.macros.calories > 0) {
                items.push({
                  name: match.food.description,
                  portion_description: "1 serving (100g reference)",
                  calories: Math.round(match.macros.calories),
                  protein_g: Math.round(match.macros.protein_g * 10) / 10,
                  carbs_g: Math.round(match.macros.carbs_g * 10) / 10,
                  fat_g: Math.round(match.macros.fat_g * 10) / 10,
                  confidence: 0.3,
                  usda_match: String(match.food.fdcId),
                });
                nutritionSources.push(
                  match.food.dataType === "Branded" ? "usda_branded" : "usda_foundation",
                );
              }
            } catch {
              // Skip failed lookups
            }
          }
        }
      }

      // Step 3: Compute confidence
      const usdaMatchCount = items.filter((i) => i.usda_match).length;
      const sourceClarity: "clear" | "inferred" | "unknown" =
        restaurantName || source === "home_inventory" ? "clear" :
        source !== "other" ? "inferred" : "unknown";

      const confidence = computeConfidence({
        items,
        hasVisionResult,
        usdaMatchCount,
        sourceClarity,
        visionConfidence,
      });

      // Deduplicate nutrition sources
      const uniqueSources = [...new Set(nutritionSources)];
      if (uniqueSources.length === 0) uniqueSources.push("vision_estimate");

      // Compute totals
      const totalCalories = items.reduce((s, i) => s + i.calories, 0);
      const totalProtein = items.reduce((s, i) => s + i.protein_g, 0);
      const totalCarbs = items.reduce((s, i) => s + i.carbs_g, 0);
      const totalFat = items.reduce((s, i) => s + i.fat_g, 0);

      const estimate: MealEstimate = {
        image_ref,
        person_id,
        timestamp: new Date().toISOString(),
        is_food: items.length > 0,
        source,
        deduct_from_pantry: source === "home_inventory",
        restaurant_name: restaurantName,
        menu_item: menuItem,
        branded_product_name: brandedProductName,
        items,
        total_calories: totalCalories,
        total_protein_g: Math.round(totalProtein * 10) / 10,
        total_carbs_g: Math.round(totalCarbs * 10) / 10,
        total_fat_g: Math.round(totalFat * 10) / 10,
        overall_confidence: confidence.score,
        nutrition_sources: uniqueSources,
        clarification_needed: confidence.needsClarification,
        clarification_question: confidence.clarificationQuestion ?? visionClarification,
      };

      return {
        content: [{ type: "text", text: JSON.stringify(estimate) }],
      };
    },
  );

  // ── Tool: vision.usda_search ────────────────────────────────────────

  server.registerTool(
    "vision.usda_search",
    {
      description:
        "Search the USDA FoodData Central database for nutrition data. Results include FDC IDs, " +
        "food descriptions, and key nutrients (calories, protein, carbs, fat). " +
        "Results are cached in SQLite to avoid repeated API calls.",
      inputSchema: {
        query: z.string().describe("Food name to search, e.g. 'chicken breast raw'"),
        data_type: z
          .enum(["Foundation", "Branded", "Survey"])
          .optional()
          .describe(
            "Foundation = whole/unprocessed foods, Branded = packaged products with labels, " +
            "Survey = typical consumption data (FNDDS)",
          ),
        page_size: z
          .number()
          .min(1)
          .max(50)
          .default(5)
          .describe("Number of results to return (1-50)"),
      },
    },
    async ({ query, data_type, page_size }) => {
      // Map "Survey" to USDA's actual dataType name
      const mappedDataType = data_type === "Survey" ? "Survey (FNDDS)" : data_type;

      try {
        const data = await searchFoods(query, mappedDataType, page_size, cache);

        const formattedFoods = data.foods.map((food) => {
          const macros = extractMacros(food.foodNutrients);
          return {
            fdc_id: food.fdcId,
            description: food.description,
            data_type: food.dataType,
            brand_name: food.brandName ?? null,
            brand_owner: food.brandOwner ?? null,
            per_100g: {
              calories: Math.round(macros.calories),
              protein_g: Math.round(macros.protein_g * 10) / 10,
              carbs_g: Math.round(macros.carbs_g * 10) / 10,
              fat_g: Math.round(macros.fat_g * 10) / 10,
            },
            relevance_score: food.score ?? null,
          };
        });

        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                query,
                data_type: data_type ?? "all",
                total_hits: data.totalHits,
                returned: formattedFoods.length,
                foods: formattedFoods,
              }),
            },
          ],
        };
      } catch (err) {
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                error: err instanceof Error ? err.message : String(err),
                query,
              }),
            },
          ],
          isError: true,
        };
      }
    },
  );

  // ── Tool: vision.usda_food_details ──────────────────────────────────

  server.registerTool(
    "vision.usda_food_details",
    {
      description:
        "Get full nutrition details for a specific USDA FoodData Central food ID. " +
        "Returns complete nutrient breakdown, serving sizes, and food portions. " +
        "Results are cached in SQLite.",
      inputSchema: {
        fdc_id: z.string().describe("USDA FoodData Central food ID (numeric string)"),
      },
    },
    async ({ fdc_id }) => {
      try {
        const data = await getFoodDetails(fdc_id, cache);
        const macros = extractMacros(data.foodNutrients);

        const allNutrients: Record<string, { amount: number; unit: string }> = {};
        for (const n of data.foodNutrients) {
          if (n.nutrient && n.amount != null) {
            allNutrients[n.nutrient.name] = {
              amount: n.amount,
              unit: n.nutrient.unitName,
            };
          }
        }

        const portions = (data.foodPortions ?? []).map((p) => ({
          description: p.portionDescription || p.modifier,
          gram_weight: p.gramWeight,
          amount: p.amount,
          unit: p.measureUnit?.name,
        }));

        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                fdc_id: data.fdcId,
                description: data.description,
                data_type: data.dataType,
                serving_size: data.servingSize
                  ? `${data.servingSize}${data.servingSizeUnit ?? "g"}`
                  : null,
                macros_per_100g: {
                  calories: Math.round(macros.calories),
                  protein_g: Math.round(macros.protein_g * 10) / 10,
                  carbs_g: Math.round(macros.carbs_g * 10) / 10,
                  fat_g: Math.round(macros.fat_g * 10) / 10,
                },
                portions,
                full_nutrients: allNutrients,
                label_nutrients: data.labelNutrients ?? null,
              }),
            },
          ],
        };
      } catch (err) {
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                error: err instanceof Error ? err.message : String(err),
                fdc_id,
              }),
            },
          ],
          isError: true,
        };
      }
    },
  );

  // ── Tool: vision.restaurant_nutrition ───────────────────────────────

  server.registerTool(
    "vision.restaurant_nutrition",
    {
      description:
        "Look up published nutrition information for a restaurant chain menu item. " +
        "Uses Claude to find and extract nutrition data from official restaurant sources. " +
        "Returns found nutrition data or indicates if none was found.",
      inputSchema: {
        restaurant_name: z.string().describe("Restaurant name, e.g. 'Chipotle'"),
        menu_item: z.string().describe("Menu item name, e.g. 'chicken burrito bowl'"),
      },
    },
    async ({ restaurant_name, menu_item }) => {
      const cacheKey = Cache.restaurantKey(restaurant_name, menu_item);

      // Check cache
      const cached = cache.getRestaurant<any>(cacheKey);
      if (cached) {
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({ ...cached, cached: true }),
            },
          ],
        };
      }

      try {
        // Use Claude to look up published restaurant nutrition
        const { default: Anthropic } = await import("@anthropic-ai/sdk");
        const client = new Anthropic();

        const response = await client.messages.create({
          model: "claude-sonnet-4-20250514",
          max_tokens: 1024,
          system:
            "You are a nutrition data lookup assistant. When asked about a restaurant menu item, " +
            "provide the published nutrition information if you know it from official restaurant " +
            "nutrition guides. Respond with ONLY a JSON object (no markdown, no code fences).\n\n" +
            "Schema:\n" +
            "{\n" +
            '  "found": true/false,\n' +
            '  "calories": number or null,\n' +
            '  "protein_g": number or null,\n' +
            '  "carbs_g": number or null,\n' +
            '  "fat_g": number or null,\n' +
            '  "serving_size": "string or null",\n' +
            '  "source_url": "string — URL of official nutrition page, or null",\n' +
            '  "source_kind": "official_pdf | official_web | third_party | not_found",\n' +
            '  "notes": "string or null — any caveats"\n' +
            "}\n\n" +
            "Only return found=true if you are confident the data comes from the chain's official " +
            "published nutrition information. Do NOT fabricate numbers.",
          messages: [
            {
              role: "user",
              content: `What is the published nutrition information for "${menu_item}" at ${restaurant_name}?`,
            },
          ],
        });

        const textBlock = response.content.find((b) => b.type === "text");
        if (!textBlock || textBlock.type !== "text") {
          throw new Error("No text response from Claude");
        }

        const raw = textBlock.text.trim();
        const jsonStr = raw.replace(/^```(?:json)?\s*/, "").replace(/\s*```$/, "");
        const parsed = JSON.parse(jsonStr);

        const result = {
          restaurant_name,
          menu_item,
          found: parsed.found === true,
          nutrition: parsed.found
            ? {
                calories: parsed.calories,
                protein_g: parsed.protein_g,
                carbs_g: parsed.carbs_g,
                fat_g: parsed.fat_g,
                serving_size: parsed.serving_size,
              }
            : null,
          source_url: parsed.source_url || null,
          source_kind: parsed.source_kind || "not_found",
          notes: parsed.notes || null,
          confidence: parsed.found ? 0.7 : 0.0,
        };

        // Cache the result
        cache.setRestaurant(cacheKey, result);

        return {
          content: [{ type: "text", text: JSON.stringify(result) }],
        };
      } catch (err) {
        // If Claude isn't available, return a not_found result
        const result = {
          restaurant_name,
          menu_item,
          found: false,
          nutrition: null,
          source_url: null,
          source_kind: "not_found",
          notes: err instanceof Error ? err.message : String(err),
          confidence: 0.0,
        };

        return {
          content: [{ type: "text", text: JSON.stringify(result) }],
          isError: true,
        };
      }
    },
  );

  return { server, cache };
}
