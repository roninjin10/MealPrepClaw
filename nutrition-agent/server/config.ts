const DEFAULT_CORS_ALLOWED_ORIGINS = [
  "null",
  "capacitor://localhost",
  "http://localhost",
  "http://127.0.0.1",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
];

function parseIntegerEnv(name: string, fallback: number, min = 1): number {
  const raw = process.env[name];
  if (!raw) return fallback;

  const value = Number(raw);
  if (!Number.isFinite(value) || !Number.isInteger(value) || value < min) {
    console.warn(`[config] Invalid ${name}="${raw}", falling back to ${fallback}`);
    return fallback;
  }

  return value;
}

export const SERVER_NAME = "nutrition-agent";
export const SERVER_VERSION = process.env.SERVER_VERSION ?? "0.1.0";
export const SERVER_STARTED_AT = Date.now();

export const PORT = parseIntegerEnv("PORT", 3000);
export const DATA_DIR = process.env.DATA_DIR ?? "./data";
export const TIMEZONE = (() => {
  const tz = process.env.TZ ?? "UTC";
  try {
    // Validate that the timezone is a recognized IANA timezone
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return tz;
  } catch {
    console.warn(`[config] Invalid TIMEZONE="${tz}", falling back to UTC`);
    return "UTC";
  }
})();

export const CORS_ALLOWED_ORIGINS = Array.from(
  new Set(
    (process.env.CORS_ALLOWED_ORIGINS?.split(",") ?? DEFAULT_CORS_ALLOWED_ORIGINS)
      .map((origin) => origin.trim())
      .filter(Boolean),
  ),
);

export const RATE_LIMIT_MAX_REQUESTS = parseIntegerEnv("RATE_LIMIT_MAX_REQUESTS", 100);
export const RATE_LIMIT_WINDOW_MS = parseIntegerEnv("RATE_LIMIT_WINDOW_MS", 60_000);
export const MAX_REQUEST_BODY_BYTES = parseIntegerEnv("MAX_REQUEST_BODY_BYTES", 10 * 1024 * 1024);

export const WS_MAX_MESSAGE_SIZE = parseIntegerEnv("WS_MAX_MESSAGE_SIZE", 64 * 1024);
export const WS_MAX_CONNECTIONS = parseIntegerEnv("WS_MAX_CONNECTIONS", 50);
export const WS_MAX_CONNECTIONS_PER_HOUSEHOLD = parseIntegerEnv("WS_MAX_CONNECTIONS_PER_HOUSEHOLD", 10);
