/**
 * Pantry Ledger — SQLite-backed pantry state management.
 *
 * Graduates poc/pantry-ledger/ into a proper library module that:
 *   - Uses types from schemas/pantry.ts
 *   - Tracks items, leftovers, and adjustments
 *   - Supports photo-based deductions from the vision server
 *   - Persists across weeks via SQLite
 */

import { Database } from "bun:sqlite";
import type { PantryItem, PantryState, LeftoverStatus as SchemaLeftoverStatus } from "../schemas/pantry";
import type { MealEstimate } from "../schemas/calorie-estimate";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface OrderItem {
  name: string;
  qty: number;
  unit: string;
  expiry: string; // ISO date string YYYY-MM-DD
  category: string;
}

export interface ConsumedItem {
  name: string;
  qty: number;
  unit: string;
  meal_label?: string;
}

export interface PantryRow {
  id: number;
  name: string;
  qty: number;
  unit: string;
  expiry: string;
  category: string;
  added_at: string;
}

export interface LeftoverRow {
  id: number;
  component: string;
  from_meal: string;
  servings: number;
  made_on: string;
  created_at: string;
}

export interface AdjustmentRow {
  id: number;
  item_name: string;
  delta: number;
  unit: string;
  reason: string;
  logged_at: string;
}

export interface LeftoverStatus extends LeftoverRow {
  days_since_made: number;
  days_until_unsafe: number;
  is_expired: boolean;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const DEFAULT_LEFTOVER_SHELF_DAYS = 4;

// ---------------------------------------------------------------------------
// PantryLedger
// ---------------------------------------------------------------------------

export class PantryLedger {
  private db: Database;

  constructor(dbPath: string = ":memory:") {
    this.db = new Database(dbPath);
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.init();
  }

  // -- Schema setup --------------------------------------------------------

  private init(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS items (
        id        INTEGER PRIMARY KEY AUTOINCREMENT,
        name      TEXT    NOT NULL,
        qty       REAL    NOT NULL,
        unit      TEXT    NOT NULL,
        expiry    TEXT    NOT NULL,
        category  TEXT    NOT NULL DEFAULT 'general',
        added_at  TEXT    NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS leftovers (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        component  TEXT NOT NULL,
        from_meal  TEXT NOT NULL,
        servings   REAL NOT NULL,
        made_on    TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS adjustments (
        id        INTEGER PRIMARY KEY AUTOINCREMENT,
        item_name TEXT NOT NULL,
        delta     REAL NOT NULL,
        unit      TEXT NOT NULL,
        reason    TEXT NOT NULL DEFAULT '',
        logged_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);
  }

  // -- Order ingestion -----------------------------------------------------

  addFromOrder(items: OrderItem[]): void {
    const insert = this.db.prepare(
      "INSERT INTO items (name, qty, unit, expiry, category) VALUES (?, ?, ?, ?, ?)",
    );
    const logAdj = this.db.prepare(
      "INSERT INTO adjustments (item_name, delta, unit, reason) VALUES (?, ?, ?, ?)",
    );

    const tx = this.db.transaction(() => {
      for (const item of items) {
        insert.run(item.name, item.qty, item.unit, item.expiry, item.category);
        logAdj.run(item.name, item.qty, item.unit, "order");
      }
    });
    tx();
  }

  // -- Meal deduction ------------------------------------------------------

  deductMeal(consumed: ConsumedItem[]): void {
    const findRows = this.db.prepare(
      "SELECT id, qty FROM items WHERE name = ? AND unit = ? ORDER BY expiry ASC",
    );
    const updateQty = this.db.prepare("UPDATE items SET qty = ? WHERE id = ?");
    const logAdj = this.db.prepare(
      "INSERT INTO adjustments (item_name, delta, unit, reason) VALUES (?, ?, ?, ?)",
    );

    const tx = this.db.transaction(() => {
      for (const c of consumed) {
        let remaining = c.qty;
        const rows = findRows.all(c.name, c.unit) as { id: number; qty: number }[];

        for (const row of rows) {
          if (remaining <= 0) break;
          const deduct = Math.min(row.qty, remaining);
          updateQty.run(row.qty - deduct, row.id);
          remaining -= deduct;
        }

        // If we still have remaining and no rows matched, insert a negative row
        if (remaining > 0 && rows.length === 0) {
          this.db
            .prepare(
              "INSERT INTO items (name, qty, unit, expiry, category) VALUES (?, ?, ?, '', 'unknown')",
            )
            .run(c.name, -remaining, c.unit);
        } else if (remaining > 0 && rows.length > 0) {
          // Last row already went to zero above; push it negative.
          const lastRow = rows[rows.length - 1];
          const currentQty = (
            this.db
              .prepare("SELECT qty FROM items WHERE id = ?")
              .get(lastRow.id) as { qty: number }
          ).qty;
          updateQty.run(currentQty - remaining, lastRow.id);
        }

        const reason = c.meal_label ? `meal:${c.meal_label}` : "meal";
        logAdj.run(c.name, -c.qty, c.unit, reason);
      }
    });
    tx();
  }

  // -- Leftovers -----------------------------------------------------------

  addLeftover(
    component: string,
    from_meal: string,
    servings: number,
    made_on: string,
  ): void {
    this.db
      .prepare(
        "INSERT INTO leftovers (component, from_meal, servings, made_on) VALUES (?, ?, ?, ?)",
      )
      .run(component, from_meal, servings, made_on);

    this.db
      .prepare(
        "INSERT INTO adjustments (item_name, delta, unit, reason) VALUES (?, ?, 'servings', ?)",
      )
      .run(component, servings, `leftover:added:${from_meal}`);
  }

  consumeLeftover(component: string, servings: number): void {
    const rows = this.db
      .prepare(
        "SELECT id, servings FROM leftovers WHERE component = ? AND servings > 0 ORDER BY made_on ASC",
      )
      .all(component) as { id: number; servings: number }[];

    let remaining = servings;
    const update = this.db.prepare(
      "UPDATE leftovers SET servings = ? WHERE id = ?",
    );

    for (const row of rows) {
      if (remaining <= 0) break;
      const deduct = Math.min(row.servings, remaining);
      update.run(row.servings - deduct, row.id);
      remaining -= deduct;
    }

    this.db
      .prepare(
        "INSERT INTO adjustments (item_name, delta, unit, reason) VALUES (?, ?, 'servings', ?)",
      )
      .run(component, -servings, "leftover:consumed");
  }

  getLeftoverStatus(
    asOfDate?: string,
    shelfDays: number = DEFAULT_LEFTOVER_SHELF_DAYS,
  ): LeftoverStatus[] {
    const refDate = asOfDate ?? new Date().toISOString().slice(0, 10);
    const rows = this.db
      .prepare("SELECT * FROM leftovers WHERE servings > 0")
      .all() as LeftoverRow[];

    return rows.map((row) => {
      const madeMs = new Date(row.made_on).getTime();
      const refMs = new Date(refDate).getTime();
      const daysSinceMade = Math.floor((refMs - madeMs) / 86_400_000);
      const daysUntilUnsafe = shelfDays - daysSinceMade;
      return {
        ...row,
        days_since_made: daysSinceMade,
        days_until_unsafe: daysUntilUnsafe,
        is_expired: daysUntilUnsafe < 0,
      };
    });
  }

  // -- Photo-based deduction -----------------------------------------------

  /**
   * Apply deductions from a vision-server calorie estimate.
   * Only processes estimates where source is "home_inventory".
   * Matches food item names against pantry items and deducts approximate quantities.
   */
  applyPhotoDeduction(estimate: MealEstimate): void {
    if (estimate.source !== "home_inventory" || !estimate.deduct_from_pantry) {
      return;
    }

    const consumed: ConsumedItem[] = [];

    for (const item of estimate.items) {
      // Find matching pantry items by name (case-insensitive fuzzy match)
      const rows = this.db
        .prepare(
          "SELECT id, name, qty, unit FROM items WHERE LOWER(name) LIKE ? AND qty > 0 ORDER BY expiry ASC",
        )
        .all(`%${item.name.toLowerCase()}%`) as { id: number; name: string; qty: number; unit: string }[];

      if (rows.length > 0) {
        // Use the first matching row's unit. Estimate qty from portion description.
        const matchRow = rows[0];
        // Heuristic: use 1 unit per food item as a rough deduction
        const estimatedQty = 1;
        consumed.push({
          name: matchRow.name,
          qty: estimatedQty,
          unit: matchRow.unit,
          meal_label: `photo:${estimate.image_ref}`,
        });
      }
    }

    if (consumed.length > 0) {
      this.deductMeal(consumed);
    }
  }

  // -- Queries -------------------------------------------------------------

  getExpired(asOfDate?: string): PantryRow[] {
    const ref = asOfDate ?? new Date().toISOString().slice(0, 10);
    return this.db
      .prepare(
        "SELECT * FROM items WHERE expiry != '' AND expiry < ? AND qty > 0",
      )
      .all(ref) as PantryRow[];
  }

  getState(): PantryRow[] {
    return this.db.prepare("SELECT * FROM items ORDER BY name, expiry").all() as PantryRow[];
  }

  getLowStock(threshold: number): PantryRow[] {
    return this.db
      .prepare("SELECT * FROM items WHERE qty <= ? AND qty > 0 ORDER BY qty ASC")
      .all(threshold) as PantryRow[];
  }

  getNegativeStock(): PantryRow[] {
    return this.db
      .prepare("SELECT * FROM items WHERE qty < 0")
      .all() as PantryRow[];
  }

  getAdjustments(): AdjustmentRow[] {
    return this.db
      .prepare("SELECT * FROM adjustments ORDER BY logged_at ASC")
      .all() as AdjustmentRow[];
  }

  // -- Cleanup -------------------------------------------------------------

  close(): void {
    this.db.close();
  }
}
