/**
 * Helpers for spawning MCP servers as child processes and calling tools
 * via the MCP client SDK's StdioClientTransport.
 *
 * Each helper returns a `McpHandle` that wraps a Client + Transport pair.
 * Call `handle.close()` when done to terminate the subprocess cleanly.
 */

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// ── Paths to server entry points ────────────────────────────────────────

const PROJECT_ROOT = resolve(import.meta.dir, "..", "..");

const HEALTHKIT_ENTRY = resolve(PROJECT_ROOT, "mcp/healthkit-server/src/main.ts");
const INSTACART_ENTRY = resolve(PROJECT_ROOT, "mcp/instacart-bridge/index.ts");
const VISION_ENTRY = resolve(PROJECT_ROOT, "mcp/vision-server/src/main.ts");

// ── Types ───────────────────────────────────────────────────────────────

export interface McpHandle {
  client: Client;
  transport: StdioClientTransport;
  tempDir: string;
  close: () => Promise<void>;
}

export interface MockApiServer {
  server: ReturnType<typeof Bun.serve>;
  port: number;
  requestCounts: Record<string, number>;
  stop: () => Promise<void>;
}

// ── Shared env helper ───────────────────────────────────────────────────

function stringEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  return Object.fromEntries(
    Object.entries(env).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );
}

// ── Parse MCP tool result ───────────────────────────────────────────────

/**
 * Extract and parse the JSON payload from an MCP tool call result.
 * Returns the parsed object, or throws if the result contains no text content.
 */
export function parseToolResult(result: {
  content?: unknown;
  isError?: boolean;
}): Record<string, any> {
  const content = result.content as Array<{ type: string; text: string }>;
  if (!content || content.length === 0 || !content[0].text) {
    throw new Error("Tool result has no text content");
  }
  return JSON.parse(content[0].text);
}

/**
 * Check whether a tool result indicates a rate-limit or network error
 * that should cause the test to be skipped rather than failed.
 */
export function isTransientError(parsed: Record<string, any>): boolean {
  const err = String(parsed.error ?? "");
  return (
    err.includes("429") ||
    err.includes("OVER_RATE_LIMIT") ||
    err.includes("403") ||
    err.includes("fetch failed")
  );
}

// ── HealthKit server ────────────────────────────────────────────────────

export async function spawnHealthKitServer(): Promise<McpHandle> {
  const tempDir = mkdtempSync(join(tmpdir(), "e2e-healthkit-"));

  const transport = new StdioClientTransport({
    command: "bun",
    args: ["run", HEALTHKIT_ENTRY],
    cwd: PROJECT_ROOT,
    env: {
      ...stringEnv(process.env),
      HEALTHKIT_DB_PATH: ":memory:",
      HEALTHKIT_HTTP_PORT: "0",
    },
    stderr: "pipe",
  });

  const client = new Client({
    name: "e2e-healthkit-client",
    version: "0.1.0",
  });
  await client.connect(transport);

  return {
    client,
    transport,
    tempDir,
    close: async () => {
      await client.close();
      rmSync(tempDir, { recursive: true, force: true });
    },
  };
}

// ── Instacart mock API ──────────────────────────────────────────────────

/**
 * Spin up a local HTTP server that mimics the Instacart Connect API.
 * Returns deterministic responses for search, retailers, recipe, and cart.
 */
export function createInstacartMockApi(): MockApiServer {
  const requestCounts: Record<string, number> = {
    search: 0,
    retailers: 0,
    recipe: 0,
    productsLink: 0,
  };

  const server = Bun.serve({
    port: 0,
    fetch(req) {
      const url = new URL(req.url);

      if (
        url.pathname === "/idp/v1/products/search" &&
        req.method === "POST"
      ) {
        requestCounts.search += 1;
        return Response.json({
          products: [
            {
              id: 1001,
              name: "Organic Chicken Breast",
              brand: "365",
              price: { amount: 8.99, currency_code: "USD" },
              size: "1 lb",
              image_url: "https://img.example.test/chicken.jpg",
              retailer_key: "whole-foods-market",
              store_name: "Whole Foods Market",
              in_stock: true,
              matched_confidence: 0.98,
            },
            {
              id: 1002,
              name: "Brown Rice",
              brand: "Lundberg",
              price: { amount: 4.29, currency_code: "USD" },
              size: "2 lb",
              image_url: "https://img.example.test/rice.jpg",
              retailer_key: "whole-foods-market",
              store_name: "Whole Foods Market",
              in_stock: true,
              matched_confidence: 0.95,
            },
          ],
        });
      }

      if (
        url.pathname === "/idp/v1/products/recipe" &&
        req.method === "POST"
      ) {
        requestCounts.recipe += 1;
        return Response.json({
          products_link_url:
            "https://www.instacart.com/store/recipe_pages/recipe-e2e",
        });
      }

      if (
        url.pathname === "/idp/v1/products/products_link" &&
        req.method === "POST"
      ) {
        requestCounts.productsLink += 1;
        return Response.json({
          products_link_url:
            "https://www.instacart.com/store/shopping_lists/cart-e2e",
        });
      }

      if (url.pathname === "/idp/v1/retailers" && req.method === "GET") {
        requestCounts.retailers += 1;
        return Response.json({
          retailers: [
            {
              retailer_key: "whole-foods-market",
              id: "ret-wfm",
              name: "Whole Foods Market",
              delivery_available: true,
              pickup_available: true,
              distance_miles: 1.2,
            },
            {
              retailer_key: "safeway",
              id: "ret-sw",
              name: "Safeway",
              delivery_available: true,
              pickup_available: false,
              distance_miles: 0.8,
            },
            {
              retailer_key: "trader-joes",
              id: "ret-tj",
              name: "Trader Joe's",
              delivery_available: false,
              pickup_available: true,
              distance_miles: 2.1,
            },
          ],
        });
      }

      return new Response("not found", { status: 404 });
    },
  });

  return {
    server,
    port: server.port,
    requestCounts,
    stop: async () => {
      await server.stop(true);
    },
  };
}

// ── Instacart server ────────────────────────────────────────────────────

export async function spawnInstacartServer(
  mockApi: MockApiServer,
): Promise<McpHandle> {
  const tempDir = mkdtempSync(join(tmpdir(), "e2e-instacart-"));

  const transport = new StdioClientTransport({
    command: "bun",
    args: ["run", INSTACART_ENTRY],
    cwd: PROJECT_ROOT,
    env: {
      ...stringEnv(process.env),
      INSTACART_API_KEY: "e2e-test-key",
      INSTACART_BASE_URL: `http://127.0.0.1:${mockApi.port}/idp/v1/`,
      INSTACART_CACHE_DB_PATH: join(tempDir, "instacart-cache.sqlite"),
      INSTACART_CACHE_TTL_HOURS: "24",
    },
    stderr: "pipe",
  });

  const client = new Client({
    name: "e2e-instacart-client",
    version: "0.1.0",
  });
  await client.connect(transport);

  return {
    client,
    transport,
    tempDir,
    close: async () => {
      await client.close();
      rmSync(tempDir, { recursive: true, force: true });
    },
  };
}

// ── Vision server ───────────────────────────────────────────────────────

/**
 * Spawn the vision MCP server as a subprocess.
 *
 * Note: The USDA client in the vision server uses a hardcoded base URL
 * (https://api.nal.usda.gov/fdc/v1), so USDA searches will hit the real
 * API with DEMO_KEY unless USDA_API_KEY is set. Tests that call
 * vision.usda_search or vision.usda_food_details should handle rate-limit
 * errors gracefully using isTransientError().
 */
export async function spawnVisionServer(): Promise<McpHandle> {
  const tempDir = mkdtempSync(join(tmpdir(), "e2e-vision-"));

  const transport = new StdioClientTransport({
    command: "bun",
    args: ["run", VISION_ENTRY],
    cwd: PROJECT_ROOT,
    env: {
      ...stringEnv(process.env),
      VISION_CACHE_DB_PATH: join(tempDir, "vision-cache.sqlite"),
    },
    stderr: "pipe",
  });

  const client = new Client({
    name: "e2e-vision-client",
    version: "0.1.0",
  });
  await client.connect(transport);

  return {
    client,
    transport,
    tempDir,
    close: async () => {
      await client.close();
      rmSync(tempDir, { recursive: true, force: true });
    },
  };
}
