/**
 * E2E tests for workflow trigger/approval routes and admin backup endpoint.
 *
 * Covers:
 *   POST /api/workflows/trigger
 *   GET  /api/workflows/approvals
 *   POST /api/workflows/approvals/:id/decide
 *   POST /api/admin/backup
 *   WebSocket approval flow integration
 */

import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  startServer,
  stopServer,
  createHousehold,
  authFetch,
  anonFetch,
  getTestDataDir,
  connectWebSocket,
  type HouseholdInfo,
  type ServerHandle,
} from "./helpers.ts";

// ── Test state ───────────────────────────────────────────────────────

let server: ServerHandle;
let household: HouseholdInfo;
let aliceToken: string;
let bobToken: string;

// Second household for isolation tests
let otherHousehold: HouseholdInfo;
let eveToken: string;

// ── Setup / Teardown ─────────────────────────────────────────────────

beforeAll(async () => {
  server = await startServer();
  household = await createHousehold("Workflow Test Household", [
    { name: "Alice", email: `wf-alice-${Date.now()}@test.com`, role: "admin" },
    { name: "Bob", email: `wf-bob-${Date.now()}@test.com`, role: "member" },
  ]);
  aliceToken = household.members[0].token;
  bobToken = household.members[1].token;

  otherHousehold = await createHousehold("Other Workflow Household", [
    { name: "Eve", email: `wf-eve-${Date.now()}@test.com`, role: "admin" },
  ]);
  eveToken = otherHousehold.members[0].token;
});

afterAll(() => {
  stopServer();
});

// =====================================================================
// 1. POST /api/workflows/trigger
// =====================================================================

describe("POST /api/workflows/trigger", () => {
  test("Trigger weekly-cycle workflow returns run_id and status", async () => {
    const res = await authFetch("/api/workflows/trigger", aliceToken, {
      method: "POST",
      body: JSON.stringify({ workflow: "weekly-cycle" }),
    });

    expect(res.status).toBe(201);
    const body = await res.json() as any;
    expect(body.run_id).toBeTruthy();
    expect(body.workflow).toBe("weekly-cycle");
    expect(body.status).toBe("running");
    expect(body.triggered_by).toBe(household.members[0].user_id);
    expect(body.triggered_at).toBeTruthy();
  });

  test("Trigger midweek-check workflow returns run_id and status", async () => {
    const res = await authFetch("/api/workflows/trigger", aliceToken, {
      method: "POST",
      body: JSON.stringify({ workflow: "midweek-check" }),
    });

    expect(res.status).toBe(201);
    const body = await res.json() as any;
    expect(body.run_id).toBeTruthy();
    expect(body.workflow).toBe("midweek-check");
    expect(body.status).toBe("running");
  });

  test("Trigger calorie-estimate workflow returns run_id and status", async () => {
    const res = await authFetch("/api/workflows/trigger", aliceToken, {
      method: "POST",
      body: JSON.stringify({ workflow: "calorie-estimate" }),
    });

    expect(res.status).toBe(201);
    const body = await res.json() as any;
    expect(body.run_id).toBeTruthy();
    expect(body.workflow).toBe("calorie-estimate");
    expect(body.status).toBe("running");
  });

  test("Trigger unknown workflow name returns 400", async () => {
    const res = await authFetch("/api/workflows/trigger", aliceToken, {
      method: "POST",
      body: JSON.stringify({ workflow: "nonexistent-workflow" }),
    });

    expect(res.status).toBe(400);
    const body = await res.json() as any;
    expect(body.error).toBeTruthy();
  });

  test("Missing workflow field returns 400", async () => {
    const res = await authFetch("/api/workflows/trigger", aliceToken, {
      method: "POST",
      body: JSON.stringify({}),
    });

    expect(res.status).toBe(400);
    const body = await res.json() as any;
    expect(body.error).toBeTruthy();
  });

  test("Unauthenticated request returns 401", async () => {
    const res = await anonFetch("/api/workflows/trigger", {
      method: "POST",
      body: JSON.stringify({ workflow: "weekly-cycle" }),
    });

    expect(res.status).toBe(401);
  });

  test("Trigger with optional input passes through", async () => {
    const res = await authFetch("/api/workflows/trigger", aliceToken, {
      method: "POST",
      body: JSON.stringify({
        workflow: "weekly-cycle",
        input: { reason: "manual trigger from test" },
      }),
    });

    expect(res.status).toBe(201);
    const body = await res.json() as any;
    expect(body.run_id).toBeTruthy();
    expect(body.workflow).toBe("weekly-cycle");
  });
});

// =====================================================================
// 2. GET /api/workflows/approvals
// =====================================================================

describe("GET /api/workflows/approvals", () => {
  test("List approvals for household returns array (empty initially)", async () => {
    const res = await authFetch("/api/workflows/approvals", aliceToken);

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(Array.isArray(body.approvals)).toBe(true);
    expect(typeof body.count).toBe("number");
  });

  test("After requesting approval, it appears in the list", async () => {
    // Trigger a workflow first
    const triggerRes = await authFetch("/api/workflows/trigger", aliceToken, {
      method: "POST",
      body: JSON.stringify({ workflow: "weekly-cycle" }),
    });
    const { run_id } = await triggerRes.json() as any;

    // Inject an approval gate via the gateway module
    const gatewayMod = await import("../../server/gateway.ts");
    gatewayMod.requestApproval(
      run_id,
      "approval-test-1",
      { title: "Approve meal plan", summary: "Review the weekly meal plan" },
      household.household_id,
    );

    // Now list approvals
    const res = await authFetch("/api/workflows/approvals", aliceToken);
    expect(res.status).toBe(200);
    const body = await res.json() as any;

    const approval = body.approvals.find(
      (a: any) => a.approval_id === "approval-test-1",
    );
    expect(approval).toBeTruthy();
    expect(approval.run_id).toBe(run_id);
    expect(approval.workflow).toBe("weekly-cycle");
    expect(approval.title).toBe("Approve meal plan");
    expect(approval.summary).toBe("Review the weekly meal plan");
    expect(approval.requested_at).toBeTruthy();
  });

  test("Unauthenticated request returns 401", async () => {
    const res = await anonFetch("/api/workflows/approvals");
    expect(res.status).toBe(401);
  });

  test("Different household cannot see other household's approvals", async () => {
    // Trigger a workflow for Alice's household with an approval gate
    const triggerRes = await authFetch("/api/workflows/trigger", aliceToken, {
      method: "POST",
      body: JSON.stringify({ workflow: "midweek-check" }),
    });
    const { run_id } = await triggerRes.json() as any;

    const gatewayMod = await import("../../server/gateway.ts");
    gatewayMod.requestApproval(
      run_id,
      "approval-isolation-test",
      { title: "Alice household only", summary: "Should not be visible to Eve" },
      household.household_id,
    );

    // Eve should not see Alice's approvals
    const res = await authFetch("/api/workflows/approvals", eveToken);
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    const found = body.approvals.find(
      (a: any) => a.approval_id === "approval-isolation-test",
    );
    expect(found).toBeUndefined();
  });
});

// =====================================================================
// 3. POST /api/workflows/approvals/:id/decide
// =====================================================================

describe("POST /api/workflows/approvals/:id/decide", () => {
  test("Approve a pending approval returns success", async () => {
    // Set up a workflow with an approval gate
    const triggerRes = await authFetch("/api/workflows/trigger", aliceToken, {
      method: "POST",
      body: JSON.stringify({ workflow: "weekly-cycle" }),
    });
    const { run_id } = await triggerRes.json() as any;

    const gatewayMod = await import("../../server/gateway.ts");
    gatewayMod.requestApproval(
      run_id,
      "decide-approve-test",
      { title: "Approve checkout", summary: "Confirm grocery order" },
      household.household_id,
    );

    // Approve it
    const res = await authFetch("/api/workflows/approvals/decide-approve-test/decide", aliceToken, {
      method: "POST",
      body: JSON.stringify({ run_id, approved: true }),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.run_id).toBe(run_id);
    expect(body.approval_id).toBe("decide-approve-test");
    expect(body.approved).toBe(true);
    expect(body.decided_by).toBe(household.members[0].user_id);
    expect(body.decided_at).toBeTruthy();
  });

  test("Deny a pending approval returns success", async () => {
    const triggerRes = await authFetch("/api/workflows/trigger", aliceToken, {
      method: "POST",
      body: JSON.stringify({ workflow: "weekly-cycle" }),
    });
    const { run_id } = await triggerRes.json() as any;

    const gatewayMod = await import("../../server/gateway.ts");
    gatewayMod.requestApproval(
      run_id,
      "decide-deny-test",
      { title: "Deny checkout", summary: "Reject grocery order" },
      household.household_id,
    );

    const res = await authFetch("/api/workflows/approvals/decide-deny-test/decide", aliceToken, {
      method: "POST",
      body: JSON.stringify({ run_id, approved: false }),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.run_id).toBe(run_id);
    expect(body.approval_id).toBe("decide-deny-test");
    expect(body.approved).toBe(false);
  });

  test("Approve nonexistent approval returns 404", async () => {
    // Use a valid run_id but nonexistent approval_id
    const triggerRes = await authFetch("/api/workflows/trigger", aliceToken, {
      method: "POST",
      body: JSON.stringify({ workflow: "weekly-cycle" }),
    });
    const { run_id } = await triggerRes.json() as any;

    const res = await authFetch("/api/workflows/approvals/nonexistent-approval/decide", aliceToken, {
      method: "POST",
      body: JSON.stringify({ run_id, approved: true }),
    });

    expect(res.status).toBe(404);
    const body = await res.json() as any;
    expect(body.error).toBeTruthy();
  });

  test("Decide with nonexistent run_id returns 404", async () => {
    const res = await authFetch("/api/workflows/approvals/some-approval/decide", aliceToken, {
      method: "POST",
      body: JSON.stringify({ run_id: "run_nonexistent_12345", approved: true }),
    });

    expect(res.status).toBe(404);
    const body = await res.json() as any;
    expect(body.error).toBeTruthy();
  });

  test("Missing required fields (approved boolean) returns 400", async () => {
    const triggerRes = await authFetch("/api/workflows/trigger", aliceToken, {
      method: "POST",
      body: JSON.stringify({ workflow: "weekly-cycle" }),
    });
    const { run_id } = await triggerRes.json() as any;

    // Missing approved field
    const res = await authFetch("/api/workflows/approvals/some-id/decide", aliceToken, {
      method: "POST",
      body: JSON.stringify({ run_id }),
    });

    expect(res.status).toBe(400);
    const body = await res.json() as any;
    expect(body.error).toBeTruthy();
  });

  test("Missing run_id returns 400", async () => {
    const res = await authFetch("/api/workflows/approvals/some-id/decide", aliceToken, {
      method: "POST",
      body: JSON.stringify({ approved: true }),
    });

    expect(res.status).toBe(400);
    const body = await res.json() as any;
    expect(body.error).toBeTruthy();
  });

  test("Unauthenticated returns 401", async () => {
    const res = await anonFetch("/api/workflows/approvals/some-id/decide", {
      method: "POST",
      body: JSON.stringify({ run_id: "run_123", approved: true }),
    });

    expect(res.status).toBe(401);
  });

  test("Already decided approval returns 409", async () => {
    const triggerRes = await authFetch("/api/workflows/trigger", aliceToken, {
      method: "POST",
      body: JSON.stringify({ workflow: "weekly-cycle" }),
    });
    const { run_id } = await triggerRes.json() as any;

    const gatewayMod = await import("../../server/gateway.ts");
    gatewayMod.requestApproval(
      run_id,
      "decide-twice-test",
      { title: "Double decide", summary: "Attempt to decide twice" },
      household.household_id,
    );

    // First decision
    const res1 = await authFetch("/api/workflows/approvals/decide-twice-test/decide", aliceToken, {
      method: "POST",
      body: JSON.stringify({ run_id, approved: true }),
    });
    expect(res1.status).toBe(200);

    // Second decision on the same approval
    const res2 = await authFetch("/api/workflows/approvals/decide-twice-test/decide", aliceToken, {
      method: "POST",
      body: JSON.stringify({ run_id, approved: false }),
    });
    expect(res2.status).toBe(409);
    const body = await res2.json() as any;
    expect(body.error).toBeTruthy();
  });
});

// =====================================================================
// 4. POST /api/admin/backup
// =====================================================================

describe("POST /api/admin/backup", () => {
  test("Trigger backup returns success with backup info", async () => {
    const res = await authFetch("/api/admin/backup", aliceToken, {
      method: "POST",
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.backup_dir).toBeTruthy();
    expect(body.timestamp).toBeTruthy();
    expect(Array.isArray(body.files_copied)).toBe(true);
    // At least app.db and health.db should be copied
    expect(body.files_copied.length).toBeGreaterThanOrEqual(1);
    expect(body.files_copied).toContain("app.db");
  });

  test("Verify backup files exist on disk", async () => {
    const res = await authFetch("/api/admin/backup", aliceToken, {
      method: "POST",
    });
    const body = await res.json() as any;

    expect(existsSync(body.backup_dir)).toBe(true);
    for (const file of body.files_copied) {
      const filepath = join(body.backup_dir, file);
      expect(existsSync(filepath)).toBe(true);
    }
  });

  test("Non-admin member gets 403", async () => {
    const res = await authFetch("/api/admin/backup", bobToken, {
      method: "POST",
    });

    expect(res.status).toBe(403);
    const body = await res.json() as any;
    expect(body.error).toBeTruthy();
  });

  test("Unauthenticated returns 401", async () => {
    const res = await anonFetch("/api/admin/backup", {
      method: "POST",
    });

    expect(res.status).toBe(401);
  });
});

// =====================================================================
// 5. WebSocket approval flow integration
// =====================================================================

describe("WebSocket workflow and approval events", () => {
  test("Trigger workflow via REST, WebSocket receives workflow.started event", async () => {
    const client = await connectWebSocket(aliceToken);
    try {
      // Small delay for connection to stabilize
      await new Promise((r) => setTimeout(r, 100));

      // Trigger workflow via REST
      const res = await authFetch("/api/workflows/trigger", aliceToken, {
        method: "POST",
        body: JSON.stringify({ workflow: "weekly-cycle" }),
      });
      expect(res.status).toBe(201);
      const { run_id } = await res.json() as any;

      // WebSocket should receive workflow.started
      const started = await client.waitForMessage(
        (m: any) => m.type === "workflow.started" && m.run_id === run_id,
        3000,
      ) as any;
      expect(started.type).toBe("workflow.started");
      expect(started.run_id).toBe(run_id);
      expect(started.workflow).toBe("weekly-cycle");
      expect(started.started_at).toBeTruthy();
    } finally {
      client.close();
    }
  });

  test("When workflow hits approval gate, WebSocket receives approval.requested event", async () => {
    const client = await connectWebSocket(aliceToken);
    try {
      await new Promise((r) => setTimeout(r, 100));

      // Trigger workflow
      const res = await authFetch("/api/workflows/trigger", aliceToken, {
        method: "POST",
        body: JSON.stringify({ workflow: "weekly-cycle" }),
      });
      const { run_id } = await res.json() as any;

      // Inject approval gate via gateway
      const gatewayMod = await import("../../server/gateway.ts");
      const plans = [{
        plan_id: "plan-42", label: "Late shifts", strategy: "low_effort" as const,
        estimated_cost: 49, estimated_prep_hours: 1, calorie_adherence_p1: 0.97, meals: [],
      }];
      gatewayMod.requestApproval(
        run_id,
        "ws-approval-requested-test",
        { title: "Plan review", summary: "Review the meal plan before ordering", plans },
        household.household_id,
      );

      // WebSocket should receive approval.requested
      const requested = await client.waitForMessage(
        (m: any) => m.type === "approval.requested" && m.approval_id === "ws-approval-requested-test",
        3000,
      ) as any;
      expect(requested.type).toBe("approval.requested");
      expect(requested.run_id).toBe(run_id);
      expect(requested.approval_id).toBe("ws-approval-requested-test");
      expect(requested.plans).toEqual(plans);
      const retry = await authFetch("/api/workflows/approvals", aliceToken);
      const pending = await retry.json() as any;
      expect(pending.approvals.find((a: any) =>
        a.run_id === run_id && a.approval_id === requested.approval_id
      )?.plans).toEqual(plans);
      expect(requested.title).toBe("Plan review");
      expect(requested.summary).toBe("Review the meal plan before ordering");
    } finally {
      client.close();
    }
  });

  test("Submit approval via REST, WebSocket receives approval.resolved event", async () => {
    const client = await connectWebSocket(aliceToken);
    try {
      await new Promise((r) => setTimeout(r, 100));

      // Set up workflow with approval gate
      const res = await authFetch("/api/workflows/trigger", aliceToken, {
        method: "POST",
        body: JSON.stringify({ workflow: "weekly-cycle" }),
      });
      const { run_id } = await res.json() as any;

      const gatewayMod = await import("../../server/gateway.ts");
      gatewayMod.requestApproval(
        run_id,
        "ws-approval-resolve-test",
        { title: "Checkout confirm", summary: "Confirm grocery checkout" },
        household.household_id,
      );

      // Drain the approval.requested message
      await client.waitForMessage(
        (m: any) => m.type === "approval.requested" && m.approval_id === "ws-approval-resolve-test",
        3000,
      );

      // Approve via REST — this does NOT broadcast approval.resolved (the REST route
      // only records the decision on the WorkflowRun). The WS approval.resolved
      // event is sent through the WS approval.respond path.
      // Instead, let's resolve via WebSocket to test the full flow.
      client.ws.send(JSON.stringify({
        type: "approval.respond",
        run_id,
        approval_id: "ws-approval-resolve-test",
        approved: true,
      }));

      const resolved = await client.waitForMessage(
        (m: any) => m.type === "approval.resolved" && m.approval_id === "ws-approval-resolve-test",
        3000,
      ) as any;
      expect(resolved.type).toBe("approval.resolved");
      expect(resolved.run_id).toBe(run_id);
      expect(resolved.approval_id).toBe("ws-approval-resolve-test");
      expect(resolved.approved).toBe(true);
    } finally {
      client.close();
    }
  });

  test("Both household members receive approval events", async () => {
    const alice = await connectWebSocket(aliceToken);
    const bob = await connectWebSocket(bobToken);
    try {
      await new Promise((r) => setTimeout(r, 100));

      // Trigger workflow
      const res = await authFetch("/api/workflows/trigger", aliceToken, {
        method: "POST",
        body: JSON.stringify({ workflow: "weekly-cycle" }),
      });
      const { run_id } = await res.json() as any;

      // Both should get workflow.started
      const aliceStarted = await alice.waitForMessage(
        (m: any) => m.type === "workflow.started" && m.run_id === run_id,
        3000,
      ) as any;
      const bobStarted = await bob.waitForMessage(
        (m: any) => m.type === "workflow.started" && m.run_id === run_id,
        3000,
      ) as any;
      expect(aliceStarted.run_id).toBe(run_id);
      expect(bobStarted.run_id).toBe(run_id);

      // Inject approval gate
      const gatewayMod = await import("../../server/gateway.ts");
      gatewayMod.requestApproval(
        run_id,
        "ws-both-members-test",
        { title: "Both see this", summary: "Household-wide approval" },
        household.household_id,
      );

      // Both should get approval.requested
      const aliceRequested = await alice.waitForMessage(
        (m: any) => m.type === "approval.requested" && m.approval_id === "ws-both-members-test",
        3000,
      ) as any;
      const bobRequested = await bob.waitForMessage(
        (m: any) => m.type === "approval.requested" && m.approval_id === "ws-both-members-test",
        3000,
      ) as any;
      expect(aliceRequested.approval_id).toBe("ws-both-members-test");
      expect(bobRequested.approval_id).toBe("ws-both-members-test");

      // Alice resolves via WS
      alice.ws.send(JSON.stringify({
        type: "approval.respond",
        run_id,
        approval_id: "ws-both-members-test",
        approved: true,
      }));

      // Both should get approval.resolved
      const aliceResolved = await alice.waitForMessage(
        (m: any) => m.type === "approval.resolved" && m.approval_id === "ws-both-members-test",
        3000,
      ) as any;
      const bobResolved = await bob.waitForMessage(
        (m: any) => m.type === "approval.resolved" && m.approval_id === "ws-both-members-test",
        3000,
      ) as any;
      expect(aliceResolved.approved).toBe(true);
      expect(bobResolved.approved).toBe(true);
    } finally {
      alice.close();
      bob.close();
    }
  });
});
