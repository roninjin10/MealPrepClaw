/**
 * Subscription routes — App Store Server Notifications v2 webhook + subscription management.
 */

import { Hono } from "hono";
import { z } from "zod";
import {
  getSubscriptionStatus,
  logSubscriptionEvent,
  stmts,
  upsertSubscription,
} from "../db.ts";
import { dbGet } from "../db-utils.ts";
import { ApiError, parseJsonBody, withErrorHandling } from "../http.ts";
import { broadcastSubscriptionChange } from "../gateway.ts";
import { authMiddleware, type AuthUser } from "./auth.ts";

type Env = { Variables: { user: AuthUser } };

interface DecodedTransactionInfo {
  originalTransactionId?: string;
  productId?: string;
  expiresDate?: number;
  purchaseDate?: number;
  type?: string;
}

interface DecodedRenewalInfo {
  autoRenewStatus?: number;
  originalTransactionId?: string;
  productId?: string;
  expirationIntent?: number;
}

interface NotificationPayload {
  notificationType: string;
  subtype?: string;
  data?: {
    signedTransactionInfo?: string;
    signedRenewalInfo?: string;
    bundleId?: string;
    environment?: string;
  };
}

interface SubscriptionRowSnapshot {
  product_id: string | null;
  status: string;
  trial_start: string | null;
  trial_end: string | null;
  original_transaction_id: string | null;
  current_period_start: string | null;
  current_period_end: string | null;
}

const subscriptions = new Hono<Env>();

const webhookSchema = z.object({
  signedPayload: z.string().min(1),
});

const verifySchema = z.object({
  original_transaction_id: z.string().min(1),
  product_id: z.string().min(1),
  expires_at: z.string().datetime().optional(),
});

function decodeJWSPayload<T>(jws: string): T {
  const parts = jws.split(".");
  if (parts.length !== 3) {
    throw new ApiError(400, "invalid_jws", "Invalid signed payload");
  }

  const payloadB64 = parts[1] ?? "";
  const base64 = payloadB64.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);

  try {
    return JSON.parse(atob(padded)) as T;
  } catch (error) {
    throw new ApiError(400, "invalid_jws_payload", "Invalid signed payload", {
      cause: error,
      expose: false,
    });
  }
}

function toSqliteDate(timestamp?: string | number | null): string | null {
  if (!timestamp) return null;
  return new Date(timestamp).toISOString().replace("T", " ").replace("Z", "");
}

function findHouseholdByTransaction(originalTransactionId: string): string | null {
  const row = dbGet(
    stmts.getSubscriptionByTransaction,
    "subscriptions.findHouseholdByTransaction",
    originalTransactionId,
  ) as { household_id: string } | null;

  return row?.household_id ?? null;
}

function getCurrentSubscription(householdId: string): SubscriptionRowSnapshot | null {
  return dbGet(
    stmts.getSubscription,
    "subscriptions.getCurrentSubscription",
    householdId,
  ) as SubscriptionRowSnapshot | null;
}

subscriptions.post("/webhook", withErrorHandling("subscriptions.webhook", async (c) => {
  const { signedPayload } = await parseJsonBody(c, webhookSchema);
  const notification = decodeJWSPayload<NotificationPayload>(signedPayload);
  const notificationType = notification.notificationType;
  const subtype = notification.subtype;

  console.log(`[subscriptions] Webhook received: ${notificationType}${subtype ? ` (${subtype})` : ""}`);

  const transactionInfo = notification.data?.signedTransactionInfo
    ? decodeJWSPayload<DecodedTransactionInfo>(notification.data.signedTransactionInfo)
    : {};
  const renewalInfo = notification.data?.signedRenewalInfo
    ? decodeJWSPayload<DecodedRenewalInfo>(notification.data.signedRenewalInfo)
    : {};

  const originalTransactionId = transactionInfo.originalTransactionId ?? renewalInfo.originalTransactionId;
  if (!originalTransactionId) {
    return c.json({ status: "skipped", reason: "no_transaction_id" });
  }

  const householdId = findHouseholdByTransaction(originalTransactionId);
  if (!householdId) {
    logSubscriptionEvent("unknown", notificationType, {
      original_transaction_id: originalTransactionId,
      notification,
      transactionInfo,
      renewalInfo,
    });
    return c.json({ status: "skipped", reason: "household_not_found" });
  }

  logSubscriptionEvent(householdId, notificationType, {
    subtype,
    transactionInfo,
    renewalInfo,
  });

  switch (notificationType) {
    case "SUBSCRIBED":
    case "DID_RENEW": {
      upsertSubscription({
        household_id: householdId,
        product_id: transactionInfo.productId,
        status: "active",
        original_transaction_id: originalTransactionId,
        current_period_start: toSqliteDate(transactionInfo.purchaseDate),
        current_period_end: toSqliteDate(transactionInfo.expiresDate),
        auto_renew: (renewalInfo.autoRenewStatus ?? 1) === 1,
      });
      break;
    }

    case "DID_FAIL_TO_RENEW": {
      const current = getCurrentSubscription(householdId);
      if (current) {
        upsertSubscription({
          household_id: householdId,
          product_id: current.product_id,
          status: "active",
          original_transaction_id: current.original_transaction_id,
          current_period_start: current.current_period_start,
          current_period_end: current.current_period_end,
          auto_renew: false,
        });
      }
      break;
    }

    case "EXPIRED":
    case "REFUND": {
      upsertSubscription({
        household_id: householdId,
        product_id: transactionInfo.productId,
        status: "expired",
        original_transaction_id: originalTransactionId,
        auto_renew: false,
      });
      break;
    }

    case "DID_CHANGE_RENEWAL_STATUS": {
      const current = getCurrentSubscription(householdId);
      if (current) {
        const autoRenew = renewalInfo.autoRenewStatus === 1;
        upsertSubscription({
          household_id: householdId,
          product_id: current.product_id,
          status: autoRenew ? "active" : "cancelled",
          original_transaction_id: current.original_transaction_id,
          current_period_start: current.current_period_start,
          current_period_end: current.current_period_end,
          auto_renew: autoRenew,
        });
      }
      break;
    }

    default:
      console.log(`[subscriptions] Unhandled notification type: ${notificationType}`);
  }

  const status = getSubscriptionStatus(householdId);
  broadcastSubscriptionChange(householdId, status);

  return c.json({
    status: "processed",
    notification_type: notificationType,
    subscription: status,
  });
}));

subscriptions.post("/verify", authMiddleware, withErrorHandling<Env>("subscriptions.verify", async (c) => {
  const user = c.get("user");
  const { original_transaction_id, product_id, expires_at } = await parseJsonBody(c, verifySchema);
  const nowSql = new Date().toISOString().replace("T", " ").replace("Z", "");

  upsertSubscription({
    household_id: user.household_id,
    product_id,
    status: "active",
    original_transaction_id,
    current_period_start: nowSql,
    current_period_end: toSqliteDate(expires_at),
    auto_renew: true,
  });

  logSubscriptionEvent(user.household_id, "verified_from_app", {
    original_transaction_id,
    product_id,
    expires_at,
    user_id: user.user_id,
  });

  const status = getSubscriptionStatus(user.household_id);
  broadcastSubscriptionChange(user.household_id, status);

  return c.json({
    status: "verified",
    subscription: status,
  });
}));

subscriptions.get("/status", authMiddleware, withErrorHandling<Env>("subscriptions.status", async (c) => {
  const user = c.get("user");
  return c.json(getSubscriptionStatus(user.household_id));
}));

export default subscriptions;
