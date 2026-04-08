import { Database } from "bun:sqlite";

export type PreferenceSource = "explicit" | "inferred" | "tentative";

export interface Preference {
  key: string;
  value: unknown;
  confidence: number;
  source: PreferenceSource;
  updated_at: string;
  observation_count: number;
}

export interface MealPlan {
  meals: Meal[];
  tags?: string[];
}

export interface Meal {
  name: string;
  ingredients: string[];
  tags?: string[];
  calories?: number;
  macros?: { protein?: number; carbs?: number; fat?: number };
}

interface PreferenceRow {
  key: string;
  value_json: string;
  confidence: number;
  source: string;
  updated_at: string;
  observation_count: number;
}

interface ObservationRow {
  id: number;
  key: string;
  value_json: string;
  created_at: string;
}

/**
 * 3-tier preference memory engine.
 *
 * Tiers:
 *   explicit  — user stated directly, confidence = 1.0, never demoted
 *   inferred  — promoted from tentative after >=3 consistent observations
 *   tentative — single behavioral observation, low confidence
 */
export class PreferenceEngine {
  private db: Database;

  constructor(dbPath: string = ":memory:") {
    this.db = new Database(dbPath);
    this.db.run("PRAGMA journal_mode = WAL");
    this.migrate();
  }

  private migrate(): void {
    this.db.run(`
      CREATE TABLE IF NOT EXISTS preferences (
        key           TEXT PRIMARY KEY,
        value_json    TEXT NOT NULL,
        confidence    REAL NOT NULL DEFAULT 0.0,
        source        TEXT NOT NULL CHECK(source IN ('explicit','inferred','tentative')),
        updated_at    TEXT NOT NULL DEFAULT (datetime('now')),
        observation_count INTEGER NOT NULL DEFAULT 0
      )
    `);

    this.db.run(`
      CREATE TABLE IF NOT EXISTS observations (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        key        TEXT NOT NULL,
        value_json TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `);

    this.db.run(`
      CREATE INDEX IF NOT EXISTS idx_observations_key ON observations(key)
    `);
  }

  // ── Explicit preference ────────────────────────────────────────────

  /**
   * Record a preference the user stated directly.
   * Always stored with confidence = 1.0 and source = 'explicit'.
   */
  recordExplicit(key: string, value: unknown): void {
    const json = JSON.stringify(value);
    const now = new Date().toISOString();

    this.db.run(
      `INSERT INTO preferences (key, value_json, confidence, source, updated_at, observation_count)
       VALUES (?, ?, 1.0, 'explicit', ?, 0)
       ON CONFLICT(key) DO UPDATE SET
         value_json = excluded.value_json,
         confidence = 1.0,
         source     = 'explicit',
         updated_at = excluded.updated_at`,
      [key, json, now]
    );
  }

  // ── Behavioral observation ─────────────────────────────────────────

  /**
   * Record a single behavioral observation (plan selection, photo log, etc.).
   * Inserts into observations table and upserts tentative preference.
   */
  recordObservation(key: string, value: unknown): void {
    const json = JSON.stringify(value);
    const now = new Date().toISOString();

    // Always record the raw observation
    this.db.run(
      `INSERT INTO observations (key, value_json, created_at) VALUES (?, ?, ?)`,
      [key, json, now]
    );

    // Count total observations for this key
    const row = this.db.query<{ cnt: number }, [string]>(
      `SELECT COUNT(*) as cnt FROM observations WHERE key = ?`
    ).get(key);
    const count = row?.cnt ?? 1;

    // Get existing preference to check if it's explicit (never overwrite explicit)
    const existing = this.db.query<PreferenceRow, [string]>(
      `SELECT * FROM preferences WHERE key = ?`
    ).get(key);

    if (existing?.source === "explicit") {
      // Never demote explicit preferences
      return;
    }

    // Upsert as tentative with low initial confidence
    const initialConfidence = 0.3;
    this.db.run(
      `INSERT INTO preferences (key, value_json, confidence, source, updated_at, observation_count)
       VALUES (?, ?, ?, 'tentative', ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         value_json        = excluded.value_json,
         confidence        = excluded.confidence,
         updated_at        = excluded.updated_at,
         observation_count = excluded.observation_count`,
      [key, json, initialConfidence, now, count]
    );
  }

  // ── Promotion logic ────────────────────────────────────────────────

  /**
   * Check all tentative preferences and promote to inferred when:
   *   - observation_count >= 3
   *   - >= 80% of observations agree on value
   *
   * Returns the number of preferences promoted.
   */
  promotePreferences(): number {
    const tentatives = this.db
      .query<PreferenceRow, []>(
        `SELECT * FROM preferences WHERE source = 'tentative'`
      )
      .all();

    let promoted = 0;

    for (const pref of tentatives) {
      const observations = this.db
        .query<ObservationRow, [string]>(
          `SELECT * FROM observations WHERE key = ?`
        )
        .all(pref.key);

      if (observations.length < 3) continue;

      // Count how many observations agree on each value
      const valueCounts = new Map<string, number>();
      for (const obs of observations) {
        const current = valueCounts.get(obs.value_json) ?? 0;
        valueCounts.set(obs.value_json, current + 1);
      }

      // Find the most common value
      let maxValue = "";
      let maxCount = 0;
      for (const [val, count] of valueCounts) {
        if (count > maxCount) {
          maxCount = count;
          maxValue = val;
        }
      }

      const agreementRatio = maxCount / observations.length;

      if (agreementRatio >= 0.8) {
        const now = new Date().toISOString();
        this.db.run(
          `UPDATE preferences
           SET source     = 'inferred',
               value_json = ?,
               confidence = ?,
               updated_at = ?,
               observation_count = ?
           WHERE key = ?`,
          [maxValue, agreementRatio, now, observations.length, pref.key]
        );
        promoted++;
      }
    }

    return promoted;
  }

  // ── Query ──────────────────────────────────────────────────────────

  /**
   * Return current preference value, confidence, and source for a key.
   * Returns null if no preference is stored.
   */
  getPreference(key: string): Preference | null {
    const row = this.db
      .query<PreferenceRow, [string]>(
        `SELECT * FROM preferences WHERE key = ?`
      )
      .get(key);

    if (!row) return null;

    return {
      key: row.key,
      value: JSON.parse(row.value_json),
      confidence: row.confidence,
      source: row.source as PreferenceSource,
      updated_at: row.updated_at,
      observation_count: row.observation_count,
    };
  }

  /**
   * Return all preferences with confidence >= minConfidence.
   */
  getAll(minConfidence: number = 0): Preference[] {
    const rows = this.db
      .query<PreferenceRow, [number]>(
        `SELECT * FROM preferences WHERE confidence >= ? ORDER BY confidence DESC`
      )
      .all(minConfidence);

    return rows.map((row) => ({
      key: row.key,
      value: JSON.parse(row.value_json),
      confidence: row.confidence,
      source: row.source as PreferenceSource,
      updated_at: row.updated_at,
      observation_count: row.observation_count,
    }));
  }

  // ── Scoring ────────────────────────────────────────────────────────

  /**
   * Score a meal plan against current preferences (0-1).
   *
   * Hard constraints (keys starting with "allergy:" or "forbidden:"):
   *   If any meal violates a hard constraint, the entire score is 0.
   *
   * Soft preferences (everything else):
   *   Each preference contributes a weighted score based on confidence.
   *   A matching preference adds (confidence * weight), a violation subtracts.
   */
  scoreAgainst(plan: MealPlan): number {
    const prefs = this.getAll(0);
    if (prefs.length === 0) return 1.0; // no preferences => perfect score

    // Flatten all ingredients and tags from the plan
    const allIngredients = new Set<string>();
    const allTags = new Set<string>();

    for (const meal of plan.meals) {
      for (const ing of meal.ingredients) {
        allIngredients.add(ing.toLowerCase());
      }
      for (const tag of meal.tags ?? []) {
        allTags.add(tag.toLowerCase());
      }
    }
    for (const tag of plan.tags ?? []) {
      allTags.add(tag.toLowerCase());
    }

    // Check hard constraints first
    for (const pref of prefs) {
      if (pref.key.startsWith("allergy:") || pref.key.startsWith("forbidden:")) {
        const forbidden = String(pref.value).toLowerCase();
        if (allIngredients.has(forbidden) || allTags.has(forbidden)) {
          return 0;
        }
        // Also check if any ingredient contains the forbidden term
        for (const ing of allIngredients) {
          if (ing.includes(forbidden)) {
            return 0;
          }
        }
      }
    }

    // Score soft preferences
    const softPrefs = prefs.filter(
      (p) => !p.key.startsWith("allergy:") && !p.key.startsWith("forbidden:")
    );

    if (softPrefs.length === 0) return 1.0;

    let totalWeight = 0;
    let weightedScore = 0;

    for (const pref of softPrefs) {
      const weight = pref.confidence;
      totalWeight += weight;

      if (this.planSatisfies(plan, pref, allIngredients, allTags)) {
        weightedScore += weight;
      }
    }

    if (totalWeight === 0) return 1.0;
    return weightedScore / totalWeight;
  }

  private planSatisfies(
    plan: MealPlan,
    pref: Preference,
    allIngredients: Set<string>,
    allTags: Set<string>
  ): boolean {
    const key = pref.key;
    const value = pref.value;

    // "prefers:" checks — e.g. prefers:protein_source = "chicken"
    if (key.startsWith("prefers:")) {
      const preferred = String(value).toLowerCase();
      return allIngredients.has(preferred) || allTags.has(preferred);
    }

    // "avoids:" checks — e.g. avoids:ingredient = "sugar"
    if (key.startsWith("avoids:")) {
      const avoided = String(value).toLowerCase();
      for (const ing of allIngredients) {
        if (ing.includes(avoided)) return false;
      }
      return !allTags.has(avoided);
    }

    // "diet:" checks — e.g. diet:type = "vegetarian"
    if (key.startsWith("diet:")) {
      const diet = String(value).toLowerCase();
      return allTags.has(diet);
    }

    // "likes:" checks — e.g. likes:cuisine = "mediterranean"
    if (key.startsWith("likes:")) {
      const liked = String(value).toLowerCase();
      return allIngredients.has(liked) || allTags.has(liked);
    }

    // "dislikes:" checks — e.g. dislikes:ingredient = "cilantro"
    if (key.startsWith("dislikes:")) {
      const disliked = String(value).toLowerCase();
      for (const ing of allIngredients) {
        if (ing.includes(disliked)) return false;
      }
      return !allTags.has(disliked);
    }

    // Default: assume it's a tag-based match
    const val = String(value).toLowerCase();
    return allIngredients.has(val) || allTags.has(val);
  }

  // ── Cleanup ────────────────────────────────────────────────────────

  close(): void {
    this.db.close();
  }
}
