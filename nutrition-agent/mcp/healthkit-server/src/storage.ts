/**
 * SQLite persistence layer for daily health summaries.
 *
 * Provides upsert, single-day query, range query, aggregation,
 * person listing, and idempotency-key tracking.
 */

import { Database } from "bun:sqlite";
import type { DailyHealth, WeeklyHealthSummary } from "../../../schemas/health-summary";

// ── Types ───────────────────────────────────────────────────────────

export interface PersonInfo {
  person_id: string;
  earliest_date: string;
  latest_date: string;
  day_count: number;
}

export interface StorageOptions {
  dbPath?: string;
}

// ── Storage class ───────────────────────────────────────────────────

export class Storage {
  readonly db: Database;

  private upsertStmt: ReturnType<Database["prepare"]>;
  private queryDayStmt: ReturnType<Database["prepare"]>;
  private queryRangeStmt: ReturnType<Database["prepare"]>;
  private listPersonsStmt: ReturnType<Database["prepare"]>;
  private insertIdempotencyStmt: ReturnType<Database["prepare"]>;
  private checkIdempotencyStmt: ReturnType<Database["prepare"]>;

  constructor(opts: StorageOptions = {}) {
    const dbPath = opts.dbPath ?? process.env.HEALTHKIT_DB_PATH ?? "./data/healthkit.db";
    this.db = new Database(dbPath, { create: true });
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA foreign_keys = ON;");
    this.initTables();
    this.upsertStmt = this.db.prepare(`
      INSERT INTO daily_health (person_id, date, active_kcal, basal_kcal, steps, exercise_minutes, weight_kg, workouts_json, updated_at)
      VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, datetime('now'))
      ON CONFLICT (person_id, date) DO UPDATE SET
        active_kcal      = excluded.active_kcal,
        basal_kcal       = excluded.basal_kcal,
        steps            = excluded.steps,
        exercise_minutes = excluded.exercise_minutes,
        weight_kg        = excluded.weight_kg,
        workouts_json    = excluded.workouts_json,
        updated_at       = datetime('now')
    `);
    this.queryDayStmt = this.db.prepare(`
      SELECT * FROM daily_health
      WHERE person_id = ?1 AND date = ?2
    `);
    this.queryRangeStmt = this.db.prepare(`
      SELECT * FROM daily_health
      WHERE person_id = ?1 AND date >= ?2 AND date <= ?3
      ORDER BY date ASC
    `);
    this.listPersonsStmt = this.db.prepare(`
      SELECT DISTINCT person_id,
             MIN(date) AS earliest_date,
             MAX(date) AS latest_date,
             COUNT(*)  AS day_count
      FROM daily_health
      GROUP BY person_id
      ORDER BY person_id
    `);
    this.insertIdempotencyStmt = this.db.prepare(`
      INSERT INTO idempotency_keys (key, response_json, created_at)
      VALUES (?1, ?2, datetime('now'))
    `);
    this.checkIdempotencyStmt = this.db.prepare(`
      SELECT response_json FROM idempotency_keys WHERE key = ?1
    `);
  }

  private initTables(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS daily_health (
        person_id TEXT    NOT NULL,
        date      TEXT    NOT NULL,
        active_kcal       REAL NOT NULL,
        basal_kcal        REAL NOT NULL,
        steps             INTEGER NOT NULL,
        exercise_minutes  REAL NOT NULL,
        weight_kg         REAL,
        workouts_json     TEXT NOT NULL DEFAULT '[]',
        device_id         TEXT,
        created_at        TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at        TEXT NOT NULL DEFAULT (datetime('now')),
        PRIMARY KEY (person_id, date)
      );
    `);

    this.db.exec(`
      CREATE INDEX IF NOT EXISTS idx_daily_health_date
        ON daily_health (date);
    `);

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS idempotency_keys (
        key           TEXT PRIMARY KEY,
        response_json TEXT NOT NULL,
        created_at    TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);
  }

  // ── Row mapping ─────────────────────────────────────────────────

  private rowToDailyHealth(row: Record<string, unknown>): DailyHealth {
    return {
      person_id: row.person_id as string,
      date: row.date as string,
      active_kcal: row.active_kcal as number,
      basal_kcal: row.basal_kcal as number,
      steps: row.steps as number,
      exercise_minutes: row.exercise_minutes as number,
      weight_kg: (row.weight_kg as number) ?? undefined,
      workouts: JSON.parse((row.workouts_json as string) || "[]"),
    };
  }

  // ── Public API ──────────────────────────────────────────────────

  upsert(summary: DailyHealth, deviceId?: string): void {
    this.upsertStmt.run(
      summary.person_id,
      summary.date,
      summary.active_kcal,
      summary.basal_kcal,
      summary.steps,
      summary.exercise_minutes,
      summary.weight_kg ?? null,
      JSON.stringify(summary.workouts ?? []),
    );
    // Store device_id if provided (separate update to keep upsert stmt clean)
    if (deviceId) {
      this.db.run(
        "UPDATE daily_health SET device_id = ?1 WHERE person_id = ?2 AND date = ?3",
        [deviceId, summary.person_id, summary.date],
      );
    }
  }

  upsertBatch(summaries: DailyHealth[], deviceId?: string): void {
    const txn = this.db.transaction((items: DailyHealth[]) => {
      for (const item of items) {
        this.upsert(item, deviceId);
      }
    });
    txn(summaries);
  }

  queryDay(personId: string, date: string): DailyHealth | null {
    const row = this.queryDayStmt.get(personId, date) as Record<string, unknown> | null;
    return row ? this.rowToDailyHealth(row) : null;
  }

  queryRange(personId: string, start: string, end: string): DailyHealth[] {
    const rows = this.queryRangeStmt.all(personId, start, end) as Record<string, unknown>[];
    return rows.map((r) => this.rowToDailyHealth(r));
  }

  listPersons(): PersonInfo[] {
    return this.listPersonsStmt.all() as PersonInfo[];
  }

  aggregate(personId: string, periodStart: string, periodEnd: string): WeeklyHealthSummary | null {
    const days = this.queryRange(personId, periodStart, periodEnd);
    if (days.length === 0) return null;

    const avg = (arr: number[]) =>
      arr.length === 0 ? 0 : arr.reduce((a, b) => a + b, 0) / arr.length;

    const daysWithWeight = days.filter((d) => d.weight_kg != null);
    const weightTrend =
      daysWithWeight.length > 0
        ? daysWithWeight[daysWithWeight.length - 1].weight_kg
        : undefined;

    return {
      person_id: personId,
      period_start: periodStart,
      period_end: periodEnd,
      avg_active_kcal: Math.round(avg(days.map((d) => d.active_kcal))),
      avg_basal_kcal: Math.round(avg(days.map((d) => d.basal_kcal))),
      avg_total_kcal: Math.round(avg(days.map((d) => d.active_kcal + d.basal_kcal))),
      avg_steps: Math.round(avg(days.map((d) => d.steps))),
      avg_exercise_minutes: Math.round(avg(days.map((d) => d.exercise_minutes))),
      workout_count: days.reduce((sum, d) => sum + (d.workouts?.length ?? 0), 0),
      weight_trend_kg: weightTrend,
      days,
    };
  }

  // ── Idempotency ─────────────────────────────────────────────────

  checkIdempotencyKey(key: string): string | null {
    const row = this.checkIdempotencyStmt.get(key) as { response_json: string } | null;
    return row ? row.response_json : null;
  }

  storeIdempotencyKey(key: string, responseJson: string): void {
    this.insertIdempotencyStmt.run(key, responseJson);
  }

  // ── Cleanup ─────────────────────────────────────────────────────

  close(): void {
    this.db.close();
  }
}
