import { describe, test, expect } from "bun:test";
import { estimateCalories, type CalorieEstimate } from "./index";

// Public domain food image: a plate of spaghetti from Wikimedia Commons
const SAMPLE_FOOD_IMAGE_URL =
  "https://upload.wikimedia.org/wikipedia/commons/thumb/6/6d/Good_Food_Display_-_NCI_Visuals_Online.jpg/800px-Good_Food_Display_-_NCI_Visuals_Online.jpg";

const hasApiKey = !!process.env.ANTHROPIC_API_KEY;

describe("estimateCalories", () => {
  (hasApiKey ? test : test.skip)(
    "returns a valid CalorieEstimate for a food image URL",
    async () => {
      const result: CalorieEstimate =
        await estimateCalories(SAMPLE_FOOD_IMAGE_URL);

      // foodItems array is non-empty
      expect(result.foodItems).toBeInstanceOf(Array);
      expect(result.foodItems.length).toBeGreaterThan(0);

      // Each food item has the expected fields
      for (const item of result.foodItems) {
        expect(typeof item.name).toBe("string");
        expect(item.name.length).toBeGreaterThan(0);
        expect(typeof item.estimatedPortion).toBe("string");
        expect(item.calories).toBeGreaterThan(0);
        expect(item.protein_g).toBeGreaterThanOrEqual(0);
        expect(item.carbs_g).toBeGreaterThanOrEqual(0);
        expect(item.fat_g).toBeGreaterThanOrEqual(0);
      }

      // Total calories is positive
      expect(result.totalCalories).toBeGreaterThan(0);

      // Confidence is between 0 and 1
      expect(result.confidence).toBeGreaterThanOrEqual(0);
      expect(result.confidence).toBeLessThanOrEqual(1);

      // Macros are non-negative
      expect(result.totalProtein_g).toBeGreaterThanOrEqual(0);
      expect(result.totalCarbs_g).toBeGreaterThanOrEqual(0);
      expect(result.totalFat_g).toBeGreaterThanOrEqual(0);
    },
    { timeout: 30_000 },
  );

  test("rejects unsupported image types before trying to read the file", async () => {
    await expect(
      estimateCalories("photo.bmp", { apiKey: "offline" }),
    ).rejects.toThrow("Unsupported image format: .bmp");
  });

  test("recognizes uppercase image extensions and reports a missing file", async () => {
    const path = import.meta.path + ".PNG";
    await expect(
      estimateCalories(path, { apiKey: "offline" }),
    ).rejects.toMatchObject({ code: "ENOENT", path });
  });
});
