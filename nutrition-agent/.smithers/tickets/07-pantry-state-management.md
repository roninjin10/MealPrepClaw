# Ticket 07: Pantry State Management

`Depends on:` `02-instacart-bridge-completion.md`, `03-vision-server-completion.md`  
`External prerequisites:` none

## Goal

Create a durable pantry ledger that persists across weeks, tracks leftovers and age, applies photo-based deductions, reserves inventory against active plans, and provides deterministic pantry state to planning and reorder workflows.

## Files to Create or Modify

- Modify `schemas/pantry.ts`
- Modify `.smithers/components/PantryTracker.tsx`
- Modify `.smithers/prompts/refresh-pantry.mdx`
- Modify `.smithers/workflows/weekly-cycle.tsx`
- Modify `.smithers/workflows/midweek-check.tsx`
- Modify `.smithers/workflows/calorie-estimate.tsx`
- Modify `.smithers/components/CalorieEstimator.tsx`
- Create `.smithers/state/pantry.ts`
- Create `.smithers/lib/pantry/ledger.ts`
- Create `.smithers/lib/pantry/matching.ts`
- Create `.smithers/lib/pantry/leftovers.ts`
- Create `.smithers/lib/pantry/reconcile.ts`
- Create `.smithers/lib/pantry/reservations.ts`
- Create `.smithers/lib/pantry/ledger.test.ts`
- Create `.smithers/lib/pantry/leftovers.test.ts`

## API Contracts and Interfaces

- Shared pantry schema additions:
  - lot-level inventory IDs
  - source (`ordered`, `manual`, `leftover`)
  - status (`available`, `reserved`, `expiring_soon`, `expired`, `discarded`)
  - `prepared_date`, `use_by`, `recipe_component_id`
  - event history references
- Pantry service interfaces:
  - `loadPantryState(householdId, asOf)`
  - `applyDeductionEvents(events[])`
  - `recordOrderReceipt(order)`
  - `createLeftoverLots(planExecution)`
  - `reserveInventoryForPlan(planId)`
  - `releaseReservations(planId)`

## Data Flow and State Management

- Orders from Ticket 02 create pantry-add events once the order is considered received.
- Vision estimates from Ticket 03 create deduction candidates when the meal source is `home_inventory`.
- Pantry ledger applies deductions against lots using name normalization and unit conversion.
- Batch meals create leftover lots keyed to recipe graph component IDs.
- Weekly refresh becomes a deterministic reconciliation step over the ledger, not a freeform LLM inventory rewrite.
- Midweek-check compares remaining plan demand to unexpired, unreserved inventory.

## Integration Points

- Ticket 06 recipe planning needs accurate leftovers and available stock.
- Ticket 08 preference learning uses waste, expiration, and repeated shortages as signals.
- The current weekly workflow may keep `refresh-pantry` before `ingest-photos` only if calorie-estimate writes deductions immediately when photos are logged. If not, reorder those steps.

## Implementation Tasks

1. Introduce SQLite-backed pantry state under `.smithers/state/pantry.ts`.
2. Convert `PantryTracker` into a thin component over deterministic pantry services.
3. Add unit conversion and fuzzy item matching for photo deductions.
4. Add leftover aging rules and safety windows.
5. Reserve inventory against the active weekly plan so midweek reorder logic uses true remaining stock.
6. Emit machine-readable pantry summaries for planning and shortage assessment.

## Testing Strategy

- Ledger tests for add/consume/waste/expire/reserve flows.
- Leftover tests for age-out, freeze, and reuse compatibility.
- Integration tests from calorie-estimate outputs into pantry deductions.
- Cross-week carryover test proving pantry state survives into the next planning cycle.

## Done When

- Pantry state is durable and explainable across weeks.
- Leftovers are first-class inventory, not prompt text.
- Midweek reorder logic sees the same pantry truth as the weekly planner.
