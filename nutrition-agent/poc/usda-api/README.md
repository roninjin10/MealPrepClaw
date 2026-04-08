# USDA FoodData Central API — Proof of Concept

Demonstrates searching, retrieving nutrition details, and caching results from the USDA FoodData Central API using Bun and TypeScript.

## Features

- **Search** — Query FoodData Central across Foundation, Branded, and FNDDS datasets.
- **Get food detail** — Fetch full nutrient profile by FDC ID.
- **Macro extraction** — Pull calories, protein, carbs, and fat from a food detail response.
- **Food matching** — Given a free-text description (e.g. "rotisserie chicken"), return the best USDA match with macros.
- **SQLite cache with TTL** — All API responses can be cached in an in-memory or on-disk SQLite database with configurable time-to-live.

## Usage

```bash
# Set your USDA API key (or omit to use DEMO_KEY)
export USDA_API_KEY="your-key-here"

# Run tests
bun test
```

## API key

Request a free key at https://fdc.nal.usda.gov/api-key-signup. The code falls back to `DEMO_KEY` which works but is rate-limited.
