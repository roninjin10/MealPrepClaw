/**
 * Preferences routes — view and update household-level preferences.
 */

import { Hono } from "hono";
import { z } from "zod";
import { stmts } from "../db.ts";
import { dbGet, dbRun } from "../db-utils.ts";
import { parseJsonBody, safeJsonParse, withErrorHandling } from "../http.ts";
import { authMiddleware, type AuthUser } from "./auth.ts";

type Env = { Variables: { user: AuthUser } };

interface PreferencesRow {
  household_id: string;
  hard_constraints: string;
  soft_preferences: string;
  convenience_mix: string;
  autonomy_mode: string;
  updated_at: string;
}

const preferences = new Hono<Env>();
preferences.use("*", authMiddleware);

const updatePreferencesSchema = z.object({
  hard_constraints: z.object({
    allergies: z.array(z.string()).optional(),
    forbidden_foods: z.array(z.string()).optional(),
    max_weekly_budget: z.number().positive().optional(),
    delivery_day: z.string().optional(),
    delivery_window_preferences: z.array(z.string()).optional(),
  }).optional(),
  soft_preferences: z.object({
    cuisines: z.record(z.string(), z.number()).optional(),
    proteins: z.record(z.string(), z.number()).optional(),
    spice_tolerance: z.enum(["none", "mild", "medium", "hot"]).optional(),
    vegetable_bias: z.number().min(0).max(1).optional(),
    boredom_tolerance: z.number().min(0).max(1).optional(),
  }).optional(),
  convenience_mix: z.object({
    batch_cook_dinners: z.object({ min: z.number(), max: z.number() }).optional(),
    ready_to_eat_meals: z.object({ min: z.number(), max: z.number() }).optional(),
    ready_to_heat_meals: z.object({ min: z.number(), max: z.number() }).optional(),
    no_prep_snacks_daily: z.boolean().optional(),
  }).optional(),
  autonomy_mode: z.enum(["suggest", "approve_checkout", "autopilot"]).optional(),
});

function getPreferences(householdId: string): PreferencesRow | null {
  return dbGet(stmts.getPreferences, "preferences.getPreferences", householdId) as PreferencesRow | null;
}

preferences.get("/", withErrorHandling<Env>("preferences.get", async (c) => {
  const user = c.get("user");
  const row = getPreferences(user.household_id);

  if (!row) {
    return c.json({
      household_id: user.household_id,
      preferences: null,
      message: "No preferences set yet. Update preferences to configure meal planning.",
    });
  }

  return c.json({
    household_id: user.household_id,
    hard_constraints: safeJsonParse(row.hard_constraints, {} as Record<string, unknown>),
    soft_preferences: safeJsonParse(row.soft_preferences, {} as Record<string, unknown>),
    convenience_mix: safeJsonParse(row.convenience_mix, {} as Record<string, unknown>),
    autonomy_mode: row.autonomy_mode,
    updated_at: row.updated_at,
  });
}));

preferences.put("/", withErrorHandling<Env>("preferences.update", async (c) => {
  const user = c.get("user");
  const updates = await parseJsonBody(c, updatePreferencesSchema);
  const existing = getPreferences(user.household_id);

  const currentHard = safeJsonParse(existing?.hard_constraints, {} as Record<string, unknown>);
  const currentSoft = safeJsonParse(existing?.soft_preferences, {} as Record<string, unknown>);
  const currentConvenience = safeJsonParse(existing?.convenience_mix, {} as Record<string, unknown>);

  const mergedHard = updates.hard_constraints
    ? { ...currentHard, ...updates.hard_constraints }
    : currentHard;
  const mergedSoft = updates.soft_preferences
    ? { ...currentSoft, ...updates.soft_preferences }
    : currentSoft;
  const mergedConvenience = updates.convenience_mix
    ? { ...currentConvenience, ...updates.convenience_mix }
    : currentConvenience;

  dbRun(
    stmts.upsertPreferences,
    "preferences.update.upsertPreferences",
    user.household_id,
    JSON.stringify(mergedHard),
    JSON.stringify(mergedSoft),
    JSON.stringify(mergedConvenience),
    updates.autonomy_mode ?? existing?.autonomy_mode ?? "approve_checkout",
  );

  return c.json({
    status: "updated",
    household_id: user.household_id,
  });
}));

export default preferences;
