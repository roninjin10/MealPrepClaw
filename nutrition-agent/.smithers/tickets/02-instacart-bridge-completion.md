# Ticket 02: Instacart Bridge Completion

`Depends on:` none
`External prerequisites:` Instacart Developer Platform (IDP) API key. Smithers task idempotency key support is already available.

## Goal

Finish the Instacart IDP sidecar so it can search products across stores, build shoppable cart links, find nearby retailers, create recipe pages, and return auditable artifacts to the workflow layer. The user completes checkout in the Instacart app.

## Files to Create or Modify

- Modify `mcp/instacart-bridge/index.ts`
- Create `mcp/instacart-bridge/src/main.ts`
- Create `mcp/instacart-bridge/src/mcp.ts`
- Create `mcp/instacart-bridge/src/db.ts`
- Create `mcp/instacart-bridge/src/api-client.ts`
- Create `mcp/instacart-bridge/src/search.ts`
- Create `mcp/instacart-bridge/src/cart.ts`
- Create `mcp/instacart-bridge/src/retailers.ts`
- Create `mcp/instacart-bridge/src/recipes.ts`
- Create `mcp/instacart-bridge/src/search.test.ts`
- Create `mcp/instacart-bridge/src/cart.test.ts`
- Modify `schemas/grocery-order.ts`
- Modify `.smithers/components/CartBuilder.tsx`
- Modify `.smithers/prompts/build-cart.mdx`
- Modify `.smithers/prompts/reserve-window.mdx`
- Modify `.smithers/workflows/weekly-cycle.tsx`
- Modify `.smithers/workflows/midweek-check.tsx`
- Modify `README.md`

## API Contracts and Interfaces

- MCP transport:
  - Support `stdio` by default.
  - Optional Streamable HTTP for local debugging and fixture-based contract tests.
- MCP tools:
  - `instacart.search_products({ query, store_name?, location? })`
  - `instacart.create_recipe_page({ title, items[], instructions? })`
  - `instacart.build_cart_link({ items[], store_preference?, zip_code })`
  - `instacart.get_nearby_retailers({ zip_code })`
- Auth:
  - `INSTACART_API_KEY` environment variable used as Bearer token.
  - Base URL: `https://connect.instacart.com/idp/v1/`
- Shared order schema changes:
  - Add `instacart_link`, `retailer_name`, `retailer_id`, `instacart_product_id`, `matched_confidence`, and richer `status` values (`draft`, `link_generated`, `user_checkout_started`, `placed`, `delivered`).
- Durable storage:
  - SQLite tables for `product_search_cache`, `retailer_cache`, `cart_links`.

## Data Flow and State Management

- `PlanGenerator` produces machine-checked ingredient demand.
- `CartBuilder` aggregates deficits and calls `instacart.search_products` / `instacart.build_cart_link`.
- The bridge persists cart links and search cache in SQLite.
- `instacart.build_cart_link` generates a shoppable URL; the user completes store selection, delivery window, and payment in the Instacart app.
- `instacart.get_nearby_retailers` returns available stores for the user's ZIP code so the workflow can suggest a preferred retailer.
- Product search results are cached with configurable TTL to avoid repeated API calls.

## Integration Points

- `.smithers/components/CartBuilder.tsx` uses `schemas/grocery-order.ts` for output types.
- `.smithers/workflows/weekly-cycle.tsx` generates a shoppable link after checkout approval and shares it with the user.
- Ticket 07 consumes successful orders to add pantry inventory.
- Ticket 10 uses `estimated_total` and substitutions as autonomy guardrail inputs.
- Ticket 04 needs fixture-backed bridge behavior for integration testing.

## Implementation Tasks

1. Implement the IDP API client with Bearer token auth and error handling.
2. Build SQLite cache layer for product search results and retailer lookups.
3. Implement cart link persistence so generated links survive process restarts.
4. Add retry logic for transient API failures with exponential backoff.
5. Parse product details from IDP search results and return them for matching.
6. Rewire `CartBuilder` and workflow outputs to the shared order schema.
7. Add MCP tool for recipe page creation to support shoppable recipe links.

## Testing Strategy

- Unit test API client against stored JSON fixtures (mock IDP responses).
- Cache hit/miss tests for product search and retailer lookups.
- Cart link generation test with multiple items and store preferences.
- Integration test with mocked IDP responses and full tool invocation.
- TTL expiration test for cached results.

## Done When

- The bridge can search products, find retailers, and generate shoppable cart links via the Instacart IDP API.
- Cart links and search results are persisted in SQLite and survive process restarts.
- Workflow outputs include stable cart link URLs and retailer identifiers.
- Weekly-cycle generates a shoppable link that the user can open in the Instacart app.
