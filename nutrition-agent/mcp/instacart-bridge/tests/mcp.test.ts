import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const serverEntryPath = resolve(import.meta.dir, "..", "index.ts");

describe("instacart-bridge MCP server", () => {
  let client: Client;
  let transport: StdioClientTransport;
  let tempDir: string;
  let mockApi: Bun.Server;
  let requestCounts: Record<string, number>;

  beforeAll(async () => {
    tempDir = mkdtempSync(join(tmpdir(), "instacart-bridge-mcp-"));
    requestCounts = {
      search: 0,
      retailers: 0,
      recipe: 0,
      productsLink: 0,
    };

    mockApi = Bun.serve({
      port: 0,
      fetch(req) {
        const url = new URL(req.url);

        if (url.pathname === "/idp/v1/products/search" && req.method === "POST") {
          requestCounts.search += 1;
          return Response.json({
            products: [{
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
            }],
          });
        }

        if (url.pathname === "/idp/v1/products/recipe" && req.method === "POST") {
          requestCounts.recipe += 1;
          return Response.json({
            products_link_url: "https://www.instacart.com/store/recipe_pages/recipe-123",
          });
        }

        if (url.pathname === "/idp/v1/products/products_link" && req.method === "POST") {
          requestCounts.productsLink += 1;
          return Response.json({
            products_link_url: "https://www.instacart.com/store/shopping_lists/list-456",
          });
        }

        if (url.pathname === "/idp/v1/retailers" && req.method === "GET") {
          requestCounts.retailers += 1;
          return Response.json({
            retailers: [
              {
                retailer_key: "whole-foods-market",
                name: "Whole Foods Market",
                delivery_available: true,
                pickup_available: true,
                distance_miles: 1.2,
              },
              {
                retailer_key: "safeway",
                name: "Safeway",
                delivery_available: true,
                pickup_available: false,
                distance_miles: 0.8,
              },
            ],
          });
        }

        return new Response("not found", { status: 404 });
      },
    });

    transport = new StdioClientTransport({
      command: "bun",
      args: ["run", serverEntryPath],
      cwd: resolve(import.meta.dir, "..", "..", ".."),
      env: {
        ...stringEnv(process.env),
        INSTACART_API_KEY: "test-api-key",
        INSTACART_BASE_URL: `http://127.0.0.1:${mockApi.port}/idp/v1/`,
        INSTACART_CACHE_DB_PATH: join(tempDir, "instacart-cache.sqlite"),
        INSTACART_CACHE_TTL_HOURS: "24",
      },
      stderr: "pipe",
    });

    client = new Client({ name: "instacart-bridge-tests", version: "0.1.0" });
    await client.connect(transport);
  });

  afterAll(async () => {
    await client.close();
    await mockApi.stop(true);
    rmSync(tempDir, { recursive: true, force: true });
  });

  test("registers the expected tool set", async () => {
    const { tools } = await client.listTools();
    const names = tools.map((tool) => tool.name).sort();

    expect(names).toEqual([
      "instacart.build_cart_link",
      "instacart.create_recipe_page",
      "instacart.get_nearby_retailers",
      "instacart.search_products",
    ]);
  });

  test("search_products uses SQLite caching", async () => {
    const before = requestCounts.search;

    const first = await client.callTool({
      name: "instacart.search_products",
      arguments: {
        query: "chicken breast",
        store_name: "Whole Foods Market",
        location: "94107",
      },
    });
    const firstPayload = parseToolResult(first);

    const second = await client.callTool({
      name: "instacart.search_products",
      arguments: {
        query: "chicken breast",
        store_name: "Whole Foods Market",
        location: "94107",
      },
    });
    const secondPayload = parseToolResult(second);

    expect(first.isError).toBeFalsy();
    expect(firstPayload.result_count).toBe(1);
    expect(secondPayload.cached).toBe(true);
    expect(requestCounts.search - before).toBe(1);
  });

  test("create_recipe_page returns a shoppable recipe URL", async () => {
    const result = await client.callTool({
      name: "instacart.create_recipe_page",
      arguments: {
        title: "Chicken Rice Bowls",
        items: [
          { name: "Chicken Breast", quantity: "2 lb" },
          { name: "Brown Rice", quantity: "1 bag" },
        ],
        instructions: "Roast the chicken.\nCook the rice.",
      },
    });
    const payload = parseToolResult(result);

    expect(result.isError).toBeFalsy();
    expect(payload).toEqual({
      title: "Chicken Rice Bowls",
      recipe_url: "https://www.instacart.com/store/recipe_pages/recipe-123",
      item_count: 2,
    });
    expect(requestCounts.recipe).toBe(1);
  });

  test("build_cart_link reuses persisted links and resolves preferred retailers", async () => {
    const beforeProductsLink = requestCounts.productsLink;
    const beforeRetailers = requestCounts.retailers;

    const first = await client.callTool({
      name: "instacart.build_cart_link",
      arguments: {
        items: [
          { product_name: "Organic Chicken Breast", quantity: 2, instacart_product_id: "1001" },
          { product_name: "Brown Rice", quantity: 1 },
        ],
        store_preference: "Whole Foods Market",
        zip_code: "94107",
      },
    });
    const firstPayload = parseToolResult(first);

    const second = await client.callTool({
      name: "instacart.build_cart_link",
      arguments: {
        items: [
          { product_name: "Organic Chicken Breast", quantity: 2, instacart_product_id: "1001" },
          { product_name: "Brown Rice", quantity: 1 },
        ],
        store_preference: "Whole Foods Market",
        zip_code: "94107",
      },
    });
    const secondPayload = parseToolResult(second);

    expect(first.isError).toBeFalsy();
    expect(firstPayload.status).toBe("link_generated");
    expect(firstPayload.retailer_name).toBe("Whole Foods Market");
    expect(firstPayload.instacart_link).toContain("retailer_key=whole-foods-market");
    expect(secondPayload.cached).toBe(true);
    expect(secondPayload.link_id).toBe(firstPayload.link_id);
    expect(requestCounts.productsLink - beforeProductsLink).toBe(1);
    expect(requestCounts.retailers - beforeRetailers).toBe(1);
  });

  test("get_nearby_retailers uses retailer caching", async () => {
    const before = requestCounts.retailers;

    const first = await client.callTool({
      name: "instacart.get_nearby_retailers",
      arguments: { zip_code: "10001" },
    });
    const second = await client.callTool({
      name: "instacart.get_nearby_retailers",
      arguments: { zip_code: "10001" },
    });

    expect(parseToolResult(first).retailer_count).toBe(2);
    expect(parseToolResult(second).cached).toBe(true);
    expect(requestCounts.retailers - before).toBe(1);
  });
});

function parseToolResult(result: {
  content?: unknown;
}): Record<string, any> {
  const content = result.content as Array<{ type: string; text: string }>;
  return JSON.parse(content[0].text);
}

function stringEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  return Object.fromEntries(
    Object.entries(env).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  );
}
