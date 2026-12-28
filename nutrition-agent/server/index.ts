/**
 * Nutrition Agent — Backend Server
 */

import { Hono } from "hono";
import { cors } from "hono/cors";
import { copyFileSync, mkdirSync } from "node:fs";
import {
  CORS_ALLOWED_ORIGINS,
  DATA_DIR,
  PORT,
  RATE_LIMIT_MAX_REQUESTS,
  RATE_LIMIT_WINDOW_MS,
  SERVER_NAME,
  SERVER_VERSION,
} from "./config.ts";
import { closeAll } from "./db.ts";
import { ApiError, handleError, withErrorHandling } from "./http.ts";
import { closeAllGatewayConnections, handleWsUpgrade, websocketHandlers } from "./gateway.ts";
import { healthCheck, statusCheck } from "./health.ts";
import { maxBodySize, rateLimiter, requestLogger, securityHeaders } from "./middleware/security.ts";
import { requireSubscription } from "./middleware/subscription.ts";
import { startCronScheduler, stopCronScheduler } from "./cron.ts";
import { authMiddleware } from "./routes/auth.ts";
import type { AuthUser } from "./routes/auth.ts";
import authRoutes from "./routes/auth.ts";
import healthRoutes from "./routes/health.ts";
import ordersRoutes from "./routes/orders.ts";
import pantryRoutes from "./routes/pantry.ts";
import mealsRoutes from "./routes/meals.ts";
import photosRoutes from "./routes/photos.ts";
import plansRoutes from "./routes/plans.ts";
import preferencesRoutes from "./routes/preferences.ts";
import profileRoutes from "./routes/profile.ts";
import subscriptionRoutes from "./routes/subscriptions.ts";
import workflowRoutes from "./routes/workflows.ts";

// Ensure photos directory exists at startup
mkdirSync(`${DATA_DIR}/photos`, { recursive: true });

const app = new Hono();

app.use("*", cors({
  origin: (origin) => {
    if (!origin) return null;
    return CORS_ALLOWED_ORIGINS.includes(origin) ? origin : null;
  },
  allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
  allowHeaders: ["Content-Type", "Authorization"],
  exposeHeaders: ["X-RateLimit-Limit", "X-RateLimit-Remaining", "X-RateLimit-Reset", "Retry-After"],
  maxAge: 86400,
}));
app.use("*", securityHeaders());
app.use("*", rateLimiter(RATE_LIMIT_MAX_REQUESTS, RATE_LIMIT_WINDOW_MS));
app.use("*", maxBodySize());
app.use("*", requestLogger());

app.get("/health", withErrorHandling("healthCheck", healthCheck));
app.get("/api/status", withErrorHandling("statusCheck", statusCheck));

app.post("/api/meals/log", authMiddleware, requireSubscription());
app.post("/api/photos", authMiddleware, requireSubscription());
app.post("/api/pantry/scan", authMiddleware, requireSubscription());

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

// ── SQLite backup ────────────────────────────────────────────────────

type AuthEnv = { Variables: { user: AuthUser } };

app.post("/api/admin/backup", authMiddleware, withErrorHandling<AuthEnv>("admin.backup", async (c) => {
  const user = c.get("user");
  if (user.role !== "admin") {
    throw new ApiError(403, "forbidden", "Admin role required");
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupDir = `${DATA_DIR}/backups/${timestamp}`;
  mkdirSync(backupDir, { recursive: true });

  const dbFiles = ["app.db", "health.db", "cache.db"];
  const copied: string[] = [];

  for (const file of dbFiles) {
    try {
      copyFileSync(`${DATA_DIR}/${file}`, `${backupDir}/${file}`);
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

app.notFound((c) => {
  return c.json({
    error: {
      code: "not_found",
      message: `Route not found: ${c.req.path}`,
    },
  }, 404);
});

app.onError((error, c) => handleError(c, "app", error));

const server = Bun.serve({
  port: PORT,
  fetch(req, serverInstance) {
    const url = new URL(req.url);

    if (url.pathname === "/ws") {
      const upgradeResult = handleWsUpgrade(req, serverInstance);
      if (upgradeResult) return upgradeResult;
      return undefined as unknown as Response;
    }

    return app.fetch(req);
  },
  websocket: websocketHandlers,
});

console.log(`[server] ${SERVER_NAME} ${SERVER_VERSION} listening on port ${PORT}`);
console.log(`[server] Allowed CORS origins: ${CORS_ALLOWED_ORIGINS.join(", ")}`);

startCronScheduler();

let shuttingDown = false;

async function shutdown(signal: "SIGINT" | "SIGTERM"): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;

  console.log(`[server] Received ${signal}, shutting down...`);
  stopCronScheduler();
  closeAllGatewayConnections();

  try {
    await Promise.race([
      server.stop(),
      Bun.sleep(10_000),
    ]);
  } catch (error) {
    console.error("[server] Failed to stop HTTP server cleanly:", error);
  }

  closeAll();
  process.exit(0);
}

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});

process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});

export { app };
