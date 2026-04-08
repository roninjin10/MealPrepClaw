/**
 * Pantry routes — view and manage household pantry state.
 */

import { Hono } from "hono";
import { z } from "zod";
import { stmts } from "../db.ts";
import { dbAll, dbRun } from "../db-utils.ts";
import { ApiError, getErrorMessage, parseJsonBody, withErrorHandling } from "../http.ts";
import { authMiddleware, type AuthUser } from "./auth.ts";

type Env = { Variables: { user: AuthUser } };

interface PantryRow {
  id: string;
  household_id: string;
  item: string;
  qty: number;
  unit: string;
  category: string;
  expiry: string | null;
  opened: number;
  created_at: string;
  updated_at: string;
}

const pantry = new Hono<Env>();
pantry.use("*", authMiddleware);

const categoryEnum = z.enum([
  "protein", "produce", "dairy", "grain", "canned",
  "frozen", "condiment", "snack", "beverage", "other",
]);

const pantryItemSchema = z.object({
  item: z.string().min(1).max(500),
  qty: z.number().positive(),
  unit: z.string().min(1).max(50),
  category: categoryEnum.default("other"),
  expiry: z.string().date().optional(),
  opened: z.boolean().default(false),
});

const addItemSchema = z.object({
  items: z.array(pantryItemSchema).min(1).max(200),
});

const updateItemSchema = z.object({
  item: z.string().min(1).max(500).optional(),
  qty: z.number().positive().optional(),
  unit: z.string().min(1).max(50).optional(),
  category: categoryEnum.optional(),
  expiry: z.string().date().nullable().optional(),
  opened: z.boolean().optional(),
});

const scanSchema = z.object({
  description: z.string().min(1).max(5_000),
});

const scannedPantryItemsSchema = z.array(
  z.object({
    item: z.string().min(1).max(500),
    qty: z.number().positive(),
    unit: z.string().min(1).max(50),
    category: categoryEnum.catch("other"),
  }),
);

function getPantryItems(householdId: string): PantryRow[] {
  return dbAll(
    stmts.getPantryItems,
    "pantry.getPantryItems",
    householdId,
  ) as PantryRow[];
}

pantry.get("/", withErrorHandling<Env>("pantry.list", async (c) => {
  const user = c.get("user");
  const items = getPantryItems(user.household_id).map((row) => ({
    id: row.id,
    item: row.item,
    qty: row.qty,
    unit: row.unit,
    category: row.category,
    expiry: row.expiry,
    opened: Boolean(row.opened),
    created_at: row.created_at,
    updated_at: row.updated_at,
  }));

  return c.json({
    household_id: user.household_id,
    item_count: items.length,
    items,
  });
}));

pantry.post("/items", withErrorHandling<Env>("pantry.addItems", async (c) => {
  const user = c.get("user");
  const { items } = await parseJsonBody(c, addItemSchema);
  const created: Array<{ id: string; item: string }> = [];

  for (const item of items) {
    const id = crypto.randomUUID();
    dbRun(
      stmts.insertPantryItem,
      "pantry.addItems.insertPantryItem",
      id,
      user.household_id,
      item.item,
      item.qty,
      item.unit,
      item.category,
      item.expiry ?? null,
      item.opened ? 1 : 0,
    );
    created.push({ id, item: item.item });
  }

  return c.json({ status: "added", count: created.length, items: created }, 201);
}));

pantry.put("/items/:id", withErrorHandling<Env>("pantry.updateItem", async (c) => {
  const user = c.get("user");
  const itemId = c.req.param("id") ?? "";
  const updates = await parseJsonBody(c, updateItemSchema);
  const existing = getPantryItems(user.household_id).find((item) => item.id === itemId);

  if (!existing) {
    throw new ApiError(404, "pantry_item_not_found", "Item not found");
  }

  dbRun(
    stmts.updatePantryItem,
    "pantry.updateItem.updatePantryItem",
    itemId,
    updates.item ?? existing.item,
    updates.qty ?? existing.qty,
    updates.unit ?? existing.unit,
    updates.category ?? existing.category,
    updates.expiry !== undefined ? updates.expiry : existing.expiry,
    updates.opened !== undefined ? (updates.opened ? 1 : 0) : existing.opened,
  );

  return c.json({ status: "updated", id: itemId });
}));

pantry.delete("/items/:id", withErrorHandling<Env>("pantry.deleteItem", async (c) => {
  const user = c.get("user");
  const itemId = c.req.param("id") ?? "";
  const result = dbRun(
    stmts.deletePantryItem,
    "pantry.deleteItem.deletePantryItem",
    itemId,
    user.household_id,
  );

  if (result.changes === 0) {
    throw new ApiError(404, "pantry_item_not_found", "Item not found");
  }

  return c.json({ status: "deleted", id: itemId });
}));

pantry.post("/scan", withErrorHandling<Env>("pantry.scan", async (c) => {
  const user = c.get("user");
  const { description } = await parseJsonBody(c, scanSchema);
  const apiKey = process.env.ANTHROPIC_API_KEY;

  if (!apiKey) {
    throw new ApiError(503, "service_unavailable", "Anthropic integration is not configured");
  }

  let response: Response;
  try {
    response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: "claude-haiku-4-5-20251001",
        max_tokens: 2048,
        system: "You are a pantry parser. Return only a JSON array of pantry items.",
        messages: [
          {
            role: "user",
            content: description,
          },
        ],
      }),
    });
  } catch (error) {
    throw new ApiError(502, "upstream_error", "Failed to parse pantry description", {
      cause: error,
      expose: false,
    });
  }

  if (!response.ok) {
    throw new ApiError(502, "upstream_error", "Failed to parse pantry description", {
      cause: new Error(`[pantry.scan] Anthropic returned ${response.status}`),
      expose: false,
    });
  }

  const result = await response.json() as { content?: Array<{ type: string; text: string }> };
  const text = result.content?.[0]?.text ?? "[]";
  const jsonMatch = text.match(/\[[\s\S]*\]/);

  let parsedItems: unknown = [];
  if (jsonMatch) {
    try {
      parsedItems = JSON.parse(jsonMatch[0]);
    } catch (error) {
      throw new ApiError(502, "invalid_upstream_payload", "Failed to parse pantry description", {
        cause: error,
        details: { upstream_message: getErrorMessage(error) },
        expose: false,
      });
    }
  }

  const items = scannedPantryItemsSchema.parse(parsedItems);
  const created: Array<{ id: string; item: string }> = [];

  for (const item of items) {
    const id = crypto.randomUUID();
    dbRun(
      stmts.insertPantryItem,
      "pantry.scan.insertPantryItem",
      id,
      user.household_id,
      item.item,
      item.qty,
      item.unit,
      item.category,
      null,
      0,
    );
    created.push({ id, item: item.item });
  }

  return c.json({
    status: "scanned",
    parsed_count: items.length,
    added_count: created.length,
    items: created,
    raw_parse: items,
  }, 201);
}));

export default pantry;
