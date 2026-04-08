# Ticket 08: Preference Learning Loop

`Depends on:` `02-instacart-bridge-completion.md`, `03-vision-server-completion.md`, `06-recipe-graph-engine.md`, `07-pantry-state-management.md`  
`External prerequisites:` none

## Goal

Make the `remember` step real: store raw evidence, update learned preferences deterministically, promote tentative signals to inferred only when supported, and compute autonomy readiness from behavior instead of prompt prose.

## Files to Create or Modify

- Modify `schemas/preferences.ts`
- Modify `.smithers/prompts/update-memory.mdx`
- Modify `.smithers/prompts/narrow-plans.mdx`
- Modify `.smithers/workflows/weekly-cycle.tsx`
- Modify `.smithers/components/PlanGenerator.tsx`
- Create `.smithers/state/preferences.ts`
- Create `.smithers/lib/preferences/signals.ts`
- Create `.smithers/lib/preferences/reducer.ts`
- Create `.smithers/lib/preferences/confidence.ts`
- Create `.smithers/lib/preferences/autonomy-mode.ts`
- Create `.smithers/lib/preferences/reducer.test.ts`
- Create `.smithers/lib/preferences/autonomy-mode.test.ts`

## API Contracts and Interfaces

- Split preference state into:
  - `preference_signals`
  - `learned_preferences`
  - `cycle_outcomes`
  - `autonomy_transitions`
- Prompt output contract:
  - `update-memory.mdx` emits normalized signal records only.
  - Reducer code owns confidence math and promotions.
- Reducer interface:
  - `applyPreferenceSignals({ cycleId, signals, priorState, cycleOutcome }) -> updatedState`

## Data Flow and State Management

- Raw signals arrive from:
  - selected plan strategy
  - plan modifications or rejections
  - checkout substitutions
  - budget proximity
  - delivery window acceptance/rejection
  - pantry waste and leftover usage
  - restaurant frequency and photo-estimate source mix
  - midweek shortages
- Signals are stored immutably.
- Reducer updates derived preference entries with:
  - recency decay
  - corroboration count
  - contradiction penalties
  - explicit/inferred/tentative source tier
- Autonomy readiness is computed from consecutive clean cycles, signal stability, and guardrail history.

## Integration Points

- Ticket 06 consumes preference weights when scoring plan candidates.
- Ticket 10 consumes autonomy readiness and guardrail history to configure `autoApprove`.
- Ticket 09 exposes preference-derived autonomy status to the mobile client if needed.
- Ticket 04 needs deterministic reducers for repeatable integration tests.

## Implementation Tasks

1. Redesign `schemas/preferences.ts` so learned data is typed by dimension, not `z.unknown()`.
2. Rewrite `update-memory.mdx` to emit raw evidence rather than final preference state.
3. Build reducer logic for promotion and demotion:
   - tentative -> inferred only after repeated corroboration across cycles
   - explicit only from direct user statements or explicit approval metadata
4. Compute autonomy progression:
   - default remains `approve_checkout`
   - `autopilot_candidate` or readiness score is derived in code
   - promotion requires consecutive clean cycles and no recent guardrail reversions
5. Feed stable preference summaries back into `PlanGenerator`.

## Testing Strategy

- Reducer tests for corroboration, contradiction, and recency decay.
- Promotion tests proving single observations stay tentative.
- Autonomy readiness tests across successful and failed cycles.
- Regression tests for edge cases like contradictory cuisine signals or repeated substitution overrides.

## Done When

- Preference memory is evidence-backed and deterministic.
- Learned preferences promote gradually instead of instantly.
- Autonomy progression is measurable and auditable in code.
