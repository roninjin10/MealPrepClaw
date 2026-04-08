/**
 * Health routes — receive and query health summaries from the Swift companion app.
 */

import { Hono } from "hono";
import { z } from "zod";
import { healthDb, stmts } from "../db.ts";
import { dbAll, dbGet, dbRun } from "../db-utils.ts";
import { parseJsonBody, safeJsonParse, withErrorHandling } from "../http.ts";
import { dailyHealthSchema, type DailyHealth } from "../schemas/health-summary.ts";

interface HealthRow {
  person_id: string;
  date: string;
  active_kcal: number;
  basal_kcal: number;
  steps: number;
  exercise_minutes: number;
  weight_kg: number | null;
  workouts_json: string;
}

const health = new Hono();

const dailyPostSchema = z.object({
  idempotency_key: z.string().min(1).optional(),
}).and(dailyHealthSchema);

const batchPostSchema = z.object({
  summaries: z.array(dailyHealthSchema).min(1).max(365),
});

function storeSummary(summary: DailyHealth, idempotencyKey?: string): void {
  dbRun(
    stmts.upsertDailyHealth,
    "health.storeSummary",
    summary.person_id,
    summary.date,
    summary.active_kcal,
    summary.basal_kcal,
    summary.steps,
    summary.exercise_minutes,
    summary.weight_kg ?? null,
    JSON.stringify(summary.workouts),
    idempotencyKey ?? null,
  );
}

function rowToDailyHealth(row: HealthRow): DailyHealth {
  return {
    person_id: row.person_id,
    date: row.date,
    active_kcal: row.active_kcal,
    basal_kcal: row.basal_kcal,
    steps: row.steps,
    exercise_minutes: row.exercise_minutes,
    weight_kg: row.weight_kg ?? undefined,
    workouts: safeJsonParse(row.workouts_json, [] as DailyHealth["workouts"]),
  };
}

health.post("/daily", withErrorHandling("health.daily", async (c) => {
  const { idempotency_key, ...summary } = await parseJsonBody(c, dailyPostSchema);

  if (idempotency_key) {
    const existing = dbGet(
      stmts.checkIdempotencyKey,
      "health.daily.checkIdempotencyKey",
      idempotency_key,
    ) as { key: string } | null;

    if (existing) {
      return c.json({
        status: "duplicate",
        message: "This summary was already processed",
        person_id: summary.person_id,
        date: summary.date,
      });
    }

    dbRun(
      stmts.insertIdempotencyKey,
      "health.daily.insertIdempotencyKey",
      idempotency_key,
    );
  }

  storeSummary(summary, idempotency_key);

  return c.json({
    status: "stored",
    person_id: summary.person_id,
    date: summary.date,
    active_kcal: summary.active_kcal,
    basal_kcal: summary.basal_kcal,
    total_kcal: summary.active_kcal + summary.basal_kcal,
  });
}));

health.post("/batch", withErrorHandling("health.batch", async (c) => {
  const { summaries } = await parseJsonBody(c, batchPostSchema);
  const batchInsert = healthDb.transaction((items: DailyHealth[]) => {
    for (const item of items) {
      storeSummary(item);
    }
  });

  batchInsert(summaries);

  return c.json({
    status: "stored",
    count: summaries.length,
  });
}));

health.get("/:person_id/summary", withErrorHandling("health.summary", async (c) => {
  const personId = c.req.param("person_id") ?? "";
  const startDate = c.req.query("start");
  const endDate = c.req.query("end");

  const now = new Date();
  const defaultEnd = now.toISOString().split("T")[0] ?? "";
  const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const defaultStart = weekAgo.toISOString().split("T")[0] ?? "";

  const start = startDate ?? defaultStart;
  const end = endDate ?? defaultEnd;

  const rows = dbAll(
    stmts.getHealthRange,
    "health.summary.getHealthRange",
    personId,
    start,
    end,
  ) as HealthRow[];

  if (rows.length === 0) {
    return c.json({
      status: "no_data",
      person_id: personId,
      period_start: start,
      period_end: end,
      message: `No health data for ${personId} in range ${start} to ${end}`,
    });
  }

  const days = rows.map(rowToDailyHealth);
  const average = (values: number[]) =>
    values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;

  const daysWithWeight = days.filter((day) => day.weight_kg != null);
  const weightTrend = daysWithWeight.length > 0
    ? daysWithWeight[daysWithWeight.length - 1]?.weight_kg
    : undefined;

  return c.json({
    person_id: personId,
    period_start: start,
    period_end: end,
    day_count: days.length,
    avg_active_kcal: Math.round(average(days.map((day) => day.active_kcal))),
    avg_basal_kcal: Math.round(average(days.map((day) => day.basal_kcal))),
    avg_total_kcal: Math.round(average(days.map((day) => day.active_kcal + day.basal_kcal))),
    avg_steps: Math.round(average(days.map((day) => day.steps))),
    avg_exercise_minutes: Math.round(average(days.map((day) => day.exercise_minutes))),
    workout_count: days.reduce((sum, day) => sum + day.workouts.length, 0),
    weight_trend_kg: weightTrend,
    days,
  });
}));

export default health;
