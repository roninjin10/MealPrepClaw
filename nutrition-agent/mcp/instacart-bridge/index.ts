export * from "./src/main.ts";

import { main } from "./src/main.ts";

if (import.meta.main) {
  await main();
}
