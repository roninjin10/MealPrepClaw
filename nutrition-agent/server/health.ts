/**
 * Health and operational status endpoints.
 */

import type { Context } from "hono";
import { statSync } from "node:fs";
import { DATA_DIR, SERVER_NAME, SERVER_STARTED_AT, SERVER_VERSION } from "./config.ts";
import { dbGet } from "./db-utils.ts";
import { appDb, getSubscriptionStats, stmts } from "./db.ts";
import { getGatewayStats } from "./gateway.ts";

function getDatabaseSizeBytes(): number {
  let total = 0;

  for (const name of ["app.db", "health.db", "cache.db"]) {
    try {
      total += statSync(`${DATA_DIR}/${name}`).size;
    } catch {
      // Database files may not exist yet.
    }
  }

  return total;
}

export function healthCheck(c: Context): Response {
  try {
    appDb.prepare("SELECT 1").get();
    return c.json({
      status: "ok",
      db: "connected",
      server: SERVER_NAME,
      version: SERVER_VERSION,
      timestamp: new Date().toISOString(),
    });
  } catch {
    return c.json({
      status: "degraded",
      db: "error",
      server: SERVER_NAME,
      version: SERVER_VERSION,
      timestamp: new Date().toISOString(),
    }, 503);
  }
}

export function statusCheck(c: Context): Response {
  const gatewayStats = getGatewayStats();
  const subscriptionStats = getSubscriptionStats();
  const weeklyCronState = dbGet(
    stmts.getCronState,
    "statusCheck.getCronState",
    "weekly-cycle",
  ) as { last_run_at: string } | null;

  return c.json({
    status: "ok",
    server: SERVER_NAME,
    version: SERVER_VERSION,
    uptime_seconds: Math.floor((Date.now() - SERVER_STARTED_AT) / 1000),
    timestamp: new Date().toISOString(),
    connected_clients: gatewayStats.connected_clients,
    active_workflows: gatewayStats.active_workflows,
    websocket_limits: gatewayStats.websocket_limits,
    subscription_stats: subscriptionStats,
    database_size_bytes: getDatabaseSizeBytes(),
    last_weekly_run: weeklyCronState?.last_run_at ?? null,
    environment: process.env.RAILWAY_ENVIRONMENT ?? process.env.NODE_ENV ?? "development",
  });
}
