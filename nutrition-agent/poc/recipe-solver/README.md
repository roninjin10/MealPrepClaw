# Recipe Solver POC

Proof-of-concept constraint solver that generates a valid weekly meal plan from a recipe graph.

## What it does

1. **Loads** a recipe graph (`seed-graph.json`) containing batch meals, reuse meals, and no-prep items.
2. **Solves** for a valid weekly plan: selects 2-3 batch dinners, fills remaining slots with reuse meals (that consume leftover components), and pads with no-prep breakfasts/snacks.
3. **Scores** the plan on calorie adherence, ingredient utilization, waste risk, prep burden, and estimated cost.
4. **Verifies** hard constraints: calorie targets within +/-10%, >= 2 batch dinners, >= 4 no-prep meals, valid leftover references, and budget compliance.

## Files

| File | Purpose |
|---|---|
| `solver.ts` | Constraint solver (`solve()`) and verifier (`verifyConstraints()`) |
| `scorer.ts` | Multi-dimensional plan scorer (`scorePlan()`) |
| `types.ts` | Shared TypeScript interfaces |
| `index.test.ts` | Test suite |

## Running

```bash
cd poc/recipe-solver
bun test
```

## Inputs

- Recipe graph from `data/recipe-templates/seed-graph.json`
- Per-person daily calorie targets (e.g. `{ p1: 2200, p2: 1800 }`)
- Weekly budget cap (dollars)
- Number of days

## Constraints enforced

- Calories per person within +/-10% of weekly target
- At least 2 batch dinners
- At least 4 no-prep meals
- Every reuse meal's required leftover components come from a selected batch meal
- Total estimated cost under budget cap
