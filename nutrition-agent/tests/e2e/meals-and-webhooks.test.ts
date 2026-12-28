/**
 * E2E tests for meal logging (POST/GET /api/meals/log, POST /api/meals/log/:id/clarify)
 * and subscription webhook (POST /api/subscriptions/webhook).
 *
 * Follows the exact same setup/teardown and helper patterns as server.test.ts.
 */

import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import { Database } from "bun:sqlite";
import { join } from "node:path";
import {
  startServer,
  stopServer,
  getServer,
  createHousehold,
  authFetch,
  anonFetch,
  getTestDataDir,
  type HouseholdInfo,
  type ServerHandle,
} from "./helpers.ts";

// ── Test state ───────────────────────────────────────────────────────

let server: ServerHandle;
let household: HouseholdInfo;
let aliceToken: string;
let aliceUserId: string;

// ── Setup / Teardown ─────────────────────────────────────────────────

beforeAll(async () => {
  server = await startServer();
  const aliceEmail = `alice-meals-${Date.now()}@test.com`;
  household = await createHousehold("Meals Test Household", [
    { name: "Alice", email: aliceEmail, role: "admin" },
  ]);
  aliceToken = household.members[0].token;
  aliceUserId = household.members[0].user_id;
});

afterAll(() => {
  stopServer();
});

// ── Helpers ──────────────────────────────────────────────────────────

/** Whether the Claude API key is set (affects estimation behaviour). */
const HAS_API_KEY = Boolean(process.env.ANTHROPIC_API_KEY);

/**
 * Build a fake Apple App Store Server Notification v2 JWS payload.
 *
 * The webhook handler decodes base64 JWS payloads without signature
 * verification (MVP). We construct payloads that match the expected
 * structure: `{ signedPayload: header.payload.signature }` where
 * the payload segment is a base64-encoded JSON object.
 */
function buildWebhookPayload(notification: {
  notificationType: string;
  subtype?: string;
  originalTransactionId?: string;
  productId?: string;
  expiresDate?: number;
  purchaseDate?: number;
  autoRenewStatus?: number;
}): { signedPayload: string } {
  const transactionInfo: Record<string, unknown> = {};
  if (notification.originalTransactionId) {
    transactionInfo.originalTransactionId = notification.originalTransactionId;
  }
  if (notification.productId) {
    transactionInfo.productId = notification.productId;
  }
  if (notification.expiresDate) {
    transactionInfo.expiresDate = notification.expiresDate;
  }
  if (notification.purchaseDate) {
    transactionInfo.purchaseDate = notification.purchaseDate;
  }

  const renewalInfo: Record<string, unknown> = {};
  if (notification.autoRenewStatus !== undefined) {
    renewalInfo.autoRenewStatus = notification.autoRenewStatus;
  }
  if (notification.originalTransactionId) {
    renewalInfo.originalTransactionId = notification.originalTransactionId;
  }

  const signedTransactionInfo = [
    btoa(JSON.stringify({ alg: "ES256" })),
    btoa(JSON.stringify(transactionInfo)),
    "fakesig",
  ].join(".");

  const signedRenewalInfo = [
    btoa(JSON.stringify({ alg: "ES256" })),
    btoa(JSON.stringify(renewalInfo)),
    "fakesig",
  ].join(".");

  const innerPayload: Record<string, unknown> = {
    notificationType: notification.notificationType,
    data: {
      signedTransactionInfo,
      signedRenewalInfo,
      bundleId: "com.nutrition.agent",
      environment: "Sandbox",
    },
  };
  if (notification.subtype) {
    innerPayload.subtype = notification.subtype;
  }

  const signedPayload = [
    btoa(JSON.stringify({ alg: "ES256" })),
    btoa(JSON.stringify(innerPayload)),
    "fakesig",
  ].join(".");

  return { signedPayload };
}

/**
 * Ensure the household subscription is in active trial state for tests
 * that need it.
 */
function restoreTrial(): void {
  const dataDir = getTestDataDir();
  const db = new Database(join(dataDir, "app.db"));
  db.exec(`
    UPDATE subscriptions
    SET status = 'trial',
        trial_start = datetime('now'),
        trial_end = datetime('now', '+14 days')
    WHERE household_id = '${household.household_id}'
  `);
  db.close();
}

/**
 * Expire the household trial so subscription-gated routes return 402.
 */
function expireTrial(): void {
  const dataDir = getTestDataDir();
  const db = new Database(join(dataDir, "app.db"));
  db.exec(`
    UPDATE subscriptions
    SET trial_end = datetime('now', '-1 day'),
        trial_start = datetime('now', '-15 days'),
        status = 'trial'
    WHERE household_id = '${household.household_id}'
  `);
  db.close();
}

// =====================================================================
// 1. POST /api/meals/log — text description
// =====================================================================

describe("Meal logging — text description", () => {
  test("Log a meal via text description returns 201 with estimate", async () => {
    const res = await authFetch("/api/meals/log", aliceToken, {
      method: "POST",
      body: JSON.stringify({
        description: "chicken sandwich with fries",
        person_id: aliceUserId,
      }),
    });

    expect(res.status).toBe(201);
    const body = await res.json() as any;
    expect(body.meal_log_id).toBeTruthy();
    expect(body.input_type).toBe("text");
    expect(body.person_id).toBe(aliceUserId);
    expect(body.pantry_deduction).toBeDefined();

    // With API key: full estimate; without: fallback estimate with low confidence
    if (HAS_API_KEY) {
      expect(body.estimate).toBeTruthy();
      expect(typeof body.estimate.total_calories).toBe("number");
      expect(body.estimate.items).toBeDefined();
      expect(typeof body.estimate.overall_confidence).toBe("number");
    } else {
      // Without API key, estimator returns null from Claude, creating a
      // fallback estimate with is_food: false and clarification_needed: true
      expect(body.estimate).toBeTruthy();
      expect(body.status).toBeDefined();
    }
  });

  test("Log a meal with context returns 201 with source info", async () => {
    const res = await authFetch("/api/meals/log", aliceToken, {
      method: "POST",
      body: JSON.stringify({
        description: "large pepperoni pizza",
        context: "from Dominos",
      }),
    });

    expect(res.status).toBe(201);
    const body = await res.json() as any;
    expect(body.meal_log_id).toBeTruthy();
    expect(body.input_type).toBe("text");
    expect(body.estimate).toBeTruthy();

    if (HAS_API_KEY) {
      // With the context "from Dominos", the model should identify a restaurant source
      expect(typeof body.estimate.source).toBe("string");
    }
  });

  test("Missing description returns 400", async () => {
    const res = await authFetch("/api/meals/log", aliceToken, {
      method: "POST",
      body: JSON.stringify({ person_id: aliceUserId }),
    });

    expect(res.status).toBe(400);
  });

  test("Empty description returns 400", async () => {
    const res = await authFetch("/api/meals/log", aliceToken, {
      method: "POST",
      body: JSON.stringify({ description: "   " }),
    });

    expect(res.status).toBe(400);
  });

  test("Unauthenticated request returns 401", async () => {
    const res = await anonFetch("/api/meals/log", {
      method: "POST",
      body: JSON.stringify({
        description: "chicken sandwich with fries",
      }),
    });

    expect(res.status).toBe(401);
  });

  test("Expired subscription returns 402", async () => {
    expireTrial();

    const res = await authFetch("/api/meals/log", aliceToken, {
      method: "POST",
      body: JSON.stringify({
        description: "chicken sandwich with fries",
      }),
    });

    expect(res.status).toBe(402);

    // Restore trial for subsequent tests
    restoreTrial();
  });
});

// =====================================================================
// 2. POST /api/meals/log — photo upload
// =====================================================================

describe("Meal logging — photo upload", () => {
  // Minimal valid JPEG — just the SOI and EOI markers with a minimal structure
  const JPEG_BYTES = new Uint8Array([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46,
    0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
    0x00, 0x01, 0x00, 0x00, 0xff, 0xd9,
  ]);

  test("Upload a photo returns 201 with meal_log_id and status", async () => {
    const formData = new FormData();
    formData.append("photo", new Blob([JPEG_BYTES], { type: "image/jpeg" }), "meal.jpg");

    const srv = getServer();
    const res = await fetch(`${srv.baseUrl}/api/meals/log`, {
      method: "POST",
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: formData,
    });

    expect(res.status).toBe(201);
    const body = await res.json() as any;
    expect(body.meal_log_id).toBeTruthy();
    expect(body.input_type).toBe("photo");
    expect(body.filename).toBeTruthy();
    expect(body.person_id).toBe(aliceUserId);
  });

  test("Upload with context field returns 201", async () => {
    const formData = new FormData();
    formData.append("photo", new Blob([JPEG_BYTES], { type: "image/jpeg" }), "dinner.jpg");
    formData.append("context", "dinner at home");

    const srv = getServer();
    const res = await fetch(`${srv.baseUrl}/api/meals/log`, {
      method: "POST",
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: formData,
    });

    expect(res.status).toBe(201);
    const body = await res.json() as any;
    expect(body.meal_log_id).toBeTruthy();
    expect(body.input_type).toBe("photo");
  });

  test("Non-image file returns 400", async () => {
    const textFile = new Uint8Array([0x48, 0x65, 0x6c, 0x6c, 0x6f]); // "Hello"
    const formData = new FormData();
    formData.append("photo", new Blob([textFile], { type: "text/plain" }), "notes.txt");

    const srv = getServer();
    const res = await fetch(`${srv.baseUrl}/api/meals/log`, {
      method: "POST",
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: formData,
    });

    expect(res.status).toBe(400);
  });

  test("File over 10MB returns 400", async () => {
    // Create a buffer just over 10MB
    const bigBuffer = new Uint8Array(10 * 1024 * 1024 + 1);
    // Start with JPEG header so it passes the type check
    bigBuffer[0] = 0xff;
    bigBuffer[1] = 0xd8;

    const formData = new FormData();
    formData.append("photo", new Blob([bigBuffer], { type: "image/jpeg" }), "huge.jpg");

    const srv = getServer();
    const res = await fetch(`${srv.baseUrl}/api/meals/log`, {
      method: "POST",
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: formData,
    });

    expect(res.status).toBe(400);
  });
});

// =====================================================================
// 3. POST /api/meals/log/:id/clarify
// =====================================================================

describe("Meal logging — clarification", () => {
  let mealLogId: string;

  test("Setup: log a meal that needs clarification (no API key -> low confidence)", async () => {
    const res = await authFetch("/api/meals/log", aliceToken, {
      method: "POST",
      body: JSON.stringify({
        description: "some food",
        person_id: aliceUserId,
      }),
    });

    expect(res.status).toBe(201);
    const body = await res.json() as any;
    mealLogId = body.meal_log_id;
    expect(mealLogId).toBeTruthy();

    // Without API key the estimator returns a fallback needing clarification.
    // With API key, it might or might not need clarification. Either way we
    // need a meal log that is in "needs_clarification" status to test the
    // clarify endpoint. Force it via DB if needed.
    if (body.status !== "needs_clarification") {
      const dataDir = getTestDataDir();
      const db = new Database(join(dataDir, "app.db"));
      db.exec(`
        UPDATE meal_logs
        SET status = 'needs_clarification'
        WHERE id = '${mealLogId}'
      `);
      // Also update the estimate JSON to include clarification_needed: true
      const row = db.prepare("SELECT estimate_json FROM meal_logs WHERE id = ?").get(mealLogId) as any;
      if (row?.estimate_json) {
        const estimate = JSON.parse(row.estimate_json);
        estimate.clarification_needed = true;
        estimate.clarification_question = "Could you describe what foods are in this meal?";
        db.prepare("UPDATE meal_logs SET estimate_json = ? WHERE id = ?").run(
          JSON.stringify(estimate),
          mealLogId,
        );
      }
      db.close();
    }
  });

  test("Clarify a meal with an answer returns revised estimate", async () => {
    const res = await authFetch(`/api/meals/log/${mealLogId}/clarify`, aliceToken, {
      method: "POST",
      body: JSON.stringify({
        answer: "It was a grilled chicken breast with steamed broccoli, about 6oz of chicken",
      }),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.meal_log_id).toBe(mealLogId);
    expect(body.estimate).toBeTruthy();
    // After clarification, the estimate should no longer need clarification
    // (the code forces clarification_needed = false after re-estimation)
    expect(body.estimate.clarification_needed).toBe(false);
  });

  test("Clarify nonexistent meal returns 404", async () => {
    const res = await authFetch("/api/meals/log/nonexistent-meal-id/clarify", aliceToken, {
      method: "POST",
      body: JSON.stringify({
        answer: "It was a sandwich",
      }),
    });

    expect(res.status).toBe(404);
  });

  test("Clarify without answer field returns 400", async () => {
    // First log a meal to clarify
    const logRes = await authFetch("/api/meals/log", aliceToken, {
      method: "POST",
      body: JSON.stringify({
        description: "mystery food",
      }),
    });
    const logBody = await logRes.json() as any;
    const id = logBody.meal_log_id;

    const res = await authFetch(`/api/meals/log/${id}/clarify`, aliceToken, {
      method: "POST",
      body: JSON.stringify({}),
    });

    expect(res.status).toBe(400);
  });

  test("Clarify with empty answer returns 400", async () => {
    const res = await authFetch(`/api/meals/log/${mealLogId}/clarify`, aliceToken, {
      method: "POST",
      body: JSON.stringify({ answer: "" }),
    });

    expect(res.status).toBe(400);
  });
});

// =====================================================================
// 4. GET /api/meals/log — list meal logs
// =====================================================================

describe("Meal logging — list", () => {
  test("List meal logs returns recent entries", async () => {
    const res = await authFetch("/api/meals/log", aliceToken);

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.count).toBeGreaterThanOrEqual(1);
    expect(Array.isArray(body.logs)).toBe(true);

    // Each log should have core fields
    const log = body.logs[0];
    expect(log.meal_log_id).toBeTruthy();
    expect(log.person_id).toBeTruthy();
    expect(log.input_type).toBeTruthy();
    expect(log.status).toBeTruthy();
    expect(log.created_at).toBeTruthy();
  });

  test("List with limit parameter", async () => {
    const res = await authFetch("/api/meals/log?limit=1", aliceToken);

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.count).toBeLessThanOrEqual(1);
    expect(body.logs.length).toBeLessThanOrEqual(1);
  });

  test("Empty initially returns empty array for new household", async () => {
    // Create a brand new household with no meals
    const freshHousehold = await createHousehold(
      "Fresh Household",
      [{ name: "Newbie", email: `newbie-${Date.now()}@test.com`, role: "admin" }],
    );
    const freshToken = freshHousehold.members[0].token;

    const res = await authFetch("/api/meals/log", freshToken);

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.count).toBe(0);
    expect(body.logs).toEqual([]);
  });
});

// =====================================================================
// 5. POST /api/subscriptions/webhook
// =====================================================================

describe("Subscription webhook", () => {
  // First, set up a known original_transaction_id linked to our household
  // by verifying a subscription (which sets original_transaction_id).
  const TEST_TRANSACTION_ID = `txn_webhook_test_${Date.now()}`;

  test("Setup: link transaction ID to household via /verify", async () => {
    const res = await authFetch("/api/subscriptions/verify", aliceToken, {
      method: "POST",
      body: JSON.stringify({
        original_transaction_id: TEST_TRANSACTION_ID,
        product_id: "com.nutrition.premium.monthly",
        expires_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      }),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.status).toBe("verified");
    expect(body.subscription.status).toBe("active");
  });

  test("Valid DID_RENEW webhook updates subscription to active", async () => {
    const now = Date.now();
    const payload = buildWebhookPayload({
      notificationType: "DID_RENEW",
      originalTransactionId: TEST_TRANSACTION_ID,
      productId: "com.nutrition.premium.monthly",
      purchaseDate: now,
      expiresDate: now + 30 * 24 * 60 * 60 * 1000, // 30 days
      autoRenewStatus: 1,
    });

    const res = await anonFetch("/api/subscriptions/webhook", {
      method: "POST",
      body: JSON.stringify(payload),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.status).toBe("processed");
    expect(body.notification_type).toBe("DID_RENEW");
    expect(body.subscription).toBeTruthy();
    expect(body.subscription.status).toBe("active");
  });

  test("EXPIRED webhook updates subscription status to expired", async () => {
    const payload = buildWebhookPayload({
      notificationType: "EXPIRED",
      originalTransactionId: TEST_TRANSACTION_ID,
      productId: "com.nutrition.premium.monthly",
    });

    const res = await anonFetch("/api/subscriptions/webhook", {
      method: "POST",
      body: JSON.stringify(payload),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.status).toBe("processed");
    expect(body.notification_type).toBe("EXPIRED");
    expect(body.subscription).toBeTruthy();
    expect(body.subscription.status).toBe("expired");
  });

  test("Webhook with unknown transaction_id returns skipped", async () => {
    const payload = buildWebhookPayload({
      notificationType: "DID_RENEW",
      originalTransactionId: "txn_unknown_999999",
      productId: "com.nutrition.premium.monthly",
    });

    const res = await anonFetch("/api/subscriptions/webhook", {
      method: "POST",
      body: JSON.stringify(payload),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.status).toBe("skipped");
    expect(body.reason).toBe("household_not_found");
  });

  test("Malformed payload (invalid JWS — wrong number of segments) returns 400", async () => {
    const res = await anonFetch("/api/subscriptions/webhook", {
      method: "POST",
      body: JSON.stringify({ signedPayload: "not-valid-jws" }),
    });

    expect(res.status).toBe(400);
  });

  test("Missing signedPayload field returns 400", async () => {
    const res = await anonFetch("/api/subscriptions/webhook", {
      method: "POST",
      body: JSON.stringify({ something: "else" }),
    });

    expect(res.status).toBe(400);
  });

  test("Empty signedPayload returns 400", async () => {
    const res = await anonFetch("/api/subscriptions/webhook", {
      method: "POST",
      body: JSON.stringify({ signedPayload: "" }),
    });

    expect(res.status).toBe(400);
  });

  test("SUBSCRIBED webhook sets subscription to active", async () => {
    // Re-link the transaction since EXPIRED changed status
    await authFetch("/api/subscriptions/verify", aliceToken, {
      method: "POST",
      body: JSON.stringify({
        original_transaction_id: TEST_TRANSACTION_ID,
        product_id: "com.nutrition.premium.monthly",
        expires_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      }),
    });

    const now = Date.now();
    const payload = buildWebhookPayload({
      notificationType: "SUBSCRIBED",
      originalTransactionId: TEST_TRANSACTION_ID,
      productId: "com.nutrition.premium.monthly",
      purchaseDate: now,
      expiresDate: now + 30 * 24 * 60 * 60 * 1000,
      autoRenewStatus: 1,
    });

    const res = await anonFetch("/api/subscriptions/webhook", {
      method: "POST",
      body: JSON.stringify(payload),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.status).toBe("processed");
    expect(body.notification_type).toBe("SUBSCRIBED");
    expect(body.subscription.status).toBe("active");
  });

  test("DID_CHANGE_RENEWAL_STATUS webhook with autoRenew=0 sets cancelled", async () => {
    const payload = buildWebhookPayload({
      notificationType: "DID_CHANGE_RENEWAL_STATUS",
      originalTransactionId: TEST_TRANSACTION_ID,
      autoRenewStatus: 0,
    });

    const res = await anonFetch("/api/subscriptions/webhook", {
      method: "POST",
      body: JSON.stringify(payload),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.status).toBe("processed");
    expect(body.notification_type).toBe("DID_CHANGE_RENEWAL_STATUS");
    // After DID_CHANGE_RENEWAL_STATUS with autoRenew=0, status should be "cancelled"
    expect(body.subscription.status).toBe("cancelled");
  });

  test("Restore subscription for cleanup", async () => {
    // Restore household to trial state so subsequent test files are not affected
    restoreTrial();

    const res = await authFetch("/api/subscriptions/status", aliceToken);
    const body = await res.json() as any;
    expect(body.status).toBe("trial");
  });
});
