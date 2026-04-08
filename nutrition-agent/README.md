# nutrition-agent

A durable, autonomous grocery and meal planning system for a 2-person household. Built on [smithers](https://github.com/evmts/smithers) for crash-resilient workflow orchestration with three MCP sidecars for health data, grocery ordering, and food vision.

The agent runs a weekly loop: pull Apple Watch activity data for both people, photograph what you eat, and it handles the rest — plans batch meals that produce intentional leftovers, fills gaps with healthy no-prep foods, builds a grocery cart via Instacart, and generates a shoppable link for a predictable weekly delivery. Every ingredient ordered has a purpose. Nothing rots in the fridge.

## Architecture

```
                     ┌──────────────────────────────────┐
                     │        nutrition-agent            │
                     │     smithers (TSX workflows)      │
                     │     Durable execution on SQLite   │
                     │──────────────────────────────────│
                     │  .smithers/                       │
                     │    workflows/                     │
                     │      weekly-cycle.tsx             │
                     │      midweek-check.tsx            │
                     │      calorie-estimate.tsx         │
                     │    components/                    │
                     │      HealthCollection             │
                     │      PantryTracker                │
                     │      PlanGenerator                │
                     │      CartBuilder                  │
                     │      CalorieEstimator             │
                     │    agents.ts                      │
                     │    prompts/*.mdx                  │
                     └───────────────┬──────────────────┘
                                     │ MCP protocol
              ┌──────────────────────┼──────────────────────┐
              │                      │                      │
              ▼                      ▼                      ▼
   ┌──────────────────┐   ┌──────────────────┐   ┌──────────────────┐
   │   health-sync     │   │ instacart-bridge │   │ vision-nutrition  │
   │                   │   │                  │   │                   │
   │ Swift iOS/Watch   │   │ MCP server +     │   │ Claude Vision +   │
   │ companion app     │   │ Instacart IDP    │   │ USDA FoodData     │
   │ (1 install per    │   │ REST API         │   │ Central API       │
   │  person)          │   │                  │   │                   │
   └──────────────────┘   └──────────────────┘   └──────────────────┘
```

### Why this shape

**Smithers** is the entire runtime. Every step of the weekly cycle — planning, preference scoring, pantry accounting, constraint solving — runs as Claude-powered tasks inside smithers TSX workflows. Each task output is validated against its Zod schema and persisted to SQLite before the next step runs. If the process crashes after generating meal plans but before generating the cart link, it resumes exactly there — not from scratch. Approval gates let the agent pause and wait for human input (picking between plan options) without losing state.

Task execution is backed by smithers' Activity bridge, which provides deterministic idempotency keys for every task. If a task crashes mid-execution and is retried, the idempotency key (`[smithers-task-bridge]:[workflowName]:[runId]:[nodeId]:[iteration]`) can be forwarded to external APIs to prevent double-execution of side effects.

**MCP sidecars** keep integration concerns out of the core. Each one exposes a clean tool surface over the Model Context Protocol:

- **health-sync** — One Swift companion app per person. HealthKit is per-device permissioned with on-device encrypted storage; there is no way to read two people's data from one app instance. Each app exports daily summaries, not raw sensor data. The MCP server persists summaries in its own SQLite database with UPSERT semantics per `(person_id, date)`.
- **instacart-bridge** — Grocery ordering via the Instacart Developer Platform (IDP) REST API. Searches products across 85,000+ partner stores (Whole Foods, Costco, Safeway, etc.), creates shoppable recipe pages, and generates cart links. The user completes checkout (store selection, delivery window, payment) in the Instacart app. Product search results are cached in SQLite.
- **vision-nutrition** — Photo-based calorie estimation using Claude's vision capabilities cross-referenced against USDA FoodData Central (Foundation Foods, FNDDS, Branded Foods). Results are cached in SQLite (7-day TTL). Tracks whether food came from home inventory, restaurants, or takeout. Only deducts from the pantry ledger for home-sourced meals.

## Workflows

### weekly-cycle.tsx — Main weekly loop

A 10-step `<Sequence>` with two `<Approval>` gates:

| Step | Component | Agent | Output |
|------|-----------|-------|--------|
| 1. COLLECT | `HealthCollection` | planner | Health summaries for both people (parallel) |
| 2. REFRESH | `PantryTracker` | planner | Current pantry state, expired items, leftover status |
| 3. INGEST | inline | vision | Weekly calorie intake from food photos |
| 4. TARGET | `ComputeTargetsPrompt` | planner | Per-person daily calories + macro targets |
| 5. PLAN | `PlanGenerator` | planner | 3 candidate meal plans (low_effort / balanced / healthiest) |
| 6. NARROW | `<Approval>` | — | User selects a plan (workflow pauses) |
| 7. CART | `CartBuilder` | shopper | Grocery cart + shoppable Instacart link |
| 8. CHECKOUT | `<Approval>` | — | User confirms the link (workflow pauses) |
| 9. REMEMBER | `UpdateMemoryPrompt` | planner | Updated preferences and feedback |

### midweek-check.tsx — Conditional reorder

Assess pantry vs remaining planned meals. If status is `critical` (planned meal impossible, no substitution), trigger a supplemental `CartBuilder` reorder. Otherwise log on-track and exit. Uses `<Branch>` to conditionally execute.

### calorie-estimate.tsx — Photo pipeline

Standalone workflow for on-demand calorie estimation. Wraps the `CalorieEstimator` component which runs a 4-step sequence: vision analysis -> USDA nutrition lookup -> conditional clarification (if confidence < 0.7) -> final estimate with pantry deduction flag.

## Components

Reusable workflow building blocks in `.smithers/components/`:

| Component | Purpose | Internal structure |
|-----------|---------|-------------------|
| `HealthCollection` | Parallel health data fetch per person | `<Parallel>` with one Task per person_id |
| `PantryTracker` | Scan pantry, age leftovers, flag expiry | Single Task with photo deduction input |
| `PlanGenerator` | Generate 3 constrained meal plans | Single Task with recipe graph + targets |
| `CartBuilder` | Build cart + generate Instacart link | `<Sequence>` of build-cart -> generate-link |
| `CalorieEstimator` | Photo -> calorie pipeline | `<Sequence>` of vision -> lookup -> clarify -> estimate |

## Agents

Four agent roles defined in `.smithers/agents.ts`, using Anthropic models with model fallback arrays:

| Role | Models | Temperature | Used for |
|------|--------|-------------|----------|
| `planner` | opus -> sonnet | 0.3 | Meal planning, targets, pantry, memory |
| `vision` | sonnet | 0.3 | Photo analysis, USDA lookup |
| `dialog` | sonnet | 0.6 | User-facing questions, narrowing |
| `shopper` | sonnet | 0.3 | Cart building, product search, link generation |
| `fast` | haiku | 0.1 | Classification, simple transforms |

## Prompts

MDX templates in `.smithers/prompts/` provide structured instructions for each workflow step:

`collect-health.mdx` . `refresh-pantry.mdx` . `compute-targets.mdx` . `generate-plans.mdx` . `narrow-plans.mdx` . `build-cart.mdx` . `reserve-window.mdx` . `update-memory.mdx` . `estimate-calories.mdx` . `nutrition-lookup.mdx` . `assess-shortage.mdx`

## Recipe graph

Meals are not planned in isolation. The planner operates on a **recipe graph** where batch meals produce named leftover components that flow into reuse meals:

```
Batch: Roast Chicken + Potatoes + Broccoli  (8 servings, 90 min)
  |-> Reuse: Chicken Grain Bowls             (15 min)
  |-> Reuse: Chicken Tacos                   (10 min)

Batch: Turkey Chili                          (10 servings, 60 min)
  |-> Reuse: Chili Over Rice                 (10 min)
  |-> Reuse: Chili Baked Potatoes            (10 min)

Batch: Sheet-Pan Salmon + Sweet Potato       (6 servings, 45 min)
  |-> Reuse: Salmon Salad                    (10 min)
  |-> Reuse: Salmon Rice Bowl               (15 min)

No-prep buffer (always ordered):
  Greek yogurt, berries, hummus, baby carrots, salad kits,
  rotisserie chicken, deli proteins, prepared soups, nuts, fruit
```

Seed data lives in `data/recipe-templates/seed-graph.json`. The planner optimizes across a multi-objective function (calorie adherence, leftover coverage, ingredient utilization, preference score) subject to hard constraints (budget cap, zero allergens, minimum batch cooks, perishables consumed before expiry).

## Preference memory

Three confidence tiers determine how much autonomy the agent takes:

| Tier | Source | Example | Affects auto-checkout? |
|------|--------|---------|----------------------|
| **explicit** | User stated directly | "I'm allergic to shellfish" | Yes |
| **inferred** | Learned from accept/reject patterns | Rejects mushrooms 92% of the time | Yes (if confidence > 0.8) |
| **tentative** | Single observation from one photo or one week | Ate sushi once | No |

The `autonomy_mode` field in household preferences controls behavior: `suggest` -> `approve_checkout` (default) -> `autopilot`. In autopilot, any guardrail violation forces a fallback to `approve_checkout` for that cycle.

## Food photo pipeline

The `CalorieEstimator` component runs a 4-step sequence:

1. **Vision analysis** — Detect food items, estimate portions, classify source (home_inventory / restaurant / takeout / event)
2. **Nutrition lookup** — Cross-reference against USDA FoodData Central (Foundation -> Branded -> restaurant published data -> vision estimate fallback). Cached in SQLite with 7-day TTL.
3. **Clarification** — If overall confidence < 0.7, ask ONE specific question ("Half or whole container?" / "Was butter added?")
4. **Final estimate** — Aggregate nutrition data, determine pantry deduction eligibility based on source

## MCP tool surface

### healthkit-server
```
health.receive_daily(summary)          # Upsert daily health summary from companion app
health.get_daily(person_id, date)      # Fetch single day
health.get_weekly_summary(person_id, start, end)  # Aggregate weekly averages + weight trend
health.list_persons()                  # List all persons with date ranges
```

### instacart-bridge
```
instacart.search_products(query, store_name?, location?)  # Search products across 85,000+ stores
instacart.create_recipe_page(title, items[], instructions?)  # Create shoppable recipe page
instacart.build_cart_link(items[], store_preference?, zip_code)  # Generate shoppable cart link
instacart.get_nearby_retailers(zip_code)  # Find available stores near a location
```

### vision-server
```
vision.estimate_meal(image_ref, context?)  # Photo -> nutrition estimate
vision.usda_search(query, data_type?)      # Search USDA FoodData Central
vision.usda_food_details(fdc_id)           # Get detailed nutrition for a food
vision.restaurant_nutrition(restaurant, item)  # Lookup restaurant menu item
```

## Project structure

```
nutrition-agent/
├── .smithers/
│   ├── workflows/
│   │   ├── weekly-cycle.tsx          # Main 10-step weekly loop
│   │   ├── midweek-check.tsx         # Conditional reorder on shortage
│   │   └── calorie-estimate.tsx      # Standalone photo -> calorie pipeline
│   ├── components/
│   │   ├── HealthCollection.tsx      # Parallel health data collection
│   │   ├── PantryTracker.tsx         # Pantry state management
│   │   ├── PlanGenerator.tsx         # 3-option meal plan generation
│   │   ├── CartBuilder.tsx           # Cart building + Instacart link generation
│   │   └── CalorieEstimator.tsx      # Vision -> USDA -> clarify -> estimate
│   ├── prompts/
│   │   ├── compute-targets.mdx       # Calorie/macro target derivation
│   │   ├── generate-plans.mdx        # Meal plan generation constraints
│   │   ├── estimate-calories.mdx     # Photo analysis instructions
│   │   ├── build-cart.mdx            # Cart assembly from plan via Instacart
│   │   ├── reserve-window.mdx        # Retailer selection + link generation
│   │   ├── refresh-pantry.mdx        # Pantry scan/update
│   │   ├── collect-health.mdx        # Health data collection
│   │   ├── narrow-plans.mdx          # Plan narrowing questions
│   │   ├── update-memory.mdx         # Preference learning
│   │   ├── assess-shortage.mdx       # Midweek shortage assessment
│   │   └── nutrition-lookup.mdx      # USDA cross-reference
│   ├── agents.ts                     # Agent role definitions
│   ├── smithers.config.ts            # Repo commands
│   ├── preload.ts                    # Runtime preload
│   ├── package.json                  # Dependencies
│   └── tsconfig.json                 # JSX config for smithers
├── mcp/
│   ├── healthkit-server/index.ts     # SQLite-backed health data store + HTTP API
│   ├── instacart-bridge/index.ts     # Instacart IDP REST API client
│   └── vision-server/index.ts       # Claude Vision + USDA FoodData Central cache
├── schemas/
│   ├── health-summary.ts            # Apple Watch daily/weekly summaries
│   ├── preferences.ts               # 3-tier household preference model + autonomy mode
│   ├── pantry.ts                     # Pantry items, adjustments, expiry, leftover status
│   ├── recipe-graph.ts              # Batch meals, reuse meals, no-prep buffer, perishability
│   ├── meal-plan.ts                  # Weekly plans + comparison output
│   ├── grocery-order.ts             # Cart items, Instacart link, retailer, order state
│   ├── calorie-estimate.ts          # Vision estimates, source tracking, USDA refs
│   └── index.ts                      # Re-exports
├── data/
│   └── recipe-templates/
│       └── seed-graph.json           # Initial recipe graph (3 batch + 6 reuse + no-prep)
├── SKILL.md                          # Agent behavior spec + autonomy rules
└── README.md
```

## Durable execution

Every task output is validated against its Zod schema and persisted to SQLite before the next step runs. If the process crashes at any point — after generating plans, after building the cart, during link generation — it resumes from the last completed step.

Smithers' Activity bridge provides deterministic idempotency keys per task execution. The key format `[smithers-task-bridge]:[namespace]:[workflow]:[runId]:[nodeId]:[iteration]` is stable across retries, so external APIs that accept idempotency keys get automatic deduplication on crash recovery. Inflight and completed execution maps prevent concurrent re-execution of the same task.

Approval gates persist to the database. The user can approve via the companion app hours later and the workflow resumes exactly where it paused.

```tsx
<Workflow name="weekly-cycle">
  <Sequence>
    <Task id="collect" ...>
      <HealthCollection person_ids={["person-1", "person-2"]} />
    </Task>
    <Task id="refresh-pantry" ...>
      <PantryTracker />
    </Task>
    <Task id="ingest-photos" ... />
    <Task id="compute-targets" ... />
    <Task id="generate-plans" ...>
      <PlanGenerator targets={...} pantry={...} />
    </Task>
    <Approval id="plan-selection" request={{ title: "Pick a plan" }} />
    <Task id="build-cart" ...>
      <CartBuilder selected_plan={...} />
    </Task>
    <Approval id="checkout" request={{ title: "Confirm grocery link" }} />
    <Task id="remember" ... />
  </Sequence>
</Workflow>
```

## What this is not

- **Not a recipe app.** It solves a constraint optimization problem: hit calorie targets, use all ingredients, minimize waste, respect preferences, stay under budget.
- **Not a calorie counter.** Photo logging feeds the planner. The goal is better grocery orders next week, not guilt about this week.
- **Not a chatbot.** It asks at most 3 targeted questions per week to disambiguate between good options. It does not ask what you want for dinner.

## Explicitly avoided in MVP

- Exact calorie claims from a single image without confidence scoring
- Raw HealthKit data mirroring to any server
- Inventing recipes from scratch without inventory accounting
- Autonomous allergen substitutions without explicit user consent
- Ordering outside budget/dietary guardrails in autopilot mode

## Tech stack

| Component | Technology |
|-----------|------------|
| Workflow orchestration | [smithers](https://github.com/evmts/smithers) (TSX + SQLite + Effect) |
| AI models | Claude Opus 4.6, Sonnet 4.6, Haiku 4.5 (Anthropic) |
| Vision | Claude Vision + USDA FoodData Central |
| Health data | HealthKit via Swift companion app |
| Grocery ordering | Instacart Developer Platform (IDP) REST API |
| Sidecar protocol | MCP (Model Context Protocol) |
| Schemas | Zod |
| Runtime | Bun |

## Development

```bash
# Install dependencies
bun install

# Run the weekly cycle
bun run weekly

# Run a midweek shortage check
bun run midweek

# Estimate calories from a photo
bun run estimate -- --input '{"image_ref": "./photos/lunch.jpg", "person_id": "person-1"}'
```

## License

MIT
