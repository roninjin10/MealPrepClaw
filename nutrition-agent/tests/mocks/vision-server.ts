// The MCP server runs in a separate process, so install the fixture there too.
import { usdaFetch } from "./usda";

globalThis.fetch = usdaFetch;
await import("../../mcp/vision-server/src/main");
