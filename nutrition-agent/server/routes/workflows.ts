/**
 * Workflow & Approval routes — REST API for iOS app to interact with
 * smithers workflows without requiring a WebSocket connection.
 *
 * Routes:
 *   POST /api/workflows/trigger         — manually trigger a workflow
 *   GET  /api/approvals                  — list pending approval gates
 *   POST /api/approvals/:id/decide       — submit an approval decision
 */

import { Hono } from "hono";
import { z } from "zod";
import type { AuthUser } from "./auth.ts";
import { authMiddleware } from "./auth.ts";
import { ApiError, parseJsonBody, withErrorHandling } from "../http.ts";
import {
  getActiveRuns,
  triggerWorkflow,
  type ApprovalRequest,
} from "../gateway.ts";

type Env = {
  Variables: {
    user: AuthUser;
  };
};

const workflows = new Hono<Env>();

// All routes require auth
workflows.use("*", authMiddleware);

// ── POST /trigger — manually trigger a workflow ─────────────────────

const triggerSchema = z.object({
  workflow: z.enum(["weekly-cycle", "midweek-check", "calorie-estimate"]),
  input: z.record(z.string(), z.unknown()).optional().default({}),
});

workflows.post(
  "/trigger",
  withErrorHandling<Env>("workflows.trigger", async (c) => {
    const user = c.get("user");
    const { workflow, input } = await parseJsonBody(c, triggerSchema);

    const runId = triggerWorkflow(
      workflow,
      { ...input, household_id: user.household_id },
      user.household_id,
    );

    return c.json({
      run_id: runId,
      workflow,
      status: "running",
      triggered_by: user.user_id,
      triggered_at: new Date().toISOString(),
    }, 201);
  }),
);

// ── GET /approvals — list pending approval gates ────────────────────

workflows.get(
  "/approvals",
  withErrorHandling<Env>("workflows.approvals.list", async (c) => {
    const user = c.get("user");
    const runs = getActiveRuns();

    const pending: Array<ApprovalRequest & {
      run_id: string;
      workflow: string;
      approval_id: string;
      requested_at: string;
    }> = [];

    for (const run of runs) {
      // Only return approvals for the user's household.
      // The run input includes household_id when triggered via cron or REST.
      const runHousehold = run.input?.household_id as string | undefined;
      if (runHousehold !== user.household_id) {
        continue;
      }

      for (const [approvalId, approval] of run.approvals.entries()) {
        if (!approval.response) {
          pending.push({
            run_id: run.id,
            workflow: run.workflow,
            approval_id: approvalId,
            title: approval.request.title,
            summary: approval.request.summary,
            plans: approval.request.plans,
            order: approval.request.order,
            requested_at: run.startedAt.toISOString(),
          });
        }
      }
    }

    return c.json({ approvals: pending, count: pending.length });
  }),
);

// ── POST /approvals/:id/decide — submit approval decision ──────────

const decideSchema = z.object({
  run_id: z.string().min(1),
  approved: z.boolean(),
  data: z.record(z.string(), z.unknown()).optional().default({}),
});

workflows.post(
  "/approvals/:id/decide",
  withErrorHandling<Env>("workflows.approvals.decide", async (c) => {
    const user = c.get("user");
    const approvalId = c.req.param("id") ?? "";
    const { run_id, approved, data } = await parseJsonBody(c, decideSchema);

    const runs = getActiveRuns();
    const run = runs.find((r) => r.id === run_id);

    if (!run) {
      throw new ApiError(404, "run_not_found", `Workflow run "${run_id}" not found or already completed`);
    }

    // Verify household ownership
    const runHousehold = run.input?.household_id as string | undefined;
    if (runHousehold && runHousehold !== user.household_id) {
      throw new ApiError(403, "forbidden", "This workflow run does not belong to your household");
    }

    const approval = run.approvals.get(approvalId);
    if (!approval) {
      throw new ApiError(404, "approval_not_found", `Approval gate "${approvalId}" not found in run "${run_id}"`);
    }

    if (approval.response) {
      throw new ApiError(409, "already_decided", `Approval gate "${approvalId}" has already been resolved`);
    }

    // Record the decision
    approval.response = { approved, data };
    if (run.status === "waiting_approval") {
      // WorkflowRun.status is mutable within the active runs map
      (run as { status: string }).status = "running";
    }

    return c.json({
      run_id,
      approval_id: approvalId,
      approved,
      decided_by: user.user_id,
      decided_at: new Date().toISOString(),
    });
  }),
);

export default workflows;
