import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "./mcp";

// ── Entry point ───────────────────────────────────────────────────────────

const { server, cache } = createServer();

// ── Cleanup ───────────────────────────────────────────────────────────────

process.on("SIGINT", () => {
  cache.close();
  process.exit(0);
});

process.on("SIGTERM", () => {
  cache.close();
  process.exit(0);
});

// ── Start StdioServerTransport ────────────────────────────────────────────

const transport = new StdioServerTransport();
await server.connect(transport);
