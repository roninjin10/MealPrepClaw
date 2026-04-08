/**
 * Order routes — view grocery orders.
 */

import { Hono } from "hono";
import { stmts } from "../db.ts";
import { dbAll, dbGet } from "../db-utils.ts";
import { ApiError, safeJsonParse, withErrorHandling } from "../http.ts";
import { authMiddleware, type AuthUser } from "./auth.ts";

type Env = { Variables: { user: AuthUser } };

interface OrderRow {
  id: string;
  household_id: string;
  plan_id: string | null;
  status: string;
  estimated_total: number | null;
  final_total: number | null;
  instacart_link: string | null;
  retailer_name: string | null;
  delivery_window: string | null;
  items_json: string;
  created_at: string;
  updated_at: string;
}

const orders = new Hono<Env>();
orders.use("*", authMiddleware);

orders.get("/", withErrorHandling<Env>("orders.list", async (c) => {
  const user = c.get("user");
  const requestedLimit = Number(c.req.query("limit") ?? "20");
  const limit = Number.isFinite(requestedLimit) && requestedLimit > 0
    ? Math.min(requestedLimit, 100)
    : 20;
  const rows = dbAll(
    stmts.getOrders,
    "orders.list.getOrders",
    user.household_id,
    limit,
  ) as OrderRow[];

  const orders = rows.map((row) => ({
    order_id: row.id,
    plan_id: row.plan_id,
    status: row.status,
    estimated_total: row.estimated_total,
    final_total: row.final_total,
    instacart_link: row.instacart_link,
    retailer_name: row.retailer_name,
    delivery_window: row.delivery_window,
    item_count: safeJsonParse(row.items_json, [] as unknown[]).length,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }));

  return c.json({
    count: orders.length,
    orders,
  });
}));

orders.get("/:id", withErrorHandling<Env>("orders.get", async (c) => {
  const user = c.get("user");
  const orderId = c.req.param("id") ?? "";
  const row = dbGet(
    stmts.getOrderById,
    "orders.get.getOrderById",
    orderId,
    user.household_id,
  ) as OrderRow | null;

  if (!row) {
    throw new ApiError(404, "order_not_found", "Order not found");
  }

  return c.json({
    order_id: row.id,
    household_id: row.household_id,
    plan_id: row.plan_id,
    status: row.status,
    estimated_total: row.estimated_total,
    final_total: row.final_total,
    instacart_link: row.instacart_link,
    retailer_name: row.retailer_name,
    delivery_window: row.delivery_window,
    items: safeJsonParse(row.items_json, [] as unknown[]),
    created_at: row.created_at,
    updated_at: row.updated_at,
  });
}));

export default orders;
