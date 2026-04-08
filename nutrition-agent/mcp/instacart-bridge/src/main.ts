import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { InstacartApiClient } from "./api-client.ts";
import { InstacartCache } from "./cache.ts";
import { createInstacartMcpServer } from "./mcp.ts";

const DEFAULT_BASE_URL = "https://connect.instacart.com/idp/v1/";
const DEFAULT_CACHE_DB_PATH = "./data/instacart-cache.db";

export interface InstacartBridgeConfig {
  apiKey?: string;
  baseUrl: string;
  cacheDbPath: string;
  cacheTtlHours: number;
  maxRetries: number;
  retryBaseDelayMs: number;
  countryCode: string;
}

export interface InstacartBridgeRuntime {
  config: InstacartBridgeConfig;
  client: InstacartApiClient;
  cache: InstacartCache;
  server: ReturnType<typeof createInstacartMcpServer>;
  close: () => Promise<void>;
}

export function loadInstacartBridgeConfig(
  env: NodeJS.ProcessEnv = process.env,
): InstacartBridgeConfig {
  return {
    apiKey: env.INSTACART_API_KEY,
    baseUrl: env.INSTACART_BASE_URL ?? DEFAULT_BASE_URL,
    cacheDbPath: env.INSTACART_CACHE_DB_PATH ?? DEFAULT_CACHE_DB_PATH,
    cacheTtlHours: numberFromEnv(env.INSTACART_CACHE_TTL_HOURS, 24),
    maxRetries: numberFromEnv(env.INSTACART_MAX_RETRIES, 2),
    retryBaseDelayMs: numberFromEnv(env.INSTACART_RETRY_BASE_DELAY_MS, 250),
    countryCode: env.INSTACART_COUNTRY_CODE ?? "US",
  };
}

export function createInstacartBridgeRuntime(
  config = loadInstacartBridgeConfig(),
): InstacartBridgeRuntime {
  const cache = new InstacartCache({
    dbPath: config.cacheDbPath,
    defaultTtlHours: config.cacheTtlHours,
  });

  const client = new InstacartApiClient({
    apiKey: config.apiKey,
    baseUrl: config.baseUrl,
    maxRetries: config.maxRetries,
    retryBaseDelayMs: config.retryBaseDelayMs,
    countryCode: config.countryCode,
  });

  const server = createInstacartMcpServer({
    client,
    cache,
  });

  return {
    config,
    client,
    cache,
    server,
    close: async () => {
      try {
        await server.close();
      } finally {
        cache.close();
      }
    },
  };
}

export async function main(): Promise<void> {
  const runtime = createInstacartBridgeRuntime();
  const transport = new StdioServerTransport();

  registerShutdownHandlers(runtime);
  await runtime.server.connect(transport);
}

function registerShutdownHandlers(runtime: InstacartBridgeRuntime): void {
  let closed = false;

  const shutdown = async () => {
    if (closed) {
      return;
    }
    closed = true;
    await runtime.close();
    process.exit(0);
  };

  process.once("SIGINT", () => {
    void shutdown();
  });
  process.once("SIGTERM", () => {
    void shutdown();
  });
}

function numberFromEnv(value: string | undefined, fallback: number): number {
  if (!value) {
    return fallback;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

if (import.meta.main) {
  await main();
}
