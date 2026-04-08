# Preference Engine PoC

Proof-of-concept for a 3-tier preference memory system for the nutrition agent.

## Tiers

| Tier       | Source                        | Confidence | Behavior                          |
|------------|-------------------------------|------------|-----------------------------------|
| Explicit   | User stated directly          | 1.0        | Never demoted by observations     |
| Inferred   | Promoted from tentative       | Agreement% | Requires >=3 obs, >=80% agreement |
| Tentative  | Single behavioral observation | 0.3        | Awaiting confirmation             |

## Key concepts

- **Observations**: Every behavioral signal (plan selection, photo log, approval) is recorded as a row in the `observations` table.
- **Promotion**: `promotePreferences()` scans tentative preferences and upgrades them to inferred when the observation history shows consistent agreement.
- **Scoring**: `scoreAgainst(plan)` checks a meal plan against all preferences. Hard constraints (allergies, forbidden foods) make the score 0. Soft preferences contribute proportionally to their confidence.

## Usage

```ts
import { PreferenceEngine } from "./engine";

const engine = new PreferenceEngine(); // in-memory SQLite

engine.recordExplicit("allergy:peanuts", "peanuts");
engine.recordObservation("prefers:protein_source", "chicken");
engine.recordObservation("prefers:protein_source", "chicken");
engine.recordObservation("prefers:protein_source", "chicken");
engine.promotePreferences();

const score = engine.scoreAgainst({
  meals: [{ name: "Chicken Salad", ingredients: ["chicken", "lettuce"] }],
});
// score = 1.0
```

## Run tests

```bash
bun test
```
