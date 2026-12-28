/**
 * Smithers Gateway integration.
 *
 * Provides a WebSocket server on /ws for the iPhone app to:
 * - Receive approval requests (plan selection, checkout confirmation)
 * - Send approval decisions back
 * - Get live workflow status updates
 */

import type { Server, ServerWebSocket } from "bun";
import type { WeeklyMealPlan } from "../schemas/meal-plan.ts";
import type { GroceryOrder } from "../schemas/grocery-order.ts";
import { dbGet } from "./db-utils.ts";
import { getSubscriptionStatus, stmts, type SubscriptionStatus } from "./db.ts";
import {
  countHouseholdConnections,
  hashToken,
  WS_MAX_CONNECTIONS,
  WS_MAX_CONNECTIONS_PER_HOUSEHOLD,
  WS_MAX_MESSAGE_SIZE,
} from "./middleware/security.ts";

interface GatewayClient {
  id: string;
  ws: ServerWebSocket<ClientData>;
  userId: string;
  householdId: string;
  connectedAt: Date;
}

interface ClientData {
  userId: string;
  householdId: string;
}

export interface ApprovalRequest {
  title: string;
  summary: string;
  plans?: Pick<WeeklyMealPlan, "plan_id" | "label" | "strategy" | "estimated_cost" | "estimated_prep_hours" | "calorie_adherence_p1" | "meals">[];
  order?: Pick<GroceryOrder, "order_id" | "items" | "estimated_total">;
}

export interface WorkflowRun {
  id: string;
  workflow: string;
  status: "running" | "waiting_approval" | "completed" | "failed";
  startedAt: Date;
  input: Record<string, unknown>;
  approvals: Map<string, {
    request: ApprovalRequest;
    response?: { approved: boolean; data: unknown };
  }>;
}

interface IncomingMessage {
  type: string;
  [key: string]: unknown;
}

const clients = new Map<string, GatewayClient>();
const activeRuns = new Map<string, WorkflowRun>();

function authenticateToken(token: string): { userId: string; householdId: string } | null {
  const row = dbGet(
    stmts.getTokenInfo,
    "gateway.authenticateToken",
    hashToken(token),
  ) as {
    user_id: string;
    household_id: string;
    expires_at: string;
  } | null;

  if (!row) return null;
  if (new Date(`${row.expires_at}Z`) < new Date()) return null;

  return { userId: row.user_id, householdId: row.household_id };
}

function removeClient(clientId: string): void {
  const client = clients.get(clientId);
  if (!client) return;

  clients.delete(clientId);
  console.log(`[gateway] Client disconnected: ${client.userId}`);
}

function findClientId(ws: ServerWebSocket<ClientData>): string | null {
  for (const [clientId, client] of clients) {
    if (client.ws === ws) {
      return clientId;
    }
  }

  return null;
}

function safeSend(client: GatewayClient, message: unknown): void {
  try {
    client.ws.send(JSON.stringify(message));
  } catch (error) {
    console.error(`[gateway] Failed to send message to ${client.userId}:`, error);
    removeClient(client.id);
  }
}

function broadcastToHousehold(householdId: string, message: unknown): void {
  for (const client of clients.values()) {
    if (client.householdId === householdId) {
      safeSend(client, message);
    }
  }
}

export function broadcastSubscriptionChange(householdId: string, status: SubscriptionStatus): void {
  broadcastToHousehold(householdId, {
    type: "subscription.status_changed",
    subscription: status,
    timestamp: new Date().toISOString(),
  });
  console.log(`[gateway] Subscription status changed for household ${householdId}: ${status.status}`);
}

export function triggerWorkflow(
  workflow: string,
  input: Record<string, unknown> = {},
  householdId?: string,
): string {
  const runId = `run_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const run: WorkflowRun = {
    id: runId,
    workflow,
    status: "running",
    startedAt: new Date(),
    input: householdId ? { ...input, household_id: householdId } : input,
    approvals: new Map(),
  };

  activeRuns.set(runId, run);
  console.log(`[gateway] Triggered workflow "${workflow}" (run: ${runId})`);

  if (householdId) {
    broadcastToHousehold(householdId, {
      type: "workflow.started",
      run_id: runId,
      workflow,
      started_at: run.startedAt.toISOString(),
    });
  }

  return runId;
}

export function requestApproval(
  runId: string,
  approvalId: string,
  request: ApprovalRequest,
  householdId: string,
): void {
  const run = activeRuns.get(runId);
  if (!run || run.input.household_id !== householdId) return;
  run.status = "waiting_approval";
  run.approvals.set(approvalId, { request });

  broadcastToHousehold(householdId, {
    type: "approval.requested",
    run_id: runId,
    approval_id: approvalId,
    title: request.title,
    summary: request.summary,
    plans: request.plans,
    order: request.order,
  });

  console.log(`[gateway] Approval requested: "${request.title}" (run: ${runId}, approval: ${approvalId})`);
}

export function completeWorkflow(runId: string, householdId?: string): void {
  const run = activeRuns.get(runId);
  if (run) {
    run.status = "completed";
  }

  if (householdId) {
    broadcastToHousehold(householdId, {
      type: "workflow.completed",
      run_id: runId,
    });
  }

  console.log(`[gateway] Workflow completed (run: ${runId})`);
}

export function getActiveRuns(): WorkflowRun[] {
  return Array.from(activeRuns.values()).filter((run) => run.status !== "completed" && run.status !== "failed");
}

export function getGatewayStats(): {
  connected_clients: { current: number };
  active_workflows: {
    count: number;
    runs: Array<{
      run_id: string;
      workflow: string;
      status: WorkflowRun["status"];
      started_at: string;
      pending_approvals: number;
    }>;
  };
  websocket_limits: {
    max_connections: number;
    max_connections_per_household: number;
    max_message_bytes: number;
  };
} {
  const runs = getActiveRuns();
  return {
    connected_clients: {
      current: clients.size,
    },
    active_workflows: {
      count: runs.length,
      runs: runs.map((run) => ({
        run_id: run.id,
        workflow: run.workflow,
        status: run.status,
        started_at: run.startedAt.toISOString(),
        pending_approvals: Array.from(run.approvals.values()).filter((approval) => !approval.response).length,
      })),
    },
    websocket_limits: {
      max_connections: WS_MAX_CONNECTIONS,
      max_connections_per_household: WS_MAX_CONNECTIONS_PER_HOUSEHOLD,
      max_message_bytes: WS_MAX_MESSAGE_SIZE,
    },
  };
}

export function closeAllGatewayConnections(reason = "Server shutting down"): void {
  for (const client of clients.values()) {
    try {
      client.ws.close(1001, reason);
    } catch (error) {
      console.error(`[gateway] Failed to close socket for ${client.userId}:`, error);
    }
  }

  clients.clear();
}

function handleMessage(ws: ServerWebSocket<ClientData>, raw: string | Buffer): void {
  try {
    const messageText = typeof raw === "string" ? raw : raw.toString();
    if (messageText.length > WS_MAX_MESSAGE_SIZE) {
      ws.send(JSON.stringify({ type: "error", message: "Message too large" }));
      return;
    }

    const message = JSON.parse(messageText) as IncomingMessage;
    const { userId, householdId } = ws.data;

    switch (message.type) {
      case "ping":
        ws.send(JSON.stringify({ type: "pong", timestamp: new Date().toISOString() }));
        break;

      case "approval.respond": {
        const runId = String(message.run_id ?? "");
        const approvalId = String(message.approval_id ?? "");
        const approved = Boolean(message.approved);
        const data = message.data;

        const run = activeRuns.get(runId);
        const approval = run?.approvals.get(approvalId);
        if (!run || run.input.household_id !== householdId || !approval || approval.response) break;
        approval.response = { approved, data };
        run.status = "running";

        broadcastToHousehold(householdId, {
          type: "approval.resolved",
          run_id: runId,
          approval_id: approvalId,
          approved,
          resolved_by: userId,
        });
        break;
      }

      case "workflow.trigger": {
        const workflow = String(message.workflow ?? "");
        const input = typeof message.input === "object" && message.input !== null
          ? message.input as Record<string, unknown>
          : {};
        const runId = triggerWorkflow(workflow, input, householdId);

        ws.send(JSON.stringify({
          type: "workflow.triggered",
          run_id: runId,
          workflow,
        }));
        break;
      }

      case "status": {
        const runs = getActiveRuns().filter((run) => run.input.household_id === householdId);
        ws.send(JSON.stringify({
          type: "status",
          active_runs: runs.map((run) => ({
            run_id: run.id,
            workflow: run.workflow,
            status: run.status,
            started_at: run.startedAt.toISOString(),
            pending_approvals: Array.from(run.approvals.entries())
              .filter(([, approval]) => !approval.response)
              .map(([approvalId, approval]) => ({
                approval_id: approvalId,
                ...approval.request,
              })),
          })),
          connected_clients: Array.from(clients.values())
            .filter((client) => client.householdId === householdId)
            .map((client) => ({
              user_id: client.userId,
              connected_at: client.connectedAt.toISOString(),
            })),
        }));
        break;
      }

      default:
        ws.send(JSON.stringify({ type: "error", message: `Unknown message type: ${message.type}` }));
    }
  } catch {
    ws.send(JSON.stringify({ type: "error", message: "Invalid message format" }));
  }
}

export const websocketHandlers = {
  maxPayloadLength: WS_MAX_MESSAGE_SIZE,

  open(ws: ServerWebSocket<ClientData>) {
    const clientId = crypto.randomUUID();
    const client: GatewayClient = {
      id: clientId,
      ws,
      userId: ws.data.userId,
      householdId: ws.data.householdId,
      connectedAt: new Date(),
    };

    clients.set(clientId, client);
    console.log(`[gateway] Client connected: ${client.userId} (household: ${client.householdId})`);

    safeSend(client, {
      type: "connected",
      user_id: client.userId,
      household_id: client.householdId,
      server_time: new Date().toISOString(),
      subscription: getSubscriptionStatus(client.householdId),
    });
  },

  message: handleMessage,

  close(ws: ServerWebSocket<ClientData>) {
    const clientId = findClientId(ws);
    if (clientId) {
      removeClient(clientId);
    }
  },
};

export function handleWsUpgrade(
  req: Request,
  server: Server<ClientData>,
): Response | undefined {
  const url = new URL(req.url);
  const token = url.searchParams.get("token") ?? req.headers.get("Authorization")?.replace("Bearer ", "");

  if (!token) {
    return new Response("Missing auth token", { status: 401 });
  }

  const auth = authenticateToken(token);
  if (!auth) {
    return new Response("Invalid or expired token", { status: 401 });
  }

  if (clients.size >= WS_MAX_CONNECTIONS) {
    return new Response("WebSocket connection limit reached", { status: 503 });
  }

  const householdConnections = countHouseholdConnections(clients, auth.householdId);
  if (householdConnections >= WS_MAX_CONNECTIONS_PER_HOUSEHOLD) {
    return new Response("Too many connections for this household", { status: 429 });
  }

  const upgraded = server.upgrade(req, {
    data: {
      userId: auth.userId,
      householdId: auth.householdId,
    } satisfies ClientData,
  });

  if (!upgraded) {
    return new Response("WebSocket upgrade failed", { status: 500 });
  }

  return undefined;
}
