/**
 * Hono HTTP server for companion app endpoints.
 *
 * Provides:
 *   POST /v1/daily-summaries       — single day upload
 *   POST /v1/daily-summaries:batch — batch upload (up to 30 days)
 *   GET  /health                   — health check
 *
 * Security: Bearer auth, request body size limits, input validation,
 * idempotency-key support, consistent error envelopes.
 */

import { Hono } from "hono";
import { z } from "zod";
import type { Context } from "hono";
import type { Storage } from "./storage";
import {
  batchUploadSchema,
  dailyUploadSchema,
  formatZodError,
} from "./validation";

const MAX_BODY_SIZE = 512 * 1024; // 512 KB

export interface HttpServerOptions {
  storage: Storage;
  bearerToken?: string;
  port?: number;
}

/**
 * Safely parse JSON from a raw body string, enforcing size limits.
 * Returns the parsed body or a Response on error.
 */
async function parseJsonBody(
  c: Context,
  rawBody: string,
): Promise<unknown | Response> {
  if (rawBody.length > MAX_BODY_SIZE) {
    return c.json({ status: "error", message: "Request body too large" }, 413);
  }
  try {
    return JSON.parse(rawBody);
  } catch {
    return c.json({ status: "error", message: "Invalid JSON" }, 400);
  }
}

function isResponse(v: unknown): v is Response {
  return v instanceof Response;
}

export function createHttpApp(opts: HttpServerOptions): Hono {
  const { storage, bearerToken } = opts;
  const app = new Hono();

  // ── Middleware: body size guard ──────────────────────────────────

  app.use("*", async (c, next) => {
    const contentLength = c.req.header("content-length");
    if (contentLength && parseInt(contentLength, 10) > MAX_BODY_SIZE) {
      return c.json(
        { status: "error", message: "Request body too large" },
        413,
      );
    }
    await next();
  });

  // ── Bearer auth check (called inline, not as middleware) ────────

  function checkAuth(c: Context): Response | null {
    if (!bearerToken) return null;
    const authHeader = c.req.header("authorization");
    if (!authHeader || authHeader !== `Bearer ${bearerToken}`) {
      return c.json({ status: "error", message: "Unauthorized" }, 401);
    }
    return null;
  }

  // ── GET /health ─────────────────────────────────────────────────

  app.get("/health", (c) => {
    return c.json({ status: "ok", server: "healthkit-server" });
  });

  // ── POST /v1/daily-summaries ────────────────────────────────────

  app.post("/v1/daily-summaries", async (c) => {
    const authErr = checkAuth(c);
    if (authErr) return authErr;

    try {
      const idempotencyKey = c.req.header("idempotency-key");
      if (idempotencyKey) {
        const cached = storage.checkIdempotencyKey(idempotencyKey);
        if (cached) {
          return c.json(JSON.parse(cached), 200);
        }
      }

      const rawBody = await c.req.text();
      const body = await parseJsonBody(c, rawBody);
      if (isResponse(body)) return body;

      const parsed = dailyUploadSchema.parse(body);
      const deviceId = parsed.source?.device_id;
      storage.upsert(parsed.summary, deviceId);

      const response = {
        status: "stored",
        person_id: parsed.summary.person_id,
        date: parsed.summary.date,
      };

      if (idempotencyKey) {
        try {
          storage.storeIdempotencyKey(
            idempotencyKey,
            JSON.stringify(response),
          );
        } catch {
          // Key already exists (race condition) — fine, idempotent
        }
      }

      return c.json(response, 200);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return c.json(
          { status: "validation_error", errors: formatZodError(err) },
          400,
        );
      }
      return c.json(
        {
          status: "error",
          message: err instanceof Error ? err.message : String(err),
        },
        400,
      );
    }
  });

  // ── Catch-all POST for /v1/* to handle colon-routes ─────────────
  // Hono treats colons as param markers, so /v1/daily-summaries:batch
  // cannot be registered directly. We use a wildcard and match the
  // decoded pathname ourselves.

  app.post("/v1/:path", async (c) => {
    const url = new URL(c.req.url);
    const pathname = decodeURIComponent(url.pathname);

    if (pathname === "/v1/daily-summaries:batch") {
      const authErr = checkAuth(c);
      if (authErr) return authErr;

      try {
        const idempotencyKey = c.req.header("idempotency-key");
        if (idempotencyKey) {
          const cached = storage.checkIdempotencyKey(idempotencyKey);
          if (cached) {
            return c.json(JSON.parse(cached), 200);
          }
        }

        const rawBody = await c.req.text();
        const body = await parseJsonBody(c, rawBody);
        if (isResponse(body)) return body;

        const parsed = batchUploadSchema.parse(body);
        const deviceId = parsed.source?.device_id;
        storage.upsertBatch(parsed.summaries, deviceId);

        const response = {
          status: "stored",
          count: parsed.summaries.length,
        };

        if (idempotencyKey) {
          try {
            storage.storeIdempotencyKey(
              idempotencyKey,
              JSON.stringify(response),
            );
          } catch {
            // Key already exists — idempotent
          }
        }

        return c.json(response, 200);
      } catch (err) {
        if (err instanceof z.ZodError) {
          return c.json(
            { status: "validation_error", errors: formatZodError(err) },
            400,
          );
        }
        return c.json(
          {
            status: "error",
            message: err instanceof Error ? err.message : String(err),
          },
          400,
        );
      }
    }

    return c.json({ status: "error", message: "Not Found" }, 404);
  });

  return app;
}

export function startHttpServer(
  app: Hono,
  port: number,
): ReturnType<typeof Bun.serve> {
  return Bun.serve({
    port,
    fetch: app.fetch,
  });
}
