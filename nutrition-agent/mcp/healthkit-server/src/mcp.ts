/**
 * MCP tool registration for the HealthKit server.
 *
 * Registers tools using McpServer.registerTool() with Zod input schemas.
 * Uses StdioServerTransport for sidecar execution.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { dailyHealthSchema } from "./validation";
import type { Storage } from "./storage";

export function createMcpServer(storage: Storage): McpServer {
  const server = new McpServer({
    name: "healthkit-server",
    version: "0.2.0",
  });

  // ── health.receive_daily ────────────────────────────────────────

  server.registerTool(
    "health.receive_daily",
    {
      description:
        "Receive and persist a daily health summary from a person's companion app",
      inputSchema: {
        summary: dailyHealthSchema,
        device_id: z.string().optional().describe("Device identifier for audit trail"),
      },
    },
    async ({ summary, device_id }) => {
      try {
        const parsed = dailyHealthSchema.parse(summary);
        storage.upsert(parsed, device_id);

        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({
                stored: true,
                person_id: parsed.person_id,
                date: parsed.date,
                active_kcal: parsed.active_kcal,
                basal_kcal: parsed.basal_kcal,
                total_kcal: parsed.active_kcal + parsed.basal_kcal,
                steps: parsed.steps,
              }),
            },
          ],
        };
      } catch (err) {
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({
                stored: false,
                error: err instanceof Error ? err.message : String(err),
              }),
            },
          ],
          isError: true,
        };
      }
    },
  );

  // ── health.get_daily ────────────────────────────────────────────

  server.registerTool(
    "health.get_daily",
    {
      description: "Get health data for a specific person on a specific date",
      inputSchema: {
        person_id: z.string().describe("Person identifier"),
        date: z.string().describe("Date in YYYY-MM-DD format"),
      },
    },
    async ({ person_id, date }) => {
      const day = storage.queryDay(person_id, date);

      if (!day) {
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({
                status: "not_found",
                person_id,
                date,
                message: `No health data for ${person_id} on ${date}`,
              }),
            },
          ],
        };
      }

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({
              status: "found",
              ...day,
              total_kcal: day.active_kcal + day.basal_kcal,
            }),
          },
        ],
      };
    },
  );

  // ── health.get_weekly_summary ───────────────────────────────────

  server.registerTool(
    "health.get_weekly_summary",
    {
      description:
        "Get aggregated health summary for a person over a date range",
      inputSchema: {
        person_id: z.string().describe("Person identifier"),
        period_start: z.string().describe("Start date YYYY-MM-DD (inclusive)"),
        period_end: z.string().describe("End date YYYY-MM-DD (inclusive)"),
      },
    },
    async ({ person_id, period_start, period_end }) => {
      const summary = storage.aggregate(person_id, period_start, period_end);

      if (!summary) {
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({
                status: "no_data",
                person_id,
                period_start,
                period_end,
                message: `No health data for ${person_id} in range ${period_start} to ${period_end}`,
              }),
            },
          ],
        };
      }

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(summary),
          },
        ],
      };
    },
  );

  // ── health.list_persons ─────────────────────────────────────────

  server.registerTool(
    "health.list_persons",
    {
      description:
        "List all persons who have submitted health data, with date range and day count",
    },
    async () => {
      const persons = storage.listPersons();

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({
              count: persons.length,
              persons: persons.map((p) => ({
                person_id: p.person_id,
                earliest_date: p.earliest_date,
                latest_date: p.latest_date,
                day_count: p.day_count,
              })),
            }),
          },
        ],
      };
    },
  );

  return server;
}
