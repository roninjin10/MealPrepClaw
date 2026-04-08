import { z } from "zod";

export const groceryItemSchema = z.object({
  name: z.string(),
  qty: z.number(),
  unit: z.string(),
  category: z.enum([
    "raw_ingredient",
    "prepared_food",
    "ready_to_heat",
    "snack",
    "staple",
    "pantry_gap",
  ]),
  used_in: z.array(z.string()),
  estimated_price: z.number(),
  calories_total: z.number().optional(),
  nutrition_note: z.string().optional(),
  instacart_product_id: z.string().optional(),
  matched_confidence: z.number().min(0).max(1).optional(),
});

export const deliveryWindowSchema = z.object({
  window_id: z.string(),
  date: z.string().date(),
  time_start: z.string(),
  time_end: z.string(),
  fee: z.number().optional(),
});

export const groceryOrderSchema = z.object({
  order_id: z.string().optional(),
  plan_id: z.string(),
  items: z.array(groceryItemSchema),
  estimated_total: z.number(),
  instacart_link: z.string().url().optional(),
  retailer_name: z.string().optional(),
  retailer_id: z.string().optional(),
  selected_window: deliveryWindowSchema.optional(),
  fallback_windows: z.array(deliveryWindowSchema).optional(),
  status: z.enum(["draft", "link_generated", "user_checkout_started", "placed", "delivered"]),
});

export const orderConfirmationSchema = z.object({
  order_id: z.string(),
  instacart_link: z.string().url().optional(),
  retailer_name: z.string().optional(),
  final_total: z.number(),
  delivery_window: deliveryWindowSchema.optional(),
  substitutions: z.array(z.object({
    original: z.string(),
    replacement: z.string(),
    reason: z.string(),
  })).optional(),
});

export type GroceryOrder = z.infer<typeof groceryOrderSchema>;
export type GroceryItem = z.infer<typeof groceryItemSchema>;
export type DeliveryWindow = z.infer<typeof deliveryWindowSchema>;
