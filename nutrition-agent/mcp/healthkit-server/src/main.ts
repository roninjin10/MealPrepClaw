/**
 * HealthKit MCP Server — Entry point
 *
 * Starts both the MCP server (stdio transport) and the HTTP server
 * for companion app ingestion.
 */

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { Storage } from "./storage";
import { createMcpServer } from "./mcp";
import { createHttpApp, startHttpServer } from "./http";

// ── Configuration ───────────────────────────────────────────────────

const HTTP_PORT = Number(process.env.HEALTHKIT_HTTP_PORT ?? 7780);
const BEARER_TOKEN = process.env.HEALTHKIT_BEARER_TOKEN;

// ── Bootstrap ───────────────────────────────────────────────────────

const storage = new Storage();

// Start MCP server over stdio
const mcpServer = createMcpServer(storage);
const transport = new StdioServerTransport();
await mcpServer.connect(transport);

// Start HTTP server for companion app
const httpApp = createHttpApp({
  storage,
  bearerToken: BEARER_TOKEN,
  port: HTTP_PORT,
});
const httpServer = startHttpServer(httpApp, HTTP_PORT);

console.error(`[healthkit-server] HTTP endpoint listening on port ${HTTP_PORT}`);
console.error(`[healthkit-server] MCP server connected via stdio`);

// ── Graceful shutdown ───────────────────────────────────────────────

process.on("SIGINT", () => {
  console.error("[healthkit-server] Shutting down...");
  storage.close();
  httpServer.stop();
  process.exit(0);
});

process.on("SIGTERM", () => {
  console.error("[healthkit-server] Shutting down...");
  storage.close();
  httpServer.stop();
  process.exit(0);
});
