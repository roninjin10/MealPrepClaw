# Vision Calorie Estimation PoC

Proof-of-concept that sends a food image to Claude's vision API and returns a structured calorie and macronutrient estimate.

## What it does

1. Accepts a food image (local file path or URL)
2. Sends it to Claude with a structured prompt requesting per-item nutrition breakdown
3. Parses the JSON response into a typed `CalorieEstimate` object
4. Assigns a confidence score (0-1) based on how clearly the food can be identified
5. When confidence is below 0.7, includes a clarification question to improve accuracy

## Usage

```ts
import { estimateCalories } from "./index";

const result = await estimateCalories("https://example.com/food.jpg");
console.log(result.totalCalories);   // e.g. 650
console.log(result.confidence);       // e.g. 0.85
console.log(result.foodItems);        // [{ name: "grilled chicken", ... }, ...]
```

## Running tests

```bash
export ANTHROPIC_API_KEY=sk-...
cd poc/vision-calorie
bun install
bun test
```

If `ANTHROPIC_API_KEY` is not set, the integration test is skipped with a message.

## Types

- `FoodItem` — individual food: name, portion, calories, protein/carbs/fat
- `CalorieEstimate` — full result: food items, totals, confidence, optional clarification question
