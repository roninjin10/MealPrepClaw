/**
 * SQLite database setup for the nutrition-agent server.
 *
 * Three logical databases, all stored under DATA_DIR:
 *   - app.db    — users, households, tokens, profiles, pantry, orders, meal plans, photo logs
 *   - health.db — daily health summaries (from companion app)
 *   - cache.db  — USDA / Instacart caches (vision + instacart bridge)
 */

import { Database } from "bun:sqlite";
import { mkdirSync, existsSync } from "node:fs";
import { DATA_DIR } from "./config.ts";
import { dbAll, dbGet, dbRun } from "./db-utils.ts";

// ── Data directory ──────────────────────────────────────────────────

if (!existsSync(DATA_DIR)) {
  mkdirSync(DATA_DIR, { recursive: true });
}
if (!existsSync(`${DATA_DIR}/photos`)) {
  mkdirSync(`${DATA_DIR}/photos`, { recursive: true });
}

// ── App database ────────────────────────────────────────────────────

export const appDb = new Database(`${DATA_DIR}/app.db`, { create: true });
appDb.exec("PRAGMA journal_mode = WAL;");
appDb.exec("PRAGMA foreign_keys = ON;");

function migrateAppDb(): void {
  appDb.exec(`
    CREATE TABLE IF NOT EXISTS households (
      id         TEXT PRIMARY KEY,
      name       TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  appDb.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id           TEXT PRIMARY KEY,
      household_id TEXT NOT NULL REFERENCES households(id),
      name         TEXT NOT NULL,
      email        TEXT,
      role         TEXT NOT NULL DEFAULT 'member',
      created_at   TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  appDb.exec(`
    CREATE TABLE IF NOT EXISTS tokens (
      token_hash   TEXT PRIMARY KEY,
      user_id      TEXT NOT NULL REFERENCES users(id),
      household_id TEXT NOT NULL REFERENCES households(id),
      created_at   TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at   TEXT NOT NULL
    );
  `);

  // Migrate legacy plaintext tokens: if the old schema exists with 'token'
  // column, rename it. This is safe to call repeatedly — it no-ops if
  // the column is already named token_hash.
  try {
    const cols = appDb.prepare("PRAGMA table_info(tokens)").all() as Array<{ name: string }>;
    const hasOldColumn = cols.some((c) => c.name === "token");
    if (hasOldColumn) {
      // SQLite doesn't support RENAME COLUMN before 3.25, but Bun bundles
      // a modern SQLite. Rename old column to token_hash.
      appDb.exec("ALTER TABLE tokens RENAME COLUMN token TO token_hash;");
      console.log("[db] Migrated tokens.token -> tokens.token_hash");
    }
  } catch {
    // Column already renamed or table freshly created — safe to ignore
  }

  appDb.exec(`
    CREATE TABLE IF NOT EXISTS profiles (
      user_id          TEXT PRIMARY KEY REFERENCES users(id),
      calorie_goal     REAL,
      protein_g        REAL,
      carbs_g          REAL,
      fat_g            REAL,
      activity_level   TEXT DEFAULT 'moderate',
      cooking_style    TEXT DEFAULT 'balanced',
      dietary_notes    TEXT,
      budget_weekly    REAL,
      goals_json       TEXT DEFAULT '{}',
      updated_at       TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  appDb.exec(`
    CREATE TABLE IF NOT EXISTS preferences (
      household_id     TEXT PRIMARY KEY REFERENCES households(id),
      hard_constraints TEXT NOT NULL DEFAULT '{}',
      soft_preferences TEXT NOT NULL DEFAULT '{}',
      convenience_mix  TEXT NOT NULL DEFAULT '{}',
      autonomy_mode    TEXT NOT NULL DEFAULT 'approve_checkout',
      updated_at       TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  appDb.exec(`
    CREATE TABLE IF NOT EXISTS pantry_items (
      id           TEXT PRIMARY KEY,
      household_id TEXT NOT NULL REFERENCES households(id),
      item         TEXT NOT NULL,
      qty          REAL NOT NULL,
      unit         TEXT NOT NULL,
      category     TEXT NOT NULL DEFAULT 'other',
      expiry       TEXT,
      opened       INTEGER NOT NULL DEFAULT 0,
      created_at   TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  appDb.exec(`
    CREATE TABLE IF NOT EXISTS pantry_leftovers (
      id                  TEXT PRIMARY KEY,
      household_id        TEXT NOT NULL REFERENCES households(id),
      component           TEXT NOT NULL,
      from_meal           TEXT,
      remaining_servings  REAL NOT NULL,
      made_on             TEXT,
      days_until_unsafe   INTEGER,
      created_at          TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  appDb.exec(`
    CREATE TABLE IF NOT EXISTS orders (
      id               TEXT PRIMARY KEY,
      household_id     TEXT NOT NULL REFERENCES households(id),
      plan_id          TEXT,
      status           TEXT NOT NULL DEFAULT 'draft',
      estimated_total  REAL,
      final_total      REAL,
      instacart_link   TEXT,
      retailer_name    TEXT,
      delivery_window  TEXT,
      items_json       TEXT NOT NULL DEFAULT '[]',
      created_at       TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at       TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  appDb.exec(`
    CREATE TABLE IF NOT EXISTS photo_logs (
      id              TEXT PRIMARY KEY,
      user_id         TEXT NOT NULL REFERENCES users(id),
      household_id    TEXT NOT NULL,
      filename        TEXT NOT NULL,
      estimate_json   TEXT,
      status          TEXT NOT NULL DEFAULT 'pending',
      created_at      TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  appDb.exec(`
    CREATE TABLE IF NOT EXISTS meal_logs (
      id              TEXT PRIMARY KEY,
      person_id       TEXT NOT NULL,
      household_id    TEXT NOT NULL,
      input_type      TEXT NOT NULL DEFAULT 'photo',
      estimate_json   TEXT,
      status          TEXT NOT NULL DEFAULT 'pending',
      created_at      TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  appDb.exec(`
    CREATE TABLE IF NOT EXISTS meal_plans (
      id               TEXT PRIMARY KEY,
      household_id     TEXT NOT NULL REFERENCES households(id),
      week_start       TEXT NOT NULL,
      label            TEXT,
      strategy         TEXT,
      plan_json        TEXT NOT NULL,
      status           TEXT NOT NULL DEFAULT 'active',
      created_at       TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  appDb.exec(`
    CREATE TABLE IF NOT EXISTS cron_state (
      job_name     TEXT PRIMARY KEY,
      last_run_at  TEXT NOT NULL
    );
  `);

  appDb.exec(`
    CREATE TABLE IF NOT EXISTS subscriptions (
      household_id            TEXT PRIMARY KEY,
      product_id              TEXT,
      status                  TEXT NOT NULL DEFAULT 'none',
      trial_start             TEXT,
      trial_end               TEXT,
      original_transaction_id TEXT,
      current_period_start    TEXT,
      current_period_end      TEXT,
      auto_renew              INTEGER DEFAULT 1,
      created_at              TEXT DEFAULT (datetime('now')),
      updated_at              TEXT DEFAULT (datetime('now'))
    );
  `);

  appDb.exec(`
    CREATE TABLE IF NOT EXISTS subscription_events (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      household_id  TEXT NOT NULL,
      event_type    TEXT NOT NULL,
      payload_json  TEXT,
      created_at    TEXT DEFAULT (datetime('now'))
    );
  `);
}

// ── Health database ─────────────────────────────────────────────────

export const healthDb = new Database(`${DATA_DIR}/health.db`, { create: true });
healthDb.exec("PRAGMA journal_mode = WAL;");
healthDb.exec("PRAGMA foreign_keys = ON;");

function migrateHealthDb(): void {
  healthDb.exec(`
    CREATE TABLE IF NOT EXISTS daily_health (
      person_id         TEXT    NOT NULL,
      date              TEXT    NOT NULL,
      active_kcal       REAL    NOT NULL,
      basal_kcal        REAL    NOT NULL,
      steps             INTEGER NOT NULL,
      exercise_minutes  REAL    NOT NULL,
      weight_kg         REAL,
      workouts_json     TEXT    NOT NULL DEFAULT '[]',
      idempotency_key   TEXT,
      created_at        TEXT    NOT NULL DEFAULT (datetime('now')),
      updated_at        TEXT    NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (person_id, date)
    );
  `);

  healthDb.exec(`
    CREATE INDEX IF NOT EXISTS idx_daily_health_date
      ON daily_health (date);
  `);

  healthDb.exec(`
    CREATE TABLE IF NOT EXISTS idempotency_keys (
      key        TEXT PRIMARY KEY,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
}

// ── Cache database ──────────────────────────────────────────────────

export const cacheDb = new Database(`${DATA_DIR}/cache.db`, { create: true });
cacheDb.exec("PRAGMA journal_mode = WAL;");

function migrateCacheDb(): void {
  cacheDb.exec(`
    CREATE TABLE IF NOT EXISTS usda_search_cache (
      cache_key     TEXT PRIMARY KEY,
      query         TEXT NOT NULL,
      response_json TEXT NOT NULL,
      fetched_at    TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  cacheDb.exec(`
    CREATE TABLE IF NOT EXISTS usda_food_cache (
      fdc_id        TEXT PRIMARY KEY,
      response_json TEXT NOT NULL,
      fetched_at    TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  cacheDb.exec(`
    CREATE TABLE IF NOT EXISTS instacart_product_cache (
      cache_key     TEXT PRIMARY KEY,
      query         TEXT NOT NULL,
      response_json TEXT NOT NULL,
      fetched_at    TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  cacheDb.exec(`
    CREATE TABLE IF NOT EXISTS instacart_cart_links (
      link_id       TEXT PRIMARY KEY,
      items_json    TEXT NOT NULL,
      instacart_url TEXT NOT NULL,
      created_at    TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
}

// ── Run all migrations ──────────────────────────────────────────────

export function runMigrations(): void {
  console.log("[db] Running migrations...");
  migrateAppDb();
  migrateHealthDb();
  migrateCacheDb();
  console.log("[db] Migrations complete.");
}

// Run migrations immediately so prepared statements can reference tables
runMigrations();

// ── Prepared statements for hot paths ───────────────────────────────

export const stmts = {
  // Auth — tokens are stored as SHA-256 hashes, never plaintext
  getTokenInfo: appDb.prepare(`
    SELECT t.token_hash, t.user_id, t.household_id, t.expires_at,
           u.name as user_name, u.email, u.role
    FROM tokens t
    JOIN users u ON u.id = t.user_id
    WHERE t.token_hash = ?1
  `),

  insertHousehold: appDb.prepare(`
    INSERT INTO households (id, name) VALUES (?1, ?2)
  `),

  insertUser: appDb.prepare(`
    INSERT INTO users (id, household_id, name, email, role) VALUES (?1, ?2, ?3, ?4, ?5)
  `),

  insertToken: appDb.prepare(`
    INSERT INTO tokens (token_hash, user_id, household_id, expires_at) VALUES (?1, ?2, ?3, ?4)
  `),

  deleteExpiredTokens: appDb.prepare(`
    DELETE FROM tokens WHERE expires_at < datetime('now')
  `),

  getUserByEmail: appDb.prepare(`
    SELECT u.*, h.name as household_name
    FROM users u JOIN households h ON h.id = u.household_id
    WHERE u.email = ?1
  `),

  // Profiles
  upsertProfile: appDb.prepare(`
    INSERT INTO profiles (user_id, calorie_goal, protein_g, carbs_g, fat_g, activity_level, cooking_style, dietary_notes, budget_weekly, goals_json, updated_at)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, datetime('now'))
    ON CONFLICT (user_id) DO UPDATE SET
      calorie_goal   = excluded.calorie_goal,
      protein_g      = excluded.protein_g,
      carbs_g        = excluded.carbs_g,
      fat_g          = excluded.fat_g,
      activity_level = excluded.activity_level,
      cooking_style  = excluded.cooking_style,
      dietary_notes  = excluded.dietary_notes,
      budget_weekly  = excluded.budget_weekly,
      goals_json     = excluded.goals_json,
      updated_at     = datetime('now')
  `),

  getProfile: appDb.prepare(`
    SELECT p.*, u.name as user_name, u.email, u.household_id
    FROM profiles p
    JOIN users u ON u.id = p.user_id
    WHERE p.user_id = ?1
  `),

  // Pantry
  getPantryItems: appDb.prepare(`
    SELECT * FROM pantry_items WHERE household_id = ?1 ORDER BY category, item
  `),

  insertPantryItem: appDb.prepare(`
    INSERT INTO pantry_items (id, household_id, item, qty, unit, category, expiry, opened)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
  `),

  updatePantryItem: appDb.prepare(`
    UPDATE pantry_items
    SET item = ?2, qty = ?3, unit = ?4, category = ?5, expiry = ?6, opened = ?7, updated_at = datetime('now')
    WHERE id = ?1
  `),

  deletePantryItem: appDb.prepare(`
    DELETE FROM pantry_items WHERE id = ?1 AND household_id = ?2
  `),

  // Orders
  getOrders: appDb.prepare(`
    SELECT * FROM orders WHERE household_id = ?1 ORDER BY created_at DESC LIMIT ?2
  `),

  getOrderById: appDb.prepare(`
    SELECT * FROM orders WHERE id = ?1 AND household_id = ?2
  `),

  // Plans
  getCurrentPlan: appDb.prepare(`
    SELECT * FROM meal_plans
    WHERE household_id = ?1 AND status = 'active'
    ORDER BY created_at DESC LIMIT 1
  `),

  getPlanById: appDb.prepare(`
    SELECT * FROM meal_plans WHERE id = ?1 AND household_id = ?2
  `),

  // Photo logs
  insertPhotoLog: appDb.prepare(`
    INSERT INTO photo_logs (id, user_id, household_id, filename, estimate_json, status)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6)
  `),

  updatePhotoLog: appDb.prepare(`
    UPDATE photo_logs SET estimate_json = ?2, status = ?3 WHERE id = ?1
  `),

  getPhotoLogs: appDb.prepare(`
    SELECT * FROM photo_logs WHERE household_id = ?1 ORDER BY created_at DESC LIMIT ?2
  `),

  // Preferences
  getPreferences: appDb.prepare(`
    SELECT * FROM preferences WHERE household_id = ?1
  `),

  upsertPreferences: appDb.prepare(`
    INSERT INTO preferences (household_id, hard_constraints, soft_preferences, convenience_mix, autonomy_mode, updated_at)
    VALUES (?1, ?2, ?3, ?4, ?5, datetime('now'))
    ON CONFLICT (household_id) DO UPDATE SET
      hard_constraints = excluded.hard_constraints,
      soft_preferences = excluded.soft_preferences,
      convenience_mix  = excluded.convenience_mix,
      autonomy_mode    = excluded.autonomy_mode,
      updated_at       = datetime('now')
  `),

  // Health
  upsertDailyHealth: healthDb.prepare(`
    INSERT INTO daily_health (person_id, date, active_kcal, basal_kcal, steps, exercise_minutes, weight_kg, workouts_json, idempotency_key, updated_at)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, datetime('now'))
    ON CONFLICT (person_id, date) DO UPDATE SET
      active_kcal      = excluded.active_kcal,
      basal_kcal       = excluded.basal_kcal,
      steps            = excluded.steps,
      exercise_minutes = excluded.exercise_minutes,
      weight_kg        = excluded.weight_kg,
      workouts_json    = excluded.workouts_json,
      idempotency_key  = excluded.idempotency_key,
      updated_at       = datetime('now')
  `),

  checkIdempotencyKey: healthDb.prepare(`
    SELECT key FROM idempotency_keys WHERE key = ?1
  `),

  insertIdempotencyKey: healthDb.prepare(`
    INSERT OR IGNORE INTO idempotency_keys (key) VALUES (?1)
  `),

  getHealthRange: healthDb.prepare(`
    SELECT * FROM daily_health
    WHERE person_id = ?1 AND date >= ?2 AND date <= ?3
    ORDER BY date ASC
  `),

  getHealthDay: healthDb.prepare(`
    SELECT * FROM daily_health
    WHERE person_id = ?1 AND date = ?2
  `),

  listHealthPersons: healthDb.prepare(`
    SELECT DISTINCT person_id,
           MIN(date) AS earliest_date,
           MAX(date) AS latest_date,
           COUNT(*)  AS day_count
    FROM daily_health
    GROUP BY person_id
    ORDER BY person_id
  `),

  // Cron state
  getCronState: appDb.prepare(`
    SELECT last_run_at FROM cron_state WHERE job_name = ?1
  `),

  upsertCronState: appDb.prepare(`
    INSERT INTO cron_state (job_name, last_run_at)
    VALUES (?1, ?2)
    ON CONFLICT (job_name) DO UPDATE SET last_run_at = excluded.last_run_at
  `),

  // Subscriptions
  getSubscription: appDb.prepare(`
    SELECT * FROM subscriptions WHERE household_id = ?1
  `),

  getSubscriptionByTransaction: appDb.prepare(`
    SELECT * FROM subscriptions WHERE original_transaction_id = ?1
  `),

  getAllSubscriptions: appDb.prepare(`
    SELECT * FROM subscriptions
  `),

  upsertSubscription: appDb.prepare(`
    INSERT INTO subscriptions (household_id, product_id, status, trial_start, trial_end, original_transaction_id, current_period_start, current_period_end, auto_renew, updated_at)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, datetime('now'))
    ON CONFLICT (household_id) DO UPDATE SET
      product_id              = excluded.product_id,
      status                  = excluded.status,
      trial_start             = excluded.trial_start,
      trial_end               = excluded.trial_end,
      original_transaction_id = excluded.original_transaction_id,
      current_period_start    = excluded.current_period_start,
      current_period_end      = excluded.current_period_end,
      auto_renew              = excluded.auto_renew,
      updated_at              = datetime('now')
  `),

  insertSubscriptionEvent: appDb.prepare(`
    INSERT INTO subscription_events (household_id, event_type, payload_json)
    VALUES (?1, ?2, ?3)
  `),

  startTrial: appDb.prepare(`
    INSERT INTO subscriptions (household_id, status, trial_start, trial_end, updated_at)
    VALUES (?1, 'trial', datetime('now'), datetime('now', '+14 days'), datetime('now'))
    ON CONFLICT (household_id) DO UPDATE SET
      status      = 'trial',
      trial_start = datetime('now'),
      trial_end   = datetime('now', '+14 days'),
      updated_at  = datetime('now')
  `),

  getHouseholdIds: appDb.prepare(`
    SELECT DISTINCT household_id FROM users
  `),
} as const;

// ── Subscription helpers ─────────────────────────────────────────────

export interface SubscriptionRow {
  household_id: string;
  product_id: string | null;
  status: string;
  trial_start: string | null;
  trial_end: string | null;
  original_transaction_id: string | null;
  current_period_start: string | null;
  current_period_end: string | null;
  auto_renew: number;
  created_at: string;
  updated_at: string;
}

export interface SubscriptionStatus {
  status: "none" | "trial" | "active" | "expired" | "cancelled";
  product_id: string | null;
  is_trial: boolean;
  trial_days_remaining: number;
  expires_at: string | null;
  auto_renew: boolean;
}

export function getSubscriptionStatus(householdId: string): SubscriptionStatus {
  const row = dbGet(stmts.getSubscription, "getSubscriptionStatus.getSubscription", householdId) as SubscriptionRow | null;

  if (!row) {
    return {
      status: "none",
      product_id: null,
      is_trial: false,
      trial_days_remaining: 0,
      expires_at: null,
      auto_renew: false,
    };
  }

  // Check if trial is currently active
  if (row.status === "trial" && row.trial_end) {
    const now = new Date();
    const trialEnd = new Date(row.trial_end + "Z");
    if (now < trialEnd) {
      const msRemaining = trialEnd.getTime() - now.getTime();
      const daysRemaining = Math.ceil(msRemaining / (1000 * 60 * 60 * 24));
      return {
        status: "trial",
        product_id: row.product_id,
        is_trial: true,
        trial_days_remaining: daysRemaining,
        expires_at: row.trial_end,
        auto_renew: Boolean(row.auto_renew),
      };
    }
    // Trial expired — update status in DB
    dbRun(
      stmts.upsertSubscription,
      "getSubscriptionStatus.expireTrial",
      householdId,
      row.product_id,
      "expired",
      row.trial_start,
      row.trial_end,
      row.original_transaction_id,
      row.current_period_start,
      row.current_period_end,
      row.auto_renew,
    );
    return {
      status: "expired",
      product_id: row.product_id,
      is_trial: false,
      trial_days_remaining: 0,
      expires_at: row.trial_end,
      auto_renew: Boolean(row.auto_renew),
    };
  }

  // Check if paid subscription period is active
  if (row.status === "active" && row.current_period_end) {
    const now = new Date();
    const periodEnd = new Date(row.current_period_end + "Z");
    if (now > periodEnd) {
      // Period ended — mark as expired
      dbRun(
        stmts.upsertSubscription,
        "getSubscriptionStatus.expireActive",
        householdId,
        row.product_id,
        "expired",
        row.trial_start,
        row.trial_end,
        row.original_transaction_id,
        row.current_period_start,
        row.current_period_end,
        row.auto_renew,
      );
      return {
        status: "expired",
        product_id: row.product_id,
        is_trial: false,
        trial_days_remaining: 0,
        expires_at: row.current_period_end,
        auto_renew: Boolean(row.auto_renew),
      };
    }
  }

  return {
    status: row.status as SubscriptionStatus["status"],
    product_id: row.product_id,
    is_trial: row.status === "trial",
    trial_days_remaining: 0,
    expires_at: row.current_period_end ?? row.trial_end,
    auto_renew: Boolean(row.auto_renew),
  };
}

export function upsertSubscription(data: {
  household_id: string;
  product_id?: string | null;
  status: string;
  trial_start?: string | null;
  trial_end?: string | null;
  original_transaction_id?: string | null;
  current_period_start?: string | null;
  current_period_end?: string | null;
  auto_renew?: boolean;
}): void {
  dbRun(
    stmts.upsertSubscription,
    "upsertSubscription",
    data.household_id,
    data.product_id ?? null,
    data.status,
    data.trial_start ?? null,
    data.trial_end ?? null,
    data.original_transaction_id ?? null,
    data.current_period_start ?? null,
    data.current_period_end ?? null,
    data.auto_renew !== undefined ? (data.auto_renew ? 1 : 0) : 1,
  );
}

export function logSubscriptionEvent(householdId: string, eventType: string, payload: unknown): void {
  dbRun(
    stmts.insertSubscriptionEvent,
    "logSubscriptionEvent",
    householdId,
    eventType,
    JSON.stringify(payload),
  );
}

export function startTrial(householdId: string): void {
  dbRun(stmts.startTrial, "startTrial", householdId);
  logSubscriptionEvent(householdId, "trial_started", {
    started_at: new Date().toISOString(),
  });
}

export function isTrialActive(householdId: string): boolean {
  const sub = getSubscriptionStatus(householdId);
  return sub.status === "trial" && sub.trial_days_remaining > 0;
}

export function isSubscriptionActive(householdId: string): boolean {
  const sub = getSubscriptionStatus(householdId);
  return sub.status === "active" || sub.status === "trial";
}

export function getSubscriptionStats(): {
  total_records: number;
  active: number;
  trial: number;
  expired: number;
  cancelled: number;
  none: number;
  total_households: number;
} {
  const subscriptions = dbAll(
    stmts.getAllSubscriptions,
    "getSubscriptionStats.getAllSubscriptions",
  ) as SubscriptionRow[];
  const households = dbAll(
    stmts.getHouseholdIds,
    "getSubscriptionStats.getHouseholdIds",
  ) as Array<{ household_id: string }>;

  let active = 0;
  let trial = 0;
  let expired = 0;
  let cancelled = 0;

  for (const subscription of subscriptions) {
    switch (subscription.status) {
      case "active":
        active += 1;
        break;
      case "trial":
        trial += 1;
        break;
      case "cancelled":
        cancelled += 1;
        break;
      case "expired":
      default:
        expired += 1;
        break;
    }
  }

  return {
    total_records: subscriptions.length,
    active,
    trial,
    expired,
    cancelled,
    none: Math.max(0, households.length - subscriptions.length),
    total_households: households.length,
  };
}

// ── Cleanup ─────────────────────────────────────────────────────────

export function closeAll(): void {
  for (const [name, db] of [
    ["app", appDb],
    ["health", healthDb],
    ["cache", cacheDb],
  ] as const) {
    try {
      db.close();
    } catch (error) {
      console.error(`[db] Failed to close ${name} database:`, error);
    }
  }
}
