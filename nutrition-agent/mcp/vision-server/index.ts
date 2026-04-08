/**
 * Vision Nutrition MCP Server
 *
 * Combines Claude Vision for food photo analysis with USDA FoodData Central
 * for verified nutrition data.
 *
 * Pipeline:
 * 1. Claude Vision: detect food, segment items, estimate portions
 * 2. USDA FoodData Central API: look up verified calories/macros
 * 3. Restaurant menu lookup: search for published nutrition info
 * 4. Confidence scoring + clarification question generation
 *
 * Key behavior:
 * - Prefers verified nutrition data over vision estimates
 * - Distinguishes home-cooked vs restaurant/event food (only home deducts from pantry)
 * - Generates specific clarifying questions when confidence is low
 * - Caches USDA results in SQLite to avoid repeated API calls
 *
 * Entry point: src/main.ts
 * Run: bun run src/main.ts
 */

export { createServer } from "./src/mcp";
export { Cache } from "./src/cache";
export { searchFoods, getFoodDetails, extractMacros, matchFood } from "./src/usda-client";
export { analyzeImage } from "./src/claude-vision";
export { computeConfidence } from "./src/confidence";
