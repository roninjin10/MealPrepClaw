import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { Database } from "bun:sqlite";

// ---------------------------------------------------------------------------
// SQLite setup
// ---------------------------------------------------------------------------

const DB_PATH = process.env.MCP_DB_PATH ?? ":memory:";
const db = new Database(DB_PATH);
db.run("CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)");

// ---------------------------------------------------------------------------
// MCP Server
// ---------------------------------------------------------------------------

const server = new McpServer({
  name: "kv-store",
  version: "0.1.0",
});

// -- store_value ------------------------------------------------------------

server.registerTool("store_value", {
  description: "Store a key-value pair in the SQLite database",
  inputSchema: {
    key: z.string().describe("The key to store"),
    value: z.string().describe("The value to associate with the key"),
  },
}, async ({ key, value }) => {
  try {
    db.run(
      "INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      [key, value],
    );
    return {
      content: [{ type: "text", text: `Stored key "${key}"` }],
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      content: [{ type: "text", text: `Error storing value: ${message}` }],
      isError: true,
    };
  }
});

// -- get_value --------------------------------------------------------------

server.registerTool("get_value", {
  description: "Retrieve the value for a given key from the SQLite database",
  inputSchema: {
    key: z.string().describe("The key to look up"),
  },
}, async ({ key }) => {
  try {
    const row = db.query("SELECT value FROM kv WHERE key = ?").get(key) as
      | { value: string }
      | null;

    if (!row) {
      return {
        content: [{ type: "text", text: `Key "${key}" not found` }],
        isError: true,
      };
    }

    return {
      content: [{ type: "text", text: row.value }],
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      content: [{ type: "text", text: `Error retrieving value: ${message}` }],
      isError: true,
    };
  }
});

// -- list_keys --------------------------------------------------------------

server.registerTool("list_keys", {
  description: "List all keys currently stored in the SQLite database",
}, async () => {
  try {
    const rows = db.query("SELECT key FROM kv ORDER BY key").all() as Array<{ key: string }>;
    const keys = rows.map((r) => r.key);

    return {
      content: [{ type: "text", text: JSON.stringify(keys) }],
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      content: [{ type: "text", text: `Error listing keys: ${message}` }],
      isError: true,
    };
  }
});

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

const transport = new StdioServerTransport();
await server.connect(transport);
