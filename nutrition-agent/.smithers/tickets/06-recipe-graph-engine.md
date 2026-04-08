# Ticket 06: Recipe Graph Engine

`Depends on:` `07-pantry-state-management.md`  
`External prerequisites:` none

## Goal

Replace prompt-only meal planning with a deterministic recipe-graph solver that produces three feasible candidate plans and uses Claude only for ranking, explanation, and targeted tradeoff framing.

## Files to Create or Modify

- Modify `data/recipe-templates/seed-graph.json`
- Modify `schemas/recipe-graph.ts`
- Modify `schemas/meal-plan.ts`
- Modify `.smithers/components/PlanGenerator.tsx`
- Modify `.smithers/prompts/generate-plans.mdx`
- Modify `.smithers/workflows/weekly-cycle.tsx`
- Modify `README.md`
- Create `.smithers/lib/recipe-graph/load.ts`
- Create `.smithers/lib/recipe-graph/feasibility.ts`
- Create `.smithers/lib/recipe-graph/solver.ts`
- Create `.smithers/lib/recipe-graph/scoring.ts`
- Create `.smithers/lib/recipe-graph/render-plan-input.ts`
- Create `.smithers/lib/recipe-graph/solver.test.ts`
- Create `.smithers/lib/recipe-graph/scoring.test.ts`

## API Contracts and Interfaces

- Shared recipe graph schema additions:
  - leftover component yield map
  - allergen tags
  - estimated ingredient cost bands
  - perishability/shelf-life metadata
  - strategy tags (`low_effort`, `balanced`, `healthiest`)
- Shared meal plan schema additions:
  - machine-verifiable `constraint_check`
  - batch/reuse dependency edges
  - grocery demand summary
  - plan score breakdown
- Solver interface:
  - `solveWeeklyPlans({ targets, pantry, preferences, recipeGraph }) -> CandidatePlan[]`
  - Returns only feasible plans.

## Data Flow and State Management

- Pantry state and learned preferences are loaded before planning.
- Deterministic solver enumerates batch meals, downstream reuse meals, and no-prep buffers.
- Hard constraints are filtered in code:
  - allergies/forbidden foods
  - budget cap
  - calorie bands
  - minimum batch dinners
  - minimum no-prep coverage
  - ingredient utilization / waste prevention
- Claude receives only the feasible candidate set, never an unconstrained blank slate.
- `PlanGenerator` returns exactly three plans mapped to the requested strategies.

## Integration Points

- Ticket 07 supplies the pantry and leftover inputs the solver needs.
- Ticket 08 supplies learned preference weights and autonomy signals.
- Ticket 02 consumes grocery demand summaries when building the cart.
- Ticket 04 depends on deterministic solver outputs for stable weekly-cycle tests.

## Implementation Tasks

1. Expand the seed graph so it matches README intent and supports real leftover accounting.
2. Implement a deterministic feasibility pass and plan enumerator.
3. Score feasible candidates on cost, effort, nutrition, leftover coverage, and pantry utilization.
4. Update `PlanGenerator` so the prompt stage is a constrained formatter/ranker, not the primary solver.
5. Replace the current `targets` prop mismatch in `PlanGenerator` with the actual per-person target structure used by the workflow.

## Prompt Engineering Strategy

- Claude should never be asked to invent plans from raw constraints.
- Feed Claude:
  - the three solver-generated candidates
  - explicit score breakdowns
  - a strict instruction that it may re-label, summarize, and compare, but not add meals outside the candidate payload
- Require the returned `constraint_check` to echo the machine-evaluated booleans so drift is visible in logs and tests.

## Testing Strategy

- Unit tests for feasibility filtering and leftover dependency resolution.
- Golden tests for stable plan generation from the seed graph.
- Edge-case tests for allergy exclusion, low budget, and insufficient pantry stock.
- Regression test that every ordered ingredient appears in at least one meal usage path.

## Done When

- Meal plans come from a deterministic solver, not prompt luck.
- `PlanGenerator` consumes real pantry/preferences/recipe-graph inputs instead of `null`.
- Every returned plan is machine-feasible before Claude ever sees it.
