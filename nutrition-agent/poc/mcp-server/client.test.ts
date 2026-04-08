import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { join } from "node:path";

const SERVER_PATH = join(import.meta.dir, "server.ts");

describe("MCP KV Store Server", () => {
  let client: Client;
  let transport: StdioClientTransport;

  beforeAll(async () => {
    transport = new StdioClientTransport({
      command: "bun",
      args: ["run", SERVER_PATH],
      env: {
        ...process.env as Record<string, string>,
        // Each test run gets an in-memory DB so tests are isolated
        MCP_DB_PATH: ":memory:",
      },
      stderr: "pipe",
    });

    client = new Client({ name: "test-client", version: "0.1.0" });
    await client.connect(transport);
  });

  afterAll(async () => {
    await client.close();
  });

  // --------------------------------------------------------------------------
  // Tool listing
  // --------------------------------------------------------------------------

  test("lists all three tools", async () => {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
    expect(names).toEqual(["get_value", "list_keys", "store_value"]);
  });

  test("tools have input schemas", async () => {
    const { tools } = await client.listTools();
    const storeTool = tools.find((t) => t.name === "store_value");
    expect(storeTool).toBeDefined();
    expect(storeTool!.inputSchema).toBeDefined();
    expect(storeTool!.inputSchema.properties).toHaveProperty("key");
    expect(storeTool!.inputSchema.properties).toHaveProperty("value");
  });

  // --------------------------------------------------------------------------
  // store_value
  // --------------------------------------------------------------------------

  test("store_value persists a key-value pair", async () => {
    const result = await client.callTool({
      name: "store_value",
      arguments: { key: "fruit", value: "apple" },
    });

    expect(result.isError).toBeFalsy();
    const text = (result.content as Array<{ type: string; text: string }>)[0].text;
    expect(text).toContain("Stored key");
    expect(text).toContain("fruit");
  });

  test("store_value overwrites existing key", async () => {
    await client.callTool({
      name: "store_value",
      arguments: { key: "fruit", value: "banana" },
    });

    const result = await client.callTool({
      name: "get_value",
      arguments: { key: "fruit" },
    });

    const text = (result.content as Array<{ type: string; text: string }>)[0].text;
    expect(text).toBe("banana");
  });

  // --------------------------------------------------------------------------
  // get_value
  // --------------------------------------------------------------------------

  test("get_value retrieves stored data", async () => {
    await client.callTool({
      name: "store_value",
      arguments: { key: "color", value: "blue" },
    });

    const result = await client.callTool({
      name: "get_value",
      arguments: { key: "color" },
    });

    expect(result.isError).toBeFalsy();
    const text = (result.content as Array<{ type: string; text: string }>)[0].text;
    expect(text).toBe("blue");
  });

  test("get_value returns error for missing key", async () => {
    const result = await client.callTool({
      name: "get_value",
      arguments: { key: "nonexistent" },
    });

    expect(result.isError).toBe(true);
    const text = (result.content as Array<{ type: string; text: string }>)[0].text;
    expect(text).toContain("not found");
  });

  // --------------------------------------------------------------------------
  // list_keys
  // --------------------------------------------------------------------------

  test("list_keys returns all stored keys", async () => {
    // Store a few values to ensure we have data
    await client.callTool({
      name: "store_value",
      arguments: { key: "alpha", value: "1" },
    });
    await client.callTool({
      name: "store_value",
      arguments: { key: "beta", value: "2" },
    });

    const result = await client.callTool({
      name: "list_keys",
      arguments: {},
    });

    expect(result.isError).toBeFalsy();
    const text = (result.content as Array<{ type: string; text: string }>)[0].text;
    const keys: string[] = JSON.parse(text);
    expect(keys).toContain("alpha");
    expect(keys).toContain("beta");
  });

  test("list_keys returns sorted keys", async () => {
    const result = await client.callTool({
      name: "list_keys",
      arguments: {},
    });

    const text = (result.content as Array<{ type: string; text: string }>)[0].text;
    const keys: string[] = JSON.parse(text);
    const sorted = [...keys].sort();
    expect(keys).toEqual(sorted);
  });
});
