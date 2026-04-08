/**
 * Plan routes — view meal plans.
 */

import { Hono } from "hono";
import { stmts } from "../db.ts";
import { dbGet } from "../db-utils.ts";
import { safeJsonParse, withErrorHandling } from "../http.ts";
import { authMiddleware, type AuthUser } from "./auth.ts";

type Env = { Variables: { user: AuthUser } };

interface PlanRow {
  id: string;
  household_id: string;
  week_start: string;
  label: string | null;
  strategy: string | null;
  status: string;
  plan_json: string;
  created_at: string;
}

const plans = new Hono<Env>();
plans.use("*", authMiddleware);

plans.get("/current", withErrorHandling("plans.current", async (c) => {
  const user = c.get("user");
  const row = dbGet(
    stmts.getCurrentPlan,
    "plans.current.getCurrentPlan",
    user.household_id,
  ) as PlanRow | null;

  if (!row) {
    return c.json({
      status: "no_plan",
      message: "No active meal plan for this week. The weekly cycle will generate one.",
    });
  }

  return c.json({
    plan_id: row.id,
    household_id: row.household_id,
    week_start: row.week_start,
    label: row.label,
    strategy: row.strategy,
    status: row.status,
    plan: safeJsonParse(row.plan_json, {} as Record<string, unknown>),
    created_at: row.created_at,
  });
}));

plans.get("/:id", withErrorHandling("plans.get", async (c) => {
  const user = c.get("user");
  const row = dbGet(
    stmts.getPlanById,
    "plans.get.getPlanById",
    c.req.param("id"),
    user.household_id,
  ) as PlanRow | null;

  if (!row) {
    return c.json({
      error: {
        code: "plan_not_found",
        message: "Plan not found",
      },
    }, 404);
  }

  return c.json({
    plan_id: row.id,
    household_id: row.household_id,
    week_start: row.week_start,
    label: row.label,
    strategy: row.strategy,
    status: row.status,
    plan: safeJsonParse(row.plan_json, {} as Record<string, unknown>),
    created_at: row.created_at,
  });
}));

export default plans;
