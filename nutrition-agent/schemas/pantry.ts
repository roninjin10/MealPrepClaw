import { z } from "zod";

export const pantryItemSchema = z.object({
  item: z.string(),
  qty: z.number(),
  unit: z.string(),
  expiry: z.string().date().optional(),
  opened: z.boolean().default(false),
  category: z.enum([
    "protein",
    "produce",
    "dairy",
    "grain",
    "canned",
    "frozen",
    "condiment",
    "snack",
    "beverage",
    "other",
  ]),
});

export const pantryStateSchema = z.object({
  items: z.array(pantryItemSchema),
  last_updated: z.string().datetime(),
});

export const pantryAdjustmentSchema = z.object({
  consumed: z.array(z.object({
    item: z.string(),
    qty_used: z.number(),
    unit: z.string(),
  })),
  added: z.array(pantryItemSchema).optional(),
  wasted: z.array(z.object({
    item: z.string(),
    qty: z.number(),
    reason: z.enum(["expired", "spoiled", "unused"]),
  })).optional(),
});

export const leftoverStatusSchema = z.object({
  component: z.string(), // e.g. "shredded_chicken"
  from_meal: z.string(), // batch meal id it came from
  remaining_servings: z.number(),
  made_on: z.string().date(),
  days_until_unsafe: z.number(),
});

export type PantryItem = z.infer<typeof pantryItemSchema>;
export type PantryState = z.infer<typeof pantryStateSchema>;
export type LeftoverStatus = z.infer<typeof leftoverStatusSchema>;
