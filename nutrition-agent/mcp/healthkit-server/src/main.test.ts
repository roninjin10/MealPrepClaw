import { describe, test, expect, beforeAll, afterAll, beforeEach } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { join } from "node:path";
import { Storage } from "./storage";
import { createHttpApp } from "./http";
import type { DailyHealth } from "../../../schemas/health-summary";

// ── Helpers ─────────────────────────────────────────────────────────

function makeSummary(overrides: Partial<DailyHealth> = {}): DailyHealth {
  return {
    person_id: "alice",
    date: "2025-04-01",
    active_kcal: 350,
    basal_kcal: 1500,
    steps: 8000,
    exercise_minutes: 30,
    workouts: [{ type: "running", minutes: 30, estimated_kcal: 300 }],
    weight_kg: 65.5,
    ...overrides,
  };
}

// ── Storage Tests ───────────────────────────────────────────────────

describe("Storage", () => {
  let storage: Storage;

  beforeEach(() => {
    storage = new Storage({ dbPath: ":memory:" });
  });

  test("upsert and queryDay", () => {
    const summary = makeSummary();
    storage.upsert(summary);

    const result = storage.queryDay("alice", "2025-04-01");
    expect(result).not.toBeNull();
    expect(result!.person_id).toBe("alice");
    expect(result!.active_kcal).toBe(350);
    expect(result!.basal_kcal).toBe(1500);
    expect(result!.steps).toBe(8000);
    expect(result!.exercise_minutes).toBe(30);
    expect(result!.weight_kg).toBe(65.5);
    expect(result!.workouts).toEqual([
      { type: "running", minutes: 30, estimated_kcal: 300 },
    ]);
  });

  test("upsert overwrites existing data", () => {
    storage.upsert(makeSummary({ steps: 5000 }));
    storage.upsert(makeSummary({ steps: 12000 }));

    const result = storage.queryDay("alice", "2025-04-01");
    expect(result!.steps).toBe(12000);
  });

  test("queryDay returns null for missing data", () => {
    const result = storage.queryDay("alice", "2099-01-01");
    expect(result).toBeNull();
  });

  test("queryRange returns ordered results", () => {
    storage.upsert(makeSummary({ date: "2025-04-03", steps: 3000 }));
    storage.upsert(makeSummary({ date: "2025-04-01", steps: 1000 }));
    storage.upsert(makeSummary({ date: "2025-04-02", steps: 2000 }));

    const results = storage.queryRange("alice", "2025-04-01", "2025-04-03");
    expect(results).toHaveLength(3);
    expect(results[0].date).toBe("2025-04-01");
    expect(results[1].date).toBe("2025-04-02");
    expect(results[2].date).toBe("2025-04-03");
  });

  test("queryRange filters by date range", () => {
    storage.upsert(makeSummary({ date: "2025-04-01" }));
    storage.upsert(makeSummary({ date: "2025-04-05" }));
    storage.upsert(makeSummary({ date: "2025-04-10" }));

    const results = storage.queryRange("alice", "2025-04-01", "2025-04-07");
    expect(results).toHaveLength(2);
  });

  test("listPersons returns person info", () => {
    storage.upsert(makeSummary({ person_id: "alice", date: "2025-04-01" }));
    storage.upsert(makeSummary({ person_id: "alice", date: "2025-04-02" }));
    storage.upsert(makeSummary({ person_id: "bob", date: "2025-04-01" }));

    const persons = storage.listPersons();
    expect(persons).toHaveLength(2);

    const alice = persons.find((p) => p.person_id === "alice");
    expect(alice).toBeDefined();
    expect(alice!.day_count).toBe(2);
    expect(alice!.earliest_date).toBe("2025-04-01");
    expect(alice!.latest_date).toBe("2025-04-02");
  });

  test("listPersons returns empty array when no data", () => {
    const persons = storage.listPersons();
    expect(persons).toEqual([]);
  });

  test("aggregate produces correct weekly averages", () => {
    storage.upsert(
      makeSummary({
        date: "2025-04-01",
        active_kcal: 300,
        basal_kcal: 1500,
        steps: 8000,
        exercise_minutes: 30,
        weight_kg: 70,
        workouts: [{ type: "running", minutes: 30, estimated_kcal: 300 }],
      }),
    );
    storage.upsert(
      makeSummary({
        date: "2025-04-02",
        active_kcal: 400,
        basal_kcal: 1500,
        steps: 10000,
        exercise_minutes: 45,
        weight_kg: 69.5,
        workouts: [
          { type: "cycling", minutes: 45, estimated_kcal: 400 },
          { type: "yoga", minutes: 20, estimated_kcal: 100 },
        ],
      }),
    );
    storage.upsert(
      makeSummary({
        date: "2025-04-03",
        active_kcal: 200,
        basal_kcal: 1500,
        steps: 6000,
        exercise_minutes: 15,
        weight_kg: undefined,
        workouts: [],
      }),
    );

    const summary = storage.aggregate("alice", "2025-04-01", "2025-04-07");
    expect(summary).not.toBeNull();
    expect(summary!.person_id).toBe("alice");
    expect(summary!.period_start).toBe("2025-04-01");
    expect(summary!.period_end).toBe("2025-04-07");
    expect(summary!.avg_active_kcal).toBe(Math.round((300 + 400 + 200) / 3));
    expect(summary!.avg_basal_kcal).toBe(1500);
    expect(summary!.avg_total_kcal).toBe(Math.round((1800 + 1900 + 1700) / 3));
    expect(summary!.avg_steps).toBe(8000);
    expect(summary!.avg_exercise_minutes).toBe(30);
    expect(summary!.workout_count).toBe(3); // 1 + 2 + 0
    // Weight trend = last recorded weight (69.5 on Apr 2; Apr 3 has none)
    expect(summary!.weight_trend_kg).toBe(69.5);
    expect(summary!.days).toHaveLength(3);
  });

  test("aggregate returns null for empty range", () => {
    const summary = storage.aggregate("alice", "2025-04-01", "2025-04-07");
    expect(summary).toBeNull();
  });

  test("idempotency key check and store", () => {
    expect(storage.checkIdempotencyKey("key-1")).toBeNull();
    storage.storeIdempotencyKey("key-1", '{"status":"stored"}');
    expect(storage.checkIdempotencyKey("key-1")).toBe('{"status":"stored"}');
  });

  test("upsert stores device_id metadata", () => {
    storage.upsert(makeSummary(), "iphone-abc-123");
    const row = storage.db
      .query("SELECT device_id FROM daily_health WHERE person_id = ?1 AND date = ?2")
      .get("alice", "2025-04-01") as { device_id: string } | null;
    expect(row).not.toBeNull();
    expect(row!.device_id).toBe("iphone-abc-123");
  });

  test("upsertBatch stores multiple summaries in a transaction", () => {
    const summaries = [
      makeSummary({ date: "2025-04-01" }),
      makeSummary({ date: "2025-04-02" }),
      makeSummary({ date: "2025-04-03" }),
    ];
    storage.upsertBatch(summaries);

    const results = storage.queryRange("alice", "2025-04-01", "2025-04-03");
    expect(results).toHaveLength(3);
  });
});

// ── HTTP Tests ──────────────────────────────────────────────────────

describe("HTTP", () => {
  let storage: Storage;
  let app: ReturnType<typeof createHttpApp>;
  const TEST_TOKEN = "test-bearer-token";

  beforeEach(() => {
    storage = new Storage({ dbPath: ":memory:" });
    app = createHttpApp({ storage, bearerToken: TEST_TOKEN });
  });

  function req(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Request {
    const init: RequestInit = {
      method,
      headers: {
        "Content-Type": "application/json",
        ...headers,
      },
    };
    if (body !== undefined) {
      init.body = JSON.stringify(body);
    }
    return new Request(`http://localhost${path}`, init);
  }

  function authReq(
    method: string,
    path: string,
    body?: unknown,
    extraHeaders: Record<string, string> = {},
  ): Request {
    return req(method, path, body, {
      Authorization: `Bearer ${TEST_TOKEN}`,
      ...extraHeaders,
    });
  }

  test("GET /health returns ok", async () => {
    const res = await app.fetch(req("GET", "/health"));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("ok");
    expect(json.server).toBe("healthkit-server");
  });

  test("POST /v1/daily-summaries requires auth", async () => {
    const res = await app.fetch(
      req("POST", "/v1/daily-summaries", {
        summary: makeSummary(),
      }),
    );
    expect(res.status).toBe(401);
  });

  test("POST /v1/daily-summaries stores a summary", async () => {
    const res = await app.fetch(
      authReq("POST", "/v1/daily-summaries", {
        summary: makeSummary(),
        source: { device_id: "iphone-1" },
      }),
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("stored");
    expect(json.person_id).toBe("alice");
    expect(json.date).toBe("2025-04-01");

    // Verify in storage
    const day = storage.queryDay("alice", "2025-04-01");
    expect(day).not.toBeNull();
    expect(day!.steps).toBe(8000);
  });

  test("POST /v1/daily-summaries validates body", async () => {
    const res = await app.fetch(
      authReq("POST", "/v1/daily-summaries", {
        summary: { person_id: "alice" }, // missing required fields
      }),
    );
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.status).toBe("validation_error");
    expect(json.errors.length).toBeGreaterThan(0);
  });

  test("POST /v1/daily-summaries handles invalid JSON", async () => {
    const res = await app.fetch(
      new Request("http://localhost/v1/daily-summaries", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${TEST_TOKEN}`,
        },
        body: "not json{{{",
      }),
    );
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.status).toBe("error");
    expect(json.message).toContain("Invalid JSON");
  });

  test("POST /v1/daily-summaries idempotency key", async () => {
    const body = { summary: makeSummary() };
    const res1 = await app.fetch(
      authReq("POST", "/v1/daily-summaries", body, {
        "Idempotency-Key": "idem-1",
      }),
    );
    expect(res1.status).toBe(200);

    // Second request with same key returns cached response
    const res2 = await app.fetch(
      authReq("POST", "/v1/daily-summaries", body, {
        "Idempotency-Key": "idem-1",
      }),
    );
    expect(res2.status).toBe(200);
    const json2 = await res2.json();
    expect(json2.status).toBe("stored");
  });

  test("POST /v1/daily-summaries:batch stores multiple summaries", async () => {
    const summaries = [
      makeSummary({ date: "2025-04-01" }),
      makeSummary({ date: "2025-04-02" }),
      makeSummary({ date: "2025-04-03" }),
    ];
    const res = await app.fetch(
      authReq("POST", "/v1/daily-summaries:batch", {
        summaries,
        source: { device_id: "watch-1" },
      }),
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("stored");
    expect(json.count).toBe(3);

    // Verify all in storage
    const results = storage.queryRange("alice", "2025-04-01", "2025-04-03");
    expect(results).toHaveLength(3);
  });

  test("POST /v1/daily-summaries:batch rejects > 30 items", async () => {
    const summaries = Array.from({ length: 31 }, (_, i) => {
      const day = String(i + 1).padStart(2, "0");
      return makeSummary({ date: `2025-04-${day}` });
    });
    const res = await app.fetch(
      authReq("POST", "/v1/daily-summaries:batch", { summaries }),
    );
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.status).toBe("validation_error");
  });

  test("POST /v1/daily-summaries:batch requires auth", async () => {
    const res = await app.fetch(
      req("POST", "/v1/daily-summaries:batch", {
        summaries: [makeSummary()],
      }),
    );
    expect(res.status).toBe(401);
  });

  test("works without bearer token when not configured", async () => {
    const noAuthApp = createHttpApp({ storage: new Storage({ dbPath: ":memory:" }) });
    const res = await noAuthApp.fetch(
      req("POST", "/v1/daily-summaries", {
        summary: makeSummary(),
      }),
    );
    expect(res.status).toBe(200);
  });
});

// ── MCP Integration Tests ───────────────────────────────────────────

describe("MCP Integration", () => {
  let client: Client;
  let transport: StdioClientTransport;

  const SERVER_PATH = join(import.meta.dir, "main.ts");

  beforeAll(async () => {
    transport = new StdioClientTransport({
      command: "bun",
      args: ["run", SERVER_PATH],
      env: {
        ...(process.env as Record<string, string>),
        HEALTHKIT_DB_PATH: ":memory:",
        HEALTHKIT_HTTP_PORT: "0", // random port
      },
      stderr: "pipe",
    });

    client = new Client({ name: "test-client", version: "0.1.0" });
    await client.connect(transport);
  });

  afterAll(async () => {
    await client.close();
  });

  test("lists all four tools", async () => {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
    expect(names).toEqual([
      "health.get_daily",
      "health.get_weekly_summary",
      "health.list_persons",
      "health.receive_daily",
    ]);
  });

  test("tools have descriptions", async () => {
    const { tools } = await client.listTools();
    for (const tool of tools) {
      expect(tool.description).toBeTruthy();
    }
  });

  test("health.receive_daily stores data", async () => {
    const result = await client.callTool({
      name: "health.receive_daily",
      arguments: {
        summary: makeSummary({ person_id: "mcp-test", date: "2025-04-01" }),
        device_id: "test-device",
      },
    });

    expect(result.isError).toBeFalsy();
    const text = (result.content as Array<{ type: string; text: string }>)[0]
      .text;
    const parsed = JSON.parse(text);
    expect(parsed.stored).toBe(true);
    expect(parsed.person_id).toBe("mcp-test");
    expect(parsed.date).toBe("2025-04-01");
  });

  test("health.get_daily retrieves stored data", async () => {
    // Store first
    await client.callTool({
      name: "health.receive_daily",
      arguments: {
        summary: makeSummary({
          person_id: "mcp-test-get",
          date: "2025-04-01",
          steps: 9999,
        }),
      },
    });

    const result = await client.callTool({
      name: "health.get_daily",
      arguments: { person_id: "mcp-test-get", date: "2025-04-01" },
    });

    expect(result.isError).toBeFalsy();
    const text = (result.content as Array<{ type: string; text: string }>)[0]
      .text;
    const parsed = JSON.parse(text);
    expect(parsed.status).toBe("found");
    expect(parsed.steps).toBe(9999);
  });

  test("health.get_daily returns not_found for missing data", async () => {
    const result = await client.callTool({
      name: "health.get_daily",
      arguments: { person_id: "nobody", date: "2099-01-01" },
    });

    const text = (result.content as Array<{ type: string; text: string }>)[0]
      .text;
    const parsed = JSON.parse(text);
    expect(parsed.status).toBe("not_found");
  });

  test("health.get_weekly_summary produces correct averages", async () => {
    // Store 3 days of data
    for (const [date, kcal, steps] of [
      ["2025-04-01", 300, 6000],
      ["2025-04-02", 400, 10000],
      ["2025-04-03", 500, 8000],
    ] as const) {
      await client.callTool({
        name: "health.receive_daily",
        arguments: {
          summary: makeSummary({
            person_id: "weekly-test",
            date,
            active_kcal: kcal,
            steps,
            weight_kg: 70,
          }),
        },
      });
    }

    const result = await client.callTool({
      name: "health.get_weekly_summary",
      arguments: {
        person_id: "weekly-test",
        period_start: "2025-04-01",
        period_end: "2025-04-07",
      },
    });

    expect(result.isError).toBeFalsy();
    const text = (result.content as Array<{ type: string; text: string }>)[0]
      .text;
    const summary = JSON.parse(text);
    expect(summary.avg_active_kcal).toBe(400); // (300+400+500)/3
    expect(summary.avg_steps).toBe(8000); // (6000+10000+8000)/3
    expect(summary.days).toHaveLength(3);
    expect(summary.weight_trend_kg).toBe(70);
  });

  test("health.get_weekly_summary returns no_data for empty range", async () => {
    const result = await client.callTool({
      name: "health.get_weekly_summary",
      arguments: {
        person_id: "empty",
        period_start: "2099-01-01",
        period_end: "2099-01-07",
      },
    });

    const text = (result.content as Array<{ type: string; text: string }>)[0]
      .text;
    const parsed = JSON.parse(text);
    expect(parsed.status).toBe("no_data");
  });

  test("health.list_persons returns stored persons", async () => {
    // Store data for a unique person
    await client.callTool({
      name: "health.receive_daily",
      arguments: {
        summary: makeSummary({
          person_id: "list-test-person",
          date: "2025-04-01",
        }),
      },
    });

    const result = await client.callTool({
      name: "health.list_persons",
      arguments: {},
    });

    const text = (result.content as Array<{ type: string; text: string }>)[0]
      .text;
    const parsed = JSON.parse(text);
    expect(parsed.count).toBeGreaterThan(0);
    const person = parsed.persons.find(
      (p: { person_id: string }) => p.person_id === "list-test-person",
    );
    expect(person).toBeDefined();
    expect(person.day_count).toBe(1);
  });
});
