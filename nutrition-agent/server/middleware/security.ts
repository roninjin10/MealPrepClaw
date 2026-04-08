/**
 * Security middleware and helpers for the nutrition-agent server.
 */

import type { MiddlewareHandler } from "hono";
import { createHash } from "node:crypto";
import {
  MAX_REQUEST_BODY_BYTES,
  RATE_LIMIT_MAX_REQUESTS,
  RATE_LIMIT_WINDOW_MS,
  WS_MAX_CONNECTIONS,
  WS_MAX_CONNECTIONS_PER_HOUSEHOLD,
  WS_MAX_MESSAGE_SIZE,
} from "../config.ts";
import { jsonError, middlewareWithErrorHandling } from "../http.ts";

type HeaderReader = {
  header: (name: string) => string | undefined;
};

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const rateLimitStore = new Map<string, RateLimitEntry>();
const cleanupInterval = setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of rateLimitStore) {
    if (entry.resetAt <= now) {
      rateLimitStore.delete(key);
    }
  }
}, RATE_LIMIT_WINDOW_MS);
cleanupInterval.unref?.();

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function verifyToken(token: string, storedHash: string): boolean {
  const candidateHash = hashToken(token);
  if (candidateHash.length !== storedHash.length) return false;

  let result = 0;
  for (let i = 0; i < candidateHash.length; i++) {
    result |= candidateHash.charCodeAt(i) ^ storedHash.charCodeAt(i);
  }

  return result === 0;
}

export function tokenExpiresAt(): string {
  const date = new Date();
  date.setDate(date.getDate() + 90);
  return date.toISOString().replace("T", " ").replace("Z", "");
}

export function sanitizeFilename(name: string): string {
  const basename = name.split(/[/\\]/).pop() ?? "";
  const cleaned = basename.replace(/[^a-zA-Z0-9._-]/g, "");
  const noHidden = cleaned.replace(/^\.+/, "");
  return noHidden || crypto.randomUUID();
}

export function safeImageExtension(filename: string): string {
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  const allowed = new Set(["jpg", "jpeg", "png", "webp", "heic", "heif"]);
  return allowed.has(ext) ? ext : "jpg";
}

export function getClientIp(req: HeaderReader): string {
  const forwarded = req.header("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0]?.trim() || "unknown";
  }

  return (
    req.header("cf-connecting-ip")
    ?? req.header("fly-client-ip")
    ?? req.header("x-real-ip")
    ?? "unknown"
  );
}

export function rateLimiter(
  maxRequests = RATE_LIMIT_MAX_REQUESTS,
  windowMs = RATE_LIMIT_WINDOW_MS,
): MiddlewareHandler {
  return middlewareWithErrorHandling("rateLimiter", async (c, next) => {
    const ip = getClientIp(c.req);
    const now = Date.now();

    let entry = rateLimitStore.get(ip);
    if (!entry || entry.resetAt <= now) {
      entry = {
        count: 0,
        resetAt: now + windowMs,
      };
    }

    entry.count += 1;
    rateLimitStore.set(ip, entry);

    const remaining = Math.max(0, maxRequests - entry.count);
    const retryAfterSeconds = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));

    c.header("X-RateLimit-Limit", String(maxRequests));
    c.header("X-RateLimit-Remaining", String(remaining));
    c.header("X-RateLimit-Reset", String(Math.ceil(entry.resetAt / 1000)));

    if (entry.count > maxRequests) {
      c.header("Retry-After", String(retryAfterSeconds));
      return jsonError(c, 429, "rate_limited", "Too many requests", {
        retry_after_seconds: retryAfterSeconds,
      });
    }

    await next();
  });
}

export function requestLogger(): MiddlewareHandler {
  return middlewareWithErrorHandling("requestLogger", async (c, next) => {
    const startedAt = performance.now();

    try {
      await next();
    } finally {
      const durationMs = Math.round((performance.now() - startedAt) * 100) / 100;
      console.log(`[http] ${c.req.method} ${c.req.path} ${c.res.status} ${durationMs}ms`);
    }
  });
}

export function securityHeaders(): MiddlewareHandler {
  return middlewareWithErrorHandling("securityHeaders", async (c, next) => {
    c.header("X-Content-Type-Options", "nosniff");
    c.header("X-Frame-Options", "DENY");
    c.header("Referrer-Policy", "strict-origin-when-cross-origin");
    c.header("Cache-Control", "no-store");
    c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    await next();
  });
}

export function maxBodySize(maxBytes = MAX_REQUEST_BODY_BYTES): MiddlewareHandler {
  return middlewareWithErrorHandling("maxBodySize", async (c, next) => {
    if (["POST", "PUT", "PATCH"].includes(c.req.method)) {
      const contentLength = c.req.header("content-length");
      if (contentLength && Number(contentLength) > maxBytes) {
        return jsonError(c, 413, "payload_too_large", "Request body too large", {
          max_bytes: maxBytes,
        });
      }
    }

    await next();
  });
}

export { WS_MAX_CONNECTIONS, WS_MAX_CONNECTIONS_PER_HOUSEHOLD, WS_MAX_MESSAGE_SIZE };

export function countHouseholdConnections(
  clients: Map<string, { householdId: string }>,
  householdId: string,
): number {
  let count = 0;
  for (const [, client] of clients) {
    if (client.householdId === householdId) {
      count += 1;
    }
  }

  return count;
}
