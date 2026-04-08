/**
 * Nutrition Agent — Backend Server
 */

import { Hono } from "hono";
import { cors } from "hono/cors";
import {
  CORS_ALLOWED_ORIGINS,
  PORT,
  RATE_LIMIT_MAX_REQUESTS,
  RATE_LIMIT_WINDOW_MS,
  SERVER_NAME,
  SERVER_VERSION,
} from "./config.ts";
import { closeAll } from "./db.ts";
import { handleError } from "./http.ts";
import { closeAllGatewayConnections, handleWsUpgrade, websocketHandlers } from "./gateway.ts";
import { healthCheck, statusCheck } from "./health.ts";
import { maxBodySize, rateLimiter, requestLogger, securityHeaders } from "./middleware/security.ts";
import { requireSubscription } from "./middleware/subscription.ts";
import { startCronScheduler, stopCronScheduler } from "./cron.ts";
import { authMiddleware } from "./routes/auth.ts";
import authRoutes from "./routes/auth.ts";
import healthRoutes from "./routes/health.ts";
import ordersRoutes from "./routes/orders.ts";
import pantryRoutes from "./routes/pantry.ts";
import photosRoutes from "./routes/photos.ts";
import plansRoutes from "./routes/plans.ts";
import preferencesRoutes from "./routes/preferences.ts";
import profileRoutes from "./routes/profile.ts";
import subscriptionRoutes from "./routes/subscriptions.ts";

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

app.get("/health", healthCheck);
app.get("/api/status", statusCheck);

app.post("/api/photos", authMiddleware, requireSubscription());
app.post("/api/pantry/scan", authMiddleware, requireSubscription());

app.route("/api/auth", authRoutes);
app.route("/api/profile", profileRoutes);
app.route("/api/pantry", pantryRoutes);
app.route("/api/photos", photosRoutes);
app.route("/api/health", healthRoutes);
app.route("/api/orders", ordersRoutes);
app.route("/api/plans", plansRoutes);
app.route("/api/preferences", preferencesRoutes);
app.route("/api/subscriptions", subscriptionRoutes);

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
