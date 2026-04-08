# Ticket 03: Vision Server Completion

`Depends on:` none  
`External prerequisites:` Anthropic API key and USDA FoodData Central API key.

## Goal

Replace the current heuristic skeleton with a real vision + nutrition pipeline: Anthropic image analysis, USDA lookup, official-source restaurant nutrition where possible, confidence scoring, and clarification generation that the workflows can trust.

## Files to Create or Modify

- Modify `mcp/vision-server/index.ts`
- Create `mcp/vision-server/src/main.ts`
- Create `mcp/vision-server/src/mcp.ts`
- Create `mcp/vision-server/src/anthropic.ts`
- Create `mcp/vision-server/src/usda.ts`
- Create `mcp/vision-server/src/restaurant.ts`
- Create `mcp/vision-server/src/cache.ts`
- Create `mcp/vision-server/src/confidence.ts`
- Create `mcp/vision-server/src/image-store.ts`
- Create `mcp/vision-server/src/contracts.ts`
- Create `mcp/vision-server/src/anthropic.test.ts`
- Create `mcp/vision-server/src/confidence.test.ts`
- Modify `schemas/calorie-estimate.ts`
- Modify `.smithers/components/CalorieEstimator.tsx`
- Modify `.smithers/prompts/estimate-calories.mdx`
- Modify `.smithers/prompts/nutrition-lookup.mdx`
- Modify `.smithers/workflows/calorie-estimate.tsx`
- Modify `.smithers/workflows/weekly-cycle.tsx`
- Modify `README.md`

## API Contracts and Interfaces

- MCP transport:
  - `stdio` by default, optional Streamable HTTP for test/debug.
- MCP tools:
  - `vision.estimate_meal({ image_ref | file_id, person_id, context?, clarification_answer?, pantry_context? }) -> MealEstimate`
  - `vision.usda_search({ query, data_type?, page_size?, exact? })`
  - `vision.usda_food_details({ fdc_id })`
  - `vision.restaurant_nutrition({ restaurant_name, menu_item })`
- Schema alignment:
  - Use `schemas/calorie-estimate.ts` as the shared output.
  - Add explicit source attribution per item, `confidence_reasons`, and `pantry_deductions`.
- Restaurant nutrition:
  - Return `source_url` and `source_kind`.
  - Support only official restaurant pages/PDFs or curated chain adapters; do not rely on arbitrary search snippets for final numbers.

## Data Flow and State Management

- Load the image from file/URL, normalize it, and store or reuse an Anthropic `file_id` when the same image is used across clarification turns.
- Anthropic vision step extracts candidate foods, source classification, visible brands/restaurant hints, and portion estimates.
- USDA layer searches Foundation/Branded/FNDDS and scales nutrients to the chosen portion.
- Restaurant layer queries curated official sources for supported chains and caches normalized results in SQLite.
- Confidence layer combines image quality, item coverage, portion certainty, and data-source quality into a final score and a single targeted clarification question.
- Pantry deduction metadata is produced only when `source === "home_inventory"` and the estimate clears the confidence threshold.

## Integration Points

- `.smithers/components/CalorieEstimator.tsx` currently splits vision and nutrition into prompt-only tasks. Rework it so MCP tools provide the machine-checked data and prompts only handle clarifying dialog when needed.
- Ticket 07 consumes `pantry_deductions` and `deduct_from_pantry`.
- Ticket 08 uses source mix and confidence outcomes as learning signals.
- Ticket 04 needs fixture-driven image tests for low-confidence and clarification branches.

## Implementation Tasks

1. Split the server into transport, Anthropic client, USDA client, restaurant adapters, cache, and confidence modules.
2. Implement real Anthropic image calls using the current Messages API image format and optionally the Files API for repeated turns.
3. Normalize USDA data to shared nutrient fields and portion scaling helpers.
4. Build a curated chain-adapter registry for restaurant nutrition. Unsupported restaurants must return `not_found` instead of fabricated values.
5. Replace the current context-string food parsing fallback with explicit low-confidence behavior.
6. Rewire `CalorieEstimator` to use the new shared schema and tool outputs.

## Testing Strategy

- Unit test portion scaling, nutrient extraction, confidence scoring, and clarification selection.
- Integration test Anthropic/USDA clients with mocked HTTP responses and fixture images.
- Cache TTL tests for USDA and restaurant lookups.
- End-to-end calorie-estimate workflow tests for:
  - high-confidence home meal
  - restaurant meal with official nutrition source
  - low-confidence image that triggers exactly one clarification question

## Done When

- `vision.estimate_meal` returns real model-backed estimates with traceable nutrition sources.
- Unsupported restaurant lookups fail low-confidence instead of pretending certainty.
- `CalorieEstimator` consumes the shared calorie schema end-to-end.
