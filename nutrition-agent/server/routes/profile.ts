/**
 * Profile routes — onboarding + profile management.
 */

import { Hono } from "hono";
import { z } from "zod";
import { stmts } from "../db.ts";
import { dbGet, dbRun } from "../db-utils.ts";
import { parseJsonBody, safeJsonParse, withErrorHandling } from "../http.ts";
import { authMiddleware, type AuthUser } from "./auth.ts";

type Env = { Variables: { user: AuthUser } };

interface ProfileRow {
  user_id: string;
  calorie_goal: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
  activity_level: string | null;
  cooking_style: string | null;
  dietary_notes: string | null;
  budget_weekly: number | null;
  goals_json: string | null;
  updated_at: string;
  user_name: string;
  email: string | null;
  household_id: string;
}

type ProfileValues = {
  calorie_goal?: number | null;
  protein_g?: number | null;
  carbs_g?: number | null;
  fat_g?: number | null;
  activity_level?: string | null;
  cooking_style?: string | null;
  dietary_notes?: string | null;
  budget_weekly?: number | null;
  goals_json?: string | null;
};

const profile = new Hono<Env>();
profile.use("*", authMiddleware);

const createProfileSchema = z.object({
  calorie_goal: z.number().positive().optional(),
  protein_g: z.number().nonnegative().optional(),
  carbs_g: z.number().nonnegative().optional(),
  fat_g: z.number().nonnegative().optional(),
  activity_level: z.enum(["sedentary", "light", "moderate", "active", "very_active"]).optional(),
  cooking_style: z.enum(["low_effort", "balanced", "healthiest"]).optional(),
  dietary_notes: z.string().max(1_000).optional(),
  budget_weekly: z.number().positive().optional(),
  goals: z.record(z.string(), z.unknown()).optional(),
});

const cookingStyleSchema = z.object({
  cooking_style: z.enum(["low_effort", "balanced", "healthiest"]),
});

const goalsSchema = z.object({
  goals: z.record(z.string(), z.unknown()),
});

const budgetSchema = z.object({
  budget_weekly: z.number().positive(),
});

const preferencesUpdateSchema = z.object({
  activity_level: z.enum(["sedentary", "light", "moderate", "active", "very_active"]).optional(),
  calorie_goal: z.number().positive().optional(),
  protein_g: z.number().nonnegative().optional(),
  carbs_g: z.number().nonnegative().optional(),
  fat_g: z.number().nonnegative().optional(),
  dietary_notes: z.string().max(1_000).optional(),
});

function getProfile(userId: string): ProfileRow | null {
  return dbGet(stmts.getProfile, "profile.getProfile", userId) as ProfileRow | null;
}

function upsertProfile(userId: string, existing: ProfileRow | null, overrides: ProfileValues): void {
  dbRun(
    stmts.upsertProfile,
    "profile.upsertProfile",
    userId,
    overrides.calorie_goal ?? existing?.calorie_goal ?? null,
    overrides.protein_g ?? existing?.protein_g ?? null,
    overrides.carbs_g ?? existing?.carbs_g ?? null,
    overrides.fat_g ?? existing?.fat_g ?? null,
    overrides.activity_level ?? existing?.activity_level ?? "moderate",
    overrides.cooking_style ?? existing?.cooking_style ?? "balanced",
    overrides.dietary_notes ?? existing?.dietary_notes ?? null,
    overrides.budget_weekly ?? existing?.budget_weekly ?? null,
    overrides.goals_json ?? existing?.goals_json ?? "{}",
  );
}

profile.post("/", withErrorHandling<Env>("profile.create", async (c) => {
  const user = c.get("user");
  const data = await parseJsonBody(c, createProfileSchema);

  upsertProfile(user.user_id, getProfile(user.user_id), {
    calorie_goal: data.calorie_goal ?? null,
    protein_g: data.protein_g ?? null,
    carbs_g: data.carbs_g ?? null,
    fat_g: data.fat_g ?? null,
    activity_level: data.activity_level ?? "moderate",
    cooking_style: data.cooking_style ?? "balanced",
    dietary_notes: data.dietary_notes ?? null,
    budget_weekly: data.budget_weekly ?? null,
    goals_json: JSON.stringify(data.goals ?? {}),
  });

  return c.json({ status: "saved", user_id: user.user_id });
}));

profile.get("/", withErrorHandling<Env>("profile.get", async (c) => {
  const user = c.get("user");
  const row = getProfile(user.user_id);

  if (!row) {
    return c.json({
      user_id: user.user_id,
      user_name: user.user_name,
      household_id: user.household_id,
      profile: null,
      message: "No profile yet. Complete onboarding to set up your profile.",
    });
  }

  return c.json({
    user_id: user.user_id,
    user_name: row.user_name,
    email: row.email,
    household_id: row.household_id,
    profile: {
      calorie_goal: row.calorie_goal,
      protein_g: row.protein_g,
      carbs_g: row.carbs_g,
      fat_g: row.fat_g,
      activity_level: row.activity_level,
      cooking_style: row.cooking_style,
      dietary_notes: row.dietary_notes,
      budget_weekly: row.budget_weekly,
      goals: safeJsonParse(row.goals_json, {} as Record<string, unknown>),
      updated_at: row.updated_at,
    },
  });
}));

profile.put("/preferences", withErrorHandling<Env>("profile.updatePreferences", async (c) => {
  const user = c.get("user");
  const data = await parseJsonBody(c, preferencesUpdateSchema);
  const existing = getProfile(user.user_id);

  upsertProfile(user.user_id, existing, {
    calorie_goal: data.calorie_goal,
    protein_g: data.protein_g,
    carbs_g: data.carbs_g,
    fat_g: data.fat_g,
    activity_level: data.activity_level,
    dietary_notes: data.dietary_notes,
  });

  return c.json({ status: "updated", user_id: user.user_id });
}));

profile.put("/cooking-style", withErrorHandling<Env>("profile.updateCookingStyle", async (c) => {
  const user = c.get("user");
  const data = await parseJsonBody(c, cookingStyleSchema);

  upsertProfile(user.user_id, getProfile(user.user_id), {
    cooking_style: data.cooking_style,
  });

  return c.json({ status: "updated", cooking_style: data.cooking_style });
}));

profile.put("/goals", withErrorHandling<Env>("profile.updateGoals", async (c) => {
  const user = c.get("user");
  const data = await parseJsonBody(c, goalsSchema);

  upsertProfile(user.user_id, getProfile(user.user_id), {
    goals_json: JSON.stringify(data.goals),
  });

  return c.json({ status: "updated", goals: data.goals });
}));

profile.put("/budget", withErrorHandling<Env>("profile.updateBudget", async (c) => {
  const user = c.get("user");
  const data = await parseJsonBody(c, budgetSchema);

  upsertProfile(user.user_id, getProfile(user.user_id), {
    budget_weekly: data.budget_weekly,
  });

  return c.json({ status: "updated", budget_weekly: data.budget_weekly });
}));

export default profile;
