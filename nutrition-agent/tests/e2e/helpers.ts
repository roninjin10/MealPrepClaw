/**
 * E2E test helpers — start/stop the real server, register households, make requests.
 *
 * Uses Bun.serve programmatically with a random port so tests are isolated.
 * The DATA_DIR env var is pointed at a temp directory that gets wiped each run.
 *
 * IMPORTANT: The db.ts module is a singleton — once imported, it uses whatever
 * DATA_DIR was set at import time. We set DATA_DIR *before* any server code is
 * imported. Each test file gets its own Bun.serve instance but shares the same
 * DB module singleton.
 */

import { mkdirSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// ── Temp data directory ──────────────────────────────────────────────
// Set DATA_DIR early, BEFORE any server module is imported.

const TEST_RUN_ID = `nutrition-e2e-${process.pid}-${Date.now()}`;
const TEST_DATA_DIR = join(tmpdir(), TEST_RUN_ID);

// Set env immediately — db.ts reads this at import time
process.env.DATA_DIR = TEST_DATA_DIR;

// Create directories before any module tries to access them
if (existsSync(TEST_DATA_DIR)) {
  rmSync(TEST_DATA_DIR, { recursive: true, force: true });
}
mkdirSync(TEST_DATA_DIR, { recursive: true });
mkdirSync(join(TEST_DATA_DIR, "photos"), { recursive: true });

export function getTestDataDir(): string {
  return TEST_DATA_DIR;
}

// ── Types ────────────────────────────────────────────────────────────

export interface HouseholdInfo {
  household_id: string;
  household_name: string;
  members: Array<{
    name: string;
    user_id: string;
    token: string;
  }>;
}

export interface ServerHandle {
  port: number;
  baseUrl: string;
  wsUrl: string;
  server: ReturnType<typeof Bun.serve>;
}

let _handle: ServerHandle | null = null;

// ── Server lifecycle ─────────────────────────────────────────────────

/**
 * Start the actual nutrition-agent server on a random available port.
 * Imports server modules lazily so DATA_DIR is already set.
 */
export async function startServer(): Promise<ServerHandle> {
  if (_handle) return _handle;

  // Now import server modules — they will use our TEST_DATA_DIR
  const { Hono } = await import("hono");
  const { cors } = await import("hono/cors");

  const dbMod = await import("../../server/db.ts");
  const gatewayMod = await import("../../server/gateway.ts");

  const authRoutes = (await import("../../server/routes/auth.ts")).default;
  const { authMiddleware } = await import("../../server/routes/auth.ts");
  const profileRoutes = (await import("../../server/routes/profile.ts")).default;
  const pantryRoutes = (await import("../../server/routes/pantry.ts")).default;
  const photosRoutes = (await import("../../server/routes/photos.ts")).default;
  const healthRoutes = (await import("../../server/routes/health.ts")).default;
  const ordersRoutes = (await import("../../server/routes/orders.ts")).default;
  const plansRoutes = (await import("../../server/routes/plans.ts")).default;
  const preferencesRoutes = (await import("../../server/routes/preferences.ts")).default;
  const mealsRoutes = (await import("../../server/routes/meals.ts")).default;
  const subscriptionRoutes = (await import("../../server/routes/subscriptions.ts")).default;
  const workflowRoutes = (await import("../../server/routes/workflows.ts")).default;
  const { requireSubscription } = await import("../../server/middleware/subscription.ts");
  const { ApiError, withErrorHandling } = await import("../../server/http.ts");
  const { copyFileSync, mkdirSync: mkdirSyncNode } = await import("node:fs");
  type AuthUser = { user_id: string; household_id: string; user_name: string; email: string | null; role: string };

  const app = new Hono();

  app.use("*", cors({
    origin: "*",
    allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization"],
  }));

  // Health check
  app.get("/health", (c) => {
    return c.json({
      status: "ok",
      server: "nutrition-agent",
      version: "0.1.0",
      timestamp: new Date().toISOString(),
    });
  });

  // Subscription middleware for expensive routes (applied before route handlers)
  app.post("/api/meals/log", authMiddleware, requireSubscription());
  app.post("/api/photos", authMiddleware, requireSubscription());
  app.post("/api/pantry/scan", authMiddleware, requireSubscription());

  // Mount routes
  app.route("/api/auth", authRoutes);
  app.route("/api/profile", profileRoutes);
  app.route("/api/pantry", pantryRoutes);
  app.route("/api/meals", mealsRoutes);
  app.route("/api/photos", photosRoutes);
  app.route("/api/health", healthRoutes);
  app.route("/api/orders", ordersRoutes);
  app.route("/api/plans", plansRoutes);
  app.route("/api/preferences", preferencesRoutes);
  app.route("/api/subscriptions", subscriptionRoutes);
  app.route("/api/workflows", workflowRoutes);

  // Admin backup endpoint (mirrors server/index.ts)
  app.post("/api/admin/backup", authMiddleware, withErrorHandling("admin.backup", async (c) => {
    const user = c.get("user") as AuthUser;
    if (user.role !== "admin") {
      throw new ApiError(403, "forbidden", "Admin role required");
    }

    const dataDir = process.env.DATA_DIR!;
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const backupDir = `${dataDir}/backups/${timestamp}`;
    mkdirSyncNode(backupDir, { recursive: true });

    const dbFiles = ["app.db", "health.db", "cache.db"];
    const copied: string[] = [];

    for (const file of dbFiles) {
      try {
        copyFileSync(`${dataDir}/${file}`, `${backupDir}/${file}`);
        copied.push(file);
      } catch {
        // Database file may not exist yet — skip silently
      }
    }

    return c.json({
      backup_dir: backupDir,
      timestamp,
      files_copied: copied,
    });
  }));

  app.notFound((c) => c.json({ error: "Not found", path: c.req.path }, 404));
  app.onError((_err, c) => c.json({ error: "Internal server error" }, 500));

  const server = Bun.serve({
    port: 0, // random available port
    fetch(req, srv) {
      const url = new URL(req.url);
      if (url.pathname === "/ws") {
        const upgradeResult = gatewayMod.handleWsUpgrade(req, srv);
        if (upgradeResult) return upgradeResult;
        return undefined as unknown as Response;
      }
      return app.fetch(req);
    },
    websocket: gatewayMod.websocketHandlers,
  });

  const port = server.port;
  const handle: ServerHandle = {
    port,
    baseUrl: `http://localhost:${port}`,
    wsUrl: `ws://localhost:${port}/ws`,
    server,
  };

  _handle = handle;
  return handle;
}

/**
 * Stop the server and clean up. Call this in afterAll.
 * Does NOT close DB — that is shared across test files in the same process.
 */
export function stopServer(): void {
  if (_handle) {
    _handle.server.stop();
    _handle = null;
  }
}

/**
 * Full cleanup: stop server, close DBs, remove temp dir.
 * Call this only in the very last test file or a global teardown.
 */
export async function fullCleanup(): void {
  stopServer();
  try {
    const dbMod = await import("../../server/db.ts");
    dbMod.closeAll();
  } catch {
    // DB might already be closed
  }
  if (existsSync(TEST_DATA_DIR)) {
    rmSync(TEST_DATA_DIR, { recursive: true, force: true });
  }
}

export function getServer(): ServerHandle {
  if (!_handle) throw new Error("Server not started. Call startServer() first.");
  return _handle;
}

// ── HTTP helpers ─────────────────────────────────────────────────────

/**
 * Make an authenticated fetch request with Bearer token.
 */
export async function authFetch(
  path: string,
  token: string,
  options: RequestInit = {},
): Promise<Response> {
  const srv = getServer();
  const url = `${srv.baseUrl}${path}`;
  return fetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...options.headers,
    },
  });
}

/**
 * Make an unauthenticated fetch request.
 */
export async function anonFetch(
  path: string,
  options: RequestInit = {},
): Promise<Response> {
  const srv = getServer();
  const url = `${srv.baseUrl}${path}`;
  return fetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });
}

// ── Household creation helper ────────────────────────────────────────

/**
 * Register a new household with members and return tokens.
 */
export async function createHousehold(
  name = "Test Household",
  members: Array<{ name: string; email: string; role: "admin" | "member" }> = [
    { name: "Alice", email: `alice-${Date.now()}@test.com`, role: "admin" },
    { name: "Bob", email: `bob-${Date.now()}@test.com`, role: "member" },
  ],
): Promise<HouseholdInfo> {
  const srv = getServer();
  const res = await fetch(`${srv.baseUrl}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ household_name: name, members }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Failed to register household: ${res.status} ${body}`);
  }

  const data = await res.json() as {
    household_id: string;
    household_name: string;
    members: Array<{ name: string; user_id: string; token: string }>;
  };

  return {
    household_id: data.household_id,
    household_name: data.household_name,
    members: data.members,
  };
}

// ── WebSocket helper ─────────────────────────────────────────────────

export interface WsClient {
  ws: WebSocket;
  messages: unknown[];
  waitForMessage: (
    predicate: (msg: unknown) => boolean,
    timeoutMs?: number,
  ) => Promise<unknown>;
  close: () => void;
}

/**
 * Connect a WebSocket client with auth token. Resolves when `connected` message is received.
 */
export function connectWebSocket(token: string): Promise<WsClient> {
  const srv = getServer();
  return new Promise((resolve, reject) => {
    const url = `${srv.wsUrl}?token=${token}`;
    const ws = new WebSocket(url);
    const messages: unknown[] = [];
    const waiters: Array<{
      predicate: (msg: unknown) => boolean;
      resolve: (msg: unknown) => void;
      reject: (err: Error) => void;
    }> = [];

    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data as string);
      messages.push(msg);

      // Check waiters
      for (let i = waiters.length - 1; i >= 0; i--) {
        if (waiters[i].predicate(msg)) {
          waiters[i].resolve(msg);
          waiters.splice(i, 1);
        }
      }
    };

    ws.onerror = () => {
      reject(new Error("WebSocket error"));
    };

    const client: WsClient = {
      ws,
      messages,
      waitForMessage(predicate, timeoutMs = 5000) {
        // Check existing messages first
        const existing = messages.find(predicate);
        if (existing) return Promise.resolve(existing);

        return new Promise((res, rej) => {
          const timer = setTimeout(() => {
            rej(new Error(`WS message timeout after ${timeoutMs}ms`));
          }, timeoutMs);

          waiters.push({
            predicate,
            resolve: (msg) => {
              clearTimeout(timer);
              res(msg);
            },
            reject: (err) => {
              clearTimeout(timer);
              rej(err);
            },
          });
        });
      },
      close() {
        ws.close();
        // Reject pending waiters
        for (const w of waiters) {
          w.reject(new Error("WebSocket closed"));
        }
        waiters.length = 0;
      },
    };

    ws.onopen = async () => {
      // Wait for the "connected" snapshot message
      try {
        await client.waitForMessage(
          (msg: any) => msg.type === "connected",
          3000,
        );
        resolve(client);
      } catch (err) {
        reject(err);
      }
    };

    // Timeout for entire connection process
    setTimeout(() => reject(new Error("WS connect timeout")), 5000);
  });
}
