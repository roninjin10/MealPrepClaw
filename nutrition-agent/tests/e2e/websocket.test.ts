/**
 * E2E WebSocket gateway tests.
 *
 * Tests real WebSocket connections to the running server:
 * - Auth validation on upgrade
 * - Snapshot on connect
 * - Multi-client household broadcast
 * - Status / ping messages
 * - Clean disconnect
 */

import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import {
  startServer,
  stopServer,
  getServer,
  createHousehold,
  connectWebSocket,
  type HouseholdInfo,
  type ServerHandle,
} from "./helpers.ts";

// ── Test state ───────────────────────────────────────────────────────

let server: ServerHandle;
let household: HouseholdInfo;
let aliceToken: string;
let bobToken: string;

// ── Setup / Teardown ─────────────────────────────────────────────────

beforeAll(async () => {
  server = await startServer();
  household = await createHousehold("WS Test Household", [
    { name: "Alice", email: `ws-alice-${Date.now()}@test.com`, role: "admin" },
    { name: "Bob", email: `ws-bob-${Date.now()}@test.com`, role: "member" },
  ]);
  aliceToken = household.members[0].token;
  bobToken = household.members[1].token;
});

afterAll(() => {
  stopServer();
});

// =====================================================================
// 1. Connection with valid token
// =====================================================================

describe("WebSocket connection", () => {
  test("Connect with valid token receives snapshot", async () => {
    const client = await connectWebSocket(aliceToken);
    try {
      const connMsg = client.messages.find(
        (m: any) => m.type === "connected",
      ) as any;

      expect(connMsg).toBeTruthy();
      expect(connMsg.type).toBe("connected");
      expect(connMsg.user_id).toBe(household.members[0].user_id);
      expect(connMsg.household_id).toBe(household.household_id);
      expect(connMsg.server_time).toBeTruthy();
      expect(connMsg.subscription).toBeTruthy();
      expect(connMsg.subscription.status).toBe("trial");
    } finally {
      client.close();
    }
  });

  test("Connect with invalid token is rejected", async () => {
    const wsUrl = `${server.wsUrl}?token=bad-token-123`;

    // Use HTTP fetch to check the upgrade rejection
    const res = await fetch(wsUrl.replace("ws://", "http://"), {
      headers: { Upgrade: "websocket" },
    });
    expect(res.status).toBe(401);
    const text = await res.text();
    expect(text).toContain("Invalid");
  });

  test("Connect with no token is rejected", async () => {
    const wsUrl = server.wsUrl; // no token query param

    const res = await fetch(wsUrl.replace("ws://", "http://"), {
      headers: { Upgrade: "websocket" },
    });
    expect(res.status).toBe(401);
    const text = await res.text();
    expect(text).toContain("auth token");
  });
});

// =====================================================================
// 2. Message handling
// =====================================================================

describe("WebSocket messaging", () => {
  test("Ping returns pong", async () => {
    const client = await connectWebSocket(aliceToken);
    try {
      client.ws.send(JSON.stringify({ type: "ping" }));
      const pong = await client.waitForMessage(
        (m: any) => m.type === "pong",
        3000,
      ) as any;
      expect(pong.type).toBe("pong");
      expect(pong.timestamp).toBeTruthy();
    } finally {
      client.close();
    }
  });

  test("Status request returns active runs and clients", async () => {
    const client = await connectWebSocket(aliceToken);
    try {
      client.ws.send(JSON.stringify({ type: "status" }));
      const status = await client.waitForMessage(
        (m: any) => m.type === "status",
        3000,
      ) as any;

      expect(status.type).toBe("status");
      expect(Array.isArray(status.active_runs)).toBe(true);
      expect(Array.isArray(status.connected_clients)).toBe(true);
      // At least Alice is connected
      expect(status.connected_clients.length).toBeGreaterThanOrEqual(1);
      const aliceClient = status.connected_clients.find(
        (c: any) => c.user_id === household.members[0].user_id,
      );
      expect(aliceClient).toBeTruthy();
    } finally {
      client.close();
    }
  });

  test("Unknown message type returns error", async () => {
    const client = await connectWebSocket(aliceToken);
    try {
      client.ws.send(JSON.stringify({ type: "nonexistent_type" }));
      const err = await client.waitForMessage(
        (m: any) => m.type === "error",
        3000,
      ) as any;
      expect(err.type).toBe("error");
      expect(err.message).toContain("Unknown message type");
    } finally {
      client.close();
    }
  });
});

// =====================================================================
// 3. Two household members see shared events
// =====================================================================

describe("Household broadcast", () => {
  test("Both members receive workflow trigger event", async () => {
    const alice = await connectWebSocket(aliceToken);
    const bob = await connectWebSocket(bobToken);

    try {
      // Alice triggers a workflow
      alice.ws.send(
        JSON.stringify({
          type: "workflow.trigger",
          workflow: "test-workflow",
          input: { reason: "e2e test" },
        }),
      );

      // Alice should get the triggered confirmation
      const aliceTriggered = await alice.waitForMessage(
        (m: any) => m.type === "workflow.triggered",
        3000,
      ) as any;
      expect(aliceTriggered.workflow).toBe("test-workflow");
      expect(aliceTriggered.run_id).toBeTruthy();

      // Bob should also get the workflow.started broadcast
      const bobStarted = await bob.waitForMessage(
        (m: any) => m.type === "workflow.started",
        3000,
      ) as any;
      expect(bobStarted.run_id).toBe(aliceTriggered.run_id);
      expect(bobStarted.workflow).toBe("test-workflow");
    } finally {
      alice.close();
      bob.close();
    }
  });
});

// =====================================================================
// 4. Clean disconnect
// =====================================================================

describe("WebSocket disconnect", () => {
  test("Client disconnects cleanly and is removed from client list", async () => {
    // Connect Alice, then disconnect
    const client = await connectWebSocket(aliceToken);
    client.close();

    // Small delay for the close handler to fire
    await new Promise((r) => setTimeout(r, 200));

    // Connect Bob and check status
    const client2 = await connectWebSocket(bobToken);
    try {
      client2.ws.send(JSON.stringify({ type: "status" }));
      const status = await client2.waitForMessage(
        (m: any) => m.type === "status",
        3000,
      ) as any;

      // The disconnected Alice should not appear in connected clients
      // (Only Bob should be there)
      const aliceClients = status.connected_clients.filter(
        (c: any) => c.user_id === household.members[0].user_id,
      );
      expect(aliceClients.length).toBe(0);
    } finally {
      client2.close();
    }
  });
});
