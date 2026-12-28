/**
 * E2E integration tests for the nutrition-agent backend server.
 *
 * Starts the real server on a random port, makes actual HTTP requests,
 * and validates full request/response cycles through all layers.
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
let bobToken: string;
let aliceEmail: string;
let bobEmail: string;

// ── Setup / Teardown ─────────────────────────────────────────────────

beforeAll(async () => {
  server = await startServer();
  aliceEmail = `alice-server-${Date.now()}@test.com`;
  bobEmail = `bob-server-${Date.now()}@test.com`;
  household = await createHousehold("Main Test Household", [
    { name: "Alice", email: aliceEmail, role: "admin" },
    { name: "Bob", email: bobEmail, role: "member" },
  ]);
  aliceToken = household.members[0].token;
  bobToken = household.members[1].token;
});

afterAll(() => {
  stopServer();
});

// =====================================================================
// 1. Health check
// =====================================================================

describe("Health check", () => {
  test("GET /health returns 200 with server info", async () => {
    const res = await anonFetch("/health");
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.status).toBe("ok");
    expect(body.server).toBe("nutrition-agent");
    expect(body.version).toBe("0.1.0");
    expect(body.timestamp).toBeTruthy();
  });
});

// =====================================================================
// 2. Auth flow
// =====================================================================

describe("Auth flow", () => {
  test("POST /api/auth/register creates household with members and tokens", async () => {
    const res = await anonFetch("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({
        household_name: "Auth Test Household",
        members: [
          { name: "Charlie", email: `charlie-${Date.now()}@test.com`, role: "admin" },
          { name: "Dana", email: `dana-${Date.now()}@test.com`, role: "member" },
        ],
      }),
    });

    expect(res.status).toBe(201);
    const body = await res.json() as any;
    expect(body.household_id).toBeTruthy();
    expect(body.household_name).toBe("Auth Test Household");
    expect(body.members).toHaveLength(2);
    expect(body.members[0].token).toBeTruthy();
    expect(body.members[1].token).toBeTruthy();
    expect(body.members[0].user_id).toBeTruthy();
    // Auto-starts trial
    expect(body.subscription).toBeTruthy();
    expect(body.subscription.status).toBe("trial");
  });

  test("POST /api/auth/login with known email returns token", async () => {
    const res = await anonFetch("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: aliceEmail }),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.token).toBeTruthy();
    expect(body.user_id).toBe(household.members[0].user_id);
    expect(body.household_id).toBe(household.household_id);
    expect(body.name).toBe("Alice");
    expect(body.subscription).toBeTruthy();
  });

  test("POST /api/auth/login with unknown email returns 401", async () => {
    const res = await anonFetch("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: "nobody@test.com" }),
    });
    expect(res.status).toBe(401);
  });

  test("Unauthenticated request to protected endpoint returns 401", async () => {
    const res = await anonFetch("/api/profile");
    expect(res.status).toBe(401);
    const body = await res.json() as any;
    expect(body.error.code).toBe("invalid_authorization_header");
    expect(body.error.message).toContain("Authorization");
  });

  test("Invalid token returns 401", async () => {
    const res = await authFetch("/api/profile", "invalid-token-12345");
    expect(res.status).toBe(401);
    const body = await res.json() as any;
    expect(body.error.code).toBe("invalid_token");
    expect(body.error.message).toContain("Invalid");
  });
});

// =====================================================================
// 3. Onboarding / Profile flow
// =====================================================================

describe("Onboarding flow", () => {
  test("GET /api/profile with no profile returns null profile", async () => {
    const res = await authFetch("/api/profile", aliceToken);
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.user_id).toBe(household.members[0].user_id);
    expect(body.profile).toBeNull();
  });

  test("POST /api/profile creates full profile", async () => {
    const res = await authFetch("/api/profile", aliceToken, {
      method: "POST",
      body: JSON.stringify({
        calorie_goal: 2200,
        protein_g: 150,
        carbs_g: 250,
        fat_g: 70,
        activity_level: "active",
        cooking_style: "balanced",
        dietary_notes: "No shellfish",
        budget_weekly: 175,
        goals: { weight_loss: true, muscle_gain: false },
      }),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.status).toBe("saved");
    expect(body.user_id).toBe(household.members[0].user_id);
  });

  test("GET /api/profile returns saved profile with all fields", async () => {
    const res = await authFetch("/api/profile", aliceToken);
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.profile).toBeTruthy();
    expect(body.profile.calorie_goal).toBe(2200);
    expect(body.profile.protein_g).toBe(150);
    expect(body.profile.carbs_g).toBe(250);
    expect(body.profile.fat_g).toBe(70);
    expect(body.profile.activity_level).toBe("active");
    expect(body.profile.cooking_style).toBe("balanced");
    expect(body.profile.dietary_notes).toBe("No shellfish");
    expect(body.profile.budget_weekly).toBe(175);
    expect(body.profile.goals).toEqual({ weight_loss: true, muscle_gain: false });
  });

  test("PUT /api/profile/preferences updates macro targets", async () => {
    const res = await authFetch("/api/profile/preferences", aliceToken, {
      method: "PUT",
      body: JSON.stringify({
        calorie_goal: 2000,
        protein_g: 160,
        activity_level: "moderate",
      }),
    });
    expect(res.status).toBe(200);

    // Verify the update
    const get = await authFetch("/api/profile", aliceToken);
    const body = await get.json() as any;
    expect(body.profile.calorie_goal).toBe(2000);
    expect(body.profile.protein_g).toBe(160);
    expect(body.profile.activity_level).toBe("moderate");
    // Unmodified fields should be preserved
    expect(body.profile.cooking_style).toBe("balanced");
    expect(body.profile.budget_weekly).toBe(175);
  });

  test("PUT /api/profile/cooking-style updates cooking style", async () => {
    const res = await authFetch("/api/profile/cooking-style", aliceToken, {
      method: "PUT",
      body: JSON.stringify({ cooking_style: "healthiest" }),
    });
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.cooking_style).toBe("healthiest");
  });

  test("PUT /api/profile/goals updates goals", async () => {
    const res = await authFetch("/api/profile/goals", aliceToken, {
      method: "PUT",
      body: JSON.stringify({ goals: { weight_loss: false, endurance: true } }),
    });
    expect(res.status).toBe(200);

    const get = await authFetch("/api/profile", aliceToken);
    const body = await get.json() as any;
    expect(body.profile.goals).toEqual({ weight_loss: false, endurance: true });
  });

  test("PUT /api/profile/budget updates weekly budget", async () => {
    const res = await authFetch("/api/profile/budget", aliceToken, {
      method: "PUT",
      body: JSON.stringify({ budget_weekly: 200 }),
    });
    expect(res.status).toBe(200);

    const get = await authFetch("/api/profile", aliceToken);
    const body = await get.json() as any;
    expect(body.profile.budget_weekly).toBe(200);
  });
});

// =====================================================================
// 4. Subscription flow
// =====================================================================

describe("Subscription flow", () => {
  test("New registration starts 14-day trial", async () => {
    const res = await authFetch("/api/subscriptions/status", aliceToken);
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.status).toBe("trial");
    expect(body.is_trial).toBe(true);
  });

  test("Trial days remaining is approximately 14", async () => {
    const res = await authFetch("/api/subscriptions/status", aliceToken);
    const body = await res.json() as any;
    // Should be 13-14 days (just started)
    expect(body.trial_days_remaining).toBeGreaterThanOrEqual(13);
    expect(body.trial_days_remaining).toBeLessThanOrEqual(14);
  });

  test("Free GET routes work during trial", async () => {
    const res = await authFetch("/api/pantry", aliceToken);
    expect(res.status).toBe(200);
  });

  test("Simulate trial expiry then expensive routes return 402", async () => {
    // Directly manipulate the DB to expire the trial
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

    // POST /api/pantry/scan is gated by requireSubscription
    const res = await authFetch("/api/pantry/scan", aliceToken, {
      method: "POST",
      body: JSON.stringify({ description: "some pantry items" }),
    });
    expect(res.status).toBe(402);
    const body = await res.json() as any;
    expect(body.error.code).toBe("subscription_required");
    expect(body.error.message).toContain("active subscription or trial");
  });

  test("Free GET routes still work after trial expiry", async () => {
    const res = await authFetch("/api/pantry", aliceToken);
    expect(res.status).toBe(200);
  });

  test("Restore trial for remaining tests", async () => {
    // Restore trial so other tests are not affected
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

    const res = await authFetch("/api/subscriptions/status", aliceToken);
    const body = await res.json() as any;
    expect(body.status).toBe("trial");
  });
});

// =====================================================================
// 5. Pantry management
// =====================================================================

describe("Pantry management", () => {
  test("GET /api/pantry returns empty pantry initially", async () => {
    const res = await authFetch("/api/pantry", aliceToken);
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.household_id).toBe(household.household_id);
    expect(body.item_count).toBe(0);
    expect(body.items).toEqual([]);
  });

  let addedItemId: string;

  test("POST /api/pantry/items adds items", async () => {
    const res = await authFetch("/api/pantry/items", aliceToken, {
      method: "POST",
      body: JSON.stringify({
        items: [
          { item: "Chicken breast", qty: 2, unit: "lbs", category: "protein", expiry: "2026-04-20" },
          { item: "Brown rice", qty: 3, unit: "lbs", category: "grain" },
          { item: "Broccoli", qty: 1, unit: "head", category: "produce", opened: true },
        ],
      }),
    });

    expect(res.status).toBe(201);
    const body = await res.json() as any;
    expect(body.status).toBe("added");
    expect(body.count).toBe(3);
    expect(body.items).toHaveLength(3);
    addedItemId = body.items[0].id;
    expect(addedItemId).toBeTruthy();
  });

  test("GET /api/pantry returns added items", async () => {
    const res = await authFetch("/api/pantry", aliceToken);
    const body = await res.json() as any;
    expect(body.item_count).toBe(3);
    expect(body.items.some((i: any) => i.item === "Chicken breast")).toBe(true);
    expect(body.items.some((i: any) => i.item === "Brown rice")).toBe(true);
    expect(body.items.some((i: any) => i.item === "Broccoli")).toBe(true);

    // Verify opened flag
    const broccoli = body.items.find((i: any) => i.item === "Broccoli");
    expect(broccoli.opened).toBe(true);
  });

  test("PUT /api/pantry/items/:id updates an item", async () => {
    const res = await authFetch(`/api/pantry/items/${addedItemId}`, aliceToken, {
      method: "PUT",
      body: JSON.stringify({ qty: 1.5, opened: true }),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.status).toBe("updated");

    // Verify update
    const get = await authFetch("/api/pantry", aliceToken);
    const pantry = await get.json() as any;
    const updated = pantry.items.find((i: any) => i.id === addedItemId);
    expect(updated.qty).toBe(1.5);
    expect(updated.opened).toBe(true);
    // Unmodified fields preserved
    expect(updated.item).toBe("Chicken breast");
    expect(updated.unit).toBe("lbs");
  });

  test("DELETE /api/pantry/items/:id removes an item", async () => {
    const res = await authFetch(`/api/pantry/items/${addedItemId}`, aliceToken, {
      method: "DELETE",
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.status).toBe("deleted");

    // Verify deletion
    const get = await authFetch("/api/pantry", aliceToken);
    const pantry = await get.json() as any;
    expect(pantry.item_count).toBe(2);
    expect(pantry.items.find((i: any) => i.id === addedItemId)).toBeUndefined();
  });

  test("DELETE /api/pantry/items/:id with invalid id returns 404", async () => {
    const res = await authFetch("/api/pantry/items/nonexistent-id", aliceToken, {
      method: "DELETE",
    });
    expect(res.status).toBe(404);
  });

  test("Bob sees the same pantry (household-level)", async () => {
    const res = await authFetch("/api/pantry", bobToken);
    const body = await res.json() as any;
    expect(body.household_id).toBe(household.household_id);
    expect(body.item_count).toBe(2);
  });
});

// =====================================================================
// 6. Health data ingestion
// =====================================================================

describe("Health data ingestion", () => {
  // Use Alice's user_id as person_id since GET summary validates household membership
  let personId: string;

  test("POST /api/health/daily stores a daily summary (auth required)", async () => {
    personId = household.members[0].user_id;

    const res = await authFetch("/api/health/daily", aliceToken, {
      method: "POST",
      body: JSON.stringify({
        person_id: personId,
        date: "2026-04-01",
        active_kcal: 500,
        basal_kcal: 1800,
        steps: 10000,
        exercise_minutes: 45,
        weight_kg: 75.5,
        workouts: [
          { type: "running", duration_minutes: 30, calories_burned: 300 },
          { type: "strength", duration_minutes: 15, calories_burned: 200 },
        ],
      }),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.status).toBe("stored");
    expect(body.person_id).toBe(personId);
    expect(body.date).toBe("2026-04-01");
    expect(body.total_kcal).toBe(2300);
  });

  test("POST /api/health/daily with idempotency key prevents duplicates", async () => {
    const idempotencyKey = `unique-key-${Date.now()}`;

    // First submission
    const res1 = await authFetch("/api/health/daily", aliceToken, {
      method: "POST",
      body: JSON.stringify({
        person_id: personId,
        date: "2026-04-02",
        active_kcal: 400,
        basal_kcal: 1800,
        steps: 8000,
        exercise_minutes: 30,
        workouts: [],
        idempotency_key: idempotencyKey,
      }),
    });
    expect(res1.status).toBe(200);
    const body1 = await res1.json() as any;
    expect(body1.status).toBe("stored");

    // Second submission with same key
    const res2 = await authFetch("/api/health/daily", aliceToken, {
      method: "POST",
      body: JSON.stringify({
        person_id: personId,
        date: "2026-04-02",
        active_kcal: 999,
        basal_kcal: 999,
        steps: 999,
        exercise_minutes: 999,
        workouts: [],
        idempotency_key: idempotencyKey,
      }),
    });
    expect(res2.status).toBe(200);
    const body2 = await res2.json() as any;
    expect(body2.status).toBe("duplicate");
    expect(body2.message).toContain("already processed");
  });

  test("POST /api/health/batch uploads multiple summaries", async () => {
    const summaries = [
      {
        person_id: personId,
        date: "2026-04-03",
        active_kcal: 600,
        basal_kcal: 1800,
        steps: 12000,
        exercise_minutes: 60,
        workouts: [{ type: "cycling", duration_minutes: 60, calories_burned: 600 }],
        weight_kg: 75.3,
      },
      {
        person_id: personId,
        date: "2026-04-04",
        active_kcal: 300,
        basal_kcal: 1800,
        steps: 6000,
        exercise_minutes: 20,
        workouts: [],
        weight_kg: 75.1,
      },
      {
        person_id: personId,
        date: "2026-04-05",
        active_kcal: 450,
        basal_kcal: 1800,
        steps: 9000,
        exercise_minutes: 35,
        workouts: [{ type: "walking", duration_minutes: 35, calories_burned: 250 }],
      },
    ];

    const res = await authFetch("/api/health/batch", aliceToken, {
      method: "POST",
      body: JSON.stringify({ summaries }),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.status).toBe("stored");
    expect(body.count).toBe(3);
  });

  test("GET /api/health/:person_id/summary returns weekly summary with correct aggregation", async () => {
    const res = await authFetch(
      `/api/health/${personId}/summary?start=2026-04-01&end=2026-04-05`,
      aliceToken,
    );

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.person_id).toBe(personId);
    expect(body.day_count).toBe(5);

    // Verify aggregation: avg active_kcal = (500+400+600+300+450)/5 = 450
    expect(body.avg_active_kcal).toBe(450);
    // avg basal = 1800 for all
    expect(body.avg_basal_kcal).toBe(1800);
    // avg total = avg(2300, 2200, 2400, 2100, 2250) = 2250
    expect(body.avg_total_kcal).toBe(2250);
    // avg steps = (10000+8000+12000+6000+9000)/5 = 9000
    expect(body.avg_steps).toBe(9000);
    // avg exercise = (45+30+60+20+35)/5 = 38
    expect(body.avg_exercise_minutes).toBe(38);
    // workout count: 2+0+1+0+1 = 4
    expect(body.workout_count).toBe(4);
    // weight trend: last day with weight = 75.1 (Apr 4)
    expect(body.weight_trend_kg).toBe(75.1);
    // days array
    expect(body.days).toHaveLength(5);
  });

  test("GET /api/health/:person_id/summary for unknown person returns no_data", async () => {
    // person_id that has no health data
    const res = await authFetch(
      "/api/health/nonexistent-person/summary?start=2026-01-01&end=2026-01-07",
      aliceToken,
    );
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.status).toBe("no_data");
    expect(body.person_id).toBe("nonexistent-person");
  });

  test("Unauthenticated health requests are accepted (no auth required)", async () => {
    const res = await anonFetch("/api/health/daily", {
      method: "POST",
      body: JSON.stringify({
        person_id: "anyone",
        date: "2026-04-01",
        active_kcal: 500,
        basal_kcal: 1800,
        steps: 10000,
        exercise_minutes: 45,
        workouts: [],
      }),
    });
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.status).toBe("stored");
  });
});

// =====================================================================
// 7. Photo upload (no real Claude API calls)
// =====================================================================

describe("Photo upload", () => {
  let photoId: string;

  test("POST /api/photos with multipart form data stores photo", async () => {
    // Create a minimal PNG file (1x1 pixel)
    const pngHeader = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, // PNG signature
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, // IHDR chunk
      0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
      0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53,
      0xde, 0x00, 0x00, 0x00, 0x0c, 0x49, 0x44, 0x41,
      0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00,
      0x00, 0x00, 0x02, 0x00, 0x01, 0xe2, 0x21, 0xbc,
      0x33, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e,
      0x44, 0xae, 0x42, 0x60, 0x82,
    ]);

    const formData = new FormData();
    formData.append("photo", new Blob([pngHeader], { type: "image/png" }), "test-meal.png");
    formData.append("context", "lunch at home");

    const srv = getServer();
    const res = await fetch(`${srv.baseUrl}/api/photos`, {
      method: "POST",
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: formData,
    });

    expect(res.status).toBe(201);
    const body = await res.json() as any;
    expect(body.photo_id).toBeTruthy();
    expect(body.filename).toContain(".png");
    // No ANTHROPIC_API_KEY set, so status will be "pending"
    expect(body.status).toBe("pending");
    photoId = body.photo_id;
  });

  test("GET /api/photos returns photo logs", async () => {
    const res = await authFetch("/api/photos", aliceToken);
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.count).toBeGreaterThanOrEqual(1);
    const log = body.logs.find((l: any) => l.photo_id === photoId);
    expect(log).toBeTruthy();
    expect(log.status).toBe("pending");
    expect(log.filename).toContain(".png");
  });

  test("Photo file exists on disk", async () => {
    const res = await authFetch("/api/photos", aliceToken);
    const body = await res.json() as any;
    const log = body.logs[0];
    const filepath = join(getTestDataDir(), "photos", log.filename);
    const file = Bun.file(filepath);
    expect(await file.exists()).toBe(true);
  });
});

// =====================================================================
// 8. Orders + Plans
// =====================================================================

describe("Orders", () => {
  test("GET /api/orders returns empty list initially", async () => {
    const res = await authFetch("/api/orders", aliceToken);
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.count).toBe(0);
    expect(body.orders).toEqual([]);
  });

  test("GET /api/orders/:id with invalid id returns 404", async () => {
    const res = await authFetch("/api/orders/nonexistent", aliceToken);
    expect(res.status).toBe(404);
  });
});

describe("Plans", () => {
  test("GET /api/plans/current returns no_plan initially", async () => {
    const res = await authFetch("/api/plans/current", aliceToken);
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.status).toBe("no_plan");
  });

  test("GET /api/plans/:id with invalid id returns 404", async () => {
    const res = await authFetch("/api/plans/nonexistent", aliceToken);
    expect(res.status).toBe(404);
  });
});

// =====================================================================
// 9. Preferences
// =====================================================================

describe("Preferences", () => {
  test("GET /api/preferences returns null initially", async () => {
    const res = await authFetch("/api/preferences", aliceToken);
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.household_id).toBe(household.household_id);
    expect(body.preferences).toBeNull();
  });

  test("PUT /api/preferences creates preferences", async () => {
    const res = await authFetch("/api/preferences", aliceToken, {
      method: "PUT",
      body: JSON.stringify({
        hard_constraints: {
          allergies: ["shellfish"],
          forbidden_foods: ["liver"],
          max_weekly_budget: 200,
        },
        soft_preferences: {
          cuisines: { mediterranean: 0.8, japanese: 0.6 },
          spice_tolerance: "medium",
        },
        convenience_mix: {
          batch_cook_dinners: { min: 2, max: 4 },
        },
        autonomy_mode: "approve_checkout",
      }),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.status).toBe("updated");
  });

  test("GET /api/preferences returns saved preferences", async () => {
    const res = await authFetch("/api/preferences", aliceToken);
    const body = await res.json() as any;
    expect(body.hard_constraints.allergies).toEqual(["shellfish"]);
    expect(body.hard_constraints.forbidden_foods).toEqual(["liver"]);
    expect(body.soft_preferences.cuisines.mediterranean).toBe(0.8);
    expect(body.autonomy_mode).toBe("approve_checkout");
    expect(body.convenience_mix.batch_cook_dinners).toEqual({ min: 2, max: 4 });
  });

  test("PUT /api/preferences merges with existing", async () => {
    const res = await authFetch("/api/preferences", aliceToken, {
      method: "PUT",
      body: JSON.stringify({
        soft_preferences: {
          spice_tolerance: "hot",
          vegetable_bias: 0.7,
        },
        autonomy_mode: "autopilot",
      }),
    });
    expect(res.status).toBe(200);

    const get = await authFetch("/api/preferences", aliceToken);
    const body = await get.json() as any;
    // Old fields preserved
    expect(body.hard_constraints.allergies).toEqual(["shellfish"]);
    // Updated fields
    expect(body.soft_preferences.spice_tolerance).toBe("hot");
    expect(body.soft_preferences.vegetable_bias).toBe(0.7);
    // Merged (old cuisine preferences preserved)
    expect(body.soft_preferences.cuisines.mediterranean).toBe(0.8);
    expect(body.autonomy_mode).toBe("autopilot");
  });
});

// =====================================================================
// 10. Subscription verify endpoint
// =====================================================================

describe("Subscription verify", () => {
  test("POST /api/subscriptions/verify activates paid subscription", async () => {
    const res = await authFetch("/api/subscriptions/verify", aliceToken, {
      method: "POST",
      body: JSON.stringify({
        original_transaction_id: "txn_test_12345",
        product_id: "com.nutrition.premium.monthly",
        expires_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      }),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.status).toBe("verified");
    expect(body.subscription.status).toBe("active");
    expect(body.subscription.product_id).toBe("com.nutrition.premium.monthly");
  });
});

// =====================================================================
// 11. Cross-household isolation
// =====================================================================

describe("Cross-household isolation", () => {
  test("Separate household cannot see first household pantry data", async () => {
    const otherHousehold = await createHousehold(
      "Other Household",
      [{ name: "Eve", email: `eve-${Date.now()}@test.com`, role: "admin" }],
    );
    const eveToken = otherHousehold.members[0].token;

    // Eve's pantry should be empty (she doesn't see Alice's items)
    const res = await authFetch("/api/pantry", eveToken);
    const body = await res.json() as any;
    expect(body.household_id).toBe(otherHousehold.household_id);
    expect(body.item_count).toBe(0);
  });
});

// =====================================================================
// 12. 404 fallback
// =====================================================================

describe("404 handling", () => {
  test("Unknown route returns 404 with path", async () => {
    const res = await anonFetch("/api/nonexistent");
    expect(res.status).toBe(404);
    const body = await res.json() as any;
    expect(body.error).toBe("Not found");
    expect(body.path).toBe("/api/nonexistent");
  });
});
