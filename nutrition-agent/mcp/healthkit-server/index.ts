/**
 * HealthKit MCP Server — Legacy entry point
 *
 * This file is preserved for backward compatibility.
 * The server has been refactored into modular files under src/.
 *
 * Use `src/main.ts` as the primary entry point.
 */

export { Storage } from "./src/storage";
export { createMcpServer } from "./src/mcp";
export { createHttpApp, startHttpServer } from "./src/http";
export {
  dailyHealthSchema,
  weeklyHealthSummarySchema,
  dailyUploadSchema,
  batchUploadSchema,
} from "./src/validation";
