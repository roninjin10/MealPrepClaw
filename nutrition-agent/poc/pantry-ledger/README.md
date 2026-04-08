# Pantry Ledger PoC

SQLite-backed pantry inventory tracker for the nutrition agent. Tracks grocery items, quantities, expiry dates, leftovers, and meal consumption with a full audit log.

## Key capabilities

- **Order ingestion** -- bulk-insert items from a grocery order with qty, unit, expiry, and category
- **Meal deduction** -- subtract estimated quantities (from photo-based calorie estimates) using FIFO by expiry date
- **Leftover tracking** -- track batch-cooked components with a 4-day default shelf life and automatic expiry detection
- **Expiry detection** -- query for items past their sell-by date
- **Low stock alerts** -- find items below a given threshold
- **Audit trail** -- every add/deduct is logged in an adjustments table
- **Cross-week persistence** -- file-backed SQLite database persists across sessions

## Run tests

```bash
cd poc/pantry-ledger
bun test
```
