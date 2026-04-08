/**
 * Test setup: mock tool implementations that return realistic but deterministic data.
 *
 * Since smithers-orchestrator's `runWorkflow` test utilities may not be available,
 * we mock the MCP tool layer directly and test components by validating their
 * output schemas against deterministic fixture data.
 */

import { mockHealthTools, type HealthToolRegistry } from "./mocks/health-tools";
import { mockInstacartTools, type InstacartToolRegistry } from "./mocks/instacart-tools";
import { mockVisionTools, type VisionToolRegistry } from "./mocks/vision-tools";

// ---------------------------------------------------------------------------
// Mock preferences
// ---------------------------------------------------------------------------
export const mockPreferences = {
  "person-1": {
    dietary_restrictions: ["gluten-free"],
    cuisine_preferences: ["mediterranean", "japanese"],
    disliked_ingredients: ["cilantro", "blue cheese"],
    budget_weekly: 150,
    max_prep_time_minutes: 45,
  },
  "person-2": {
    dietary_restrictions: [],
    cuisine_preferences: ["italian", "mexican"],
    disliked_ingredients: ["anchovies"],
    budget_weekly: 120,
    max_prep_time_minutes: 30,
  },
} as const;

// ---------------------------------------------------------------------------
// Mock pantry state
// ---------------------------------------------------------------------------
export const mockPantryState = {
  items: [
    { name: "Brown rice", quantity: "2", unit: "lbs", category: "grains", expiry_date: "2026-04-20", days_until_expiry: 13 },
    { name: "Chicken breast", quantity: "1.5", unit: "lbs", category: "protein", expiry_date: "2026-04-10", days_until_expiry: 3 },
    { name: "Olive oil", quantity: "500", unit: "ml", category: "oils", expiry_date: "2026-10-01", days_until_expiry: 177 },
    { name: "Broccoli", quantity: "1", unit: "head", category: "vegetables", expiry_date: "2026-04-12", days_until_expiry: 5 },
    { name: "Greek yogurt", quantity: "2", unit: "cups", category: "dairy", expiry_date: "2026-04-14", days_until_expiry: 7 },
    { name: "Eggs", quantity: "8", unit: "count", category: "protein", expiry_date: "2026-04-21", days_until_expiry: 14 },
    { name: "Sweet potatoes", quantity: "3", unit: "count", category: "vegetables", expiry_date: "2026-04-18", days_until_expiry: 11 },
    { name: "Almonds", quantity: "200", unit: "g", category: "nuts", expiry_date: "2026-06-15", days_until_expiry: 69 },
  ],
  expired_items: [
    {
      name: "Spinach",
      quantity: "1",
      unit: "bag",
      category: "vegetables",
      expiry_date: "2026-04-05",
      days_until_expiry: -2,
      expired_since: "2026-04-05",
    },
  ],
  low_stock_items: [
    {
      name: "Chicken breast",
      quantity: "1.5",
      unit: "lbs",
      category: "protein",
      expiry_date: "2026-04-10",
      days_until_expiry: 3,
      restock_suggested: true,
    },
  ],
  leftover_status: {
    has_leftovers: true,
    leftover_items: [
      {
        name: "Grilled chicken salad",
        quantity: "1 serving",
        prepared_date: "2026-04-06",
        use_by: "2026-04-09",
      },
    ],
  },
} as const;

// ---------------------------------------------------------------------------
// Unified tool registry — combines all mock tool namespaces
// ---------------------------------------------------------------------------
export type ToolRegistry = HealthToolRegistry & InstacartToolRegistry & VisionToolRegistry;

export function createMockToolRegistry(): ToolRegistry {
  return {
    ...mockHealthTools,
    ...mockInstacartTools,
    ...mockVisionTools,
  };
}

/**
 * Simulate calling a tool by name with the given params.
 * Throws if the tool is not registered — catches misspelled tool names early.
 */
export function callTool(
  registry: ToolRegistry,
  toolName: string,
  params: Record<string, unknown>,
): unknown {
  const fn = (registry as Record<string, Function>)[toolName];
  if (!fn) {
    throw new Error(`Unknown tool: "${toolName}". Available: ${Object.keys(registry).join(", ")}`);
  }
  return fn(params);
}
