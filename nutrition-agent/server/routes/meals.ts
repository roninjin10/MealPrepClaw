/**
 * Meal logging routes — unified endpoint for photo and text-based calorie estimation.
 *
 * POST /api/meals/log          — log a meal (photo or text description)
 * POST /api/meals/log/:id/clarify — answer a clarification question for a previous estimate
 * GET  /api/meals/log          — list recent meal logs
 */

import { Hono } from "hono";
import { z } from "zod";
import { DATA_DIR } from "../config.ts";
import { appDb } from "../db.ts";
import { ApiError, safeJsonParse, validateWithSchema, withErrorHandling } from "../http.ts";
import { safeImageExtension, sanitizeFilename } from "../middleware/security.ts";
import { authMiddleware, type AuthUser } from "./auth.ts";
import {
  estimateFromPhoto,
  estimateFromText,
  reEstimateWithClarification,
} from "../services/calorie-estimator.ts";

type Env = { Variables: { user: AuthUser } };

interface MealLogRow {
  id: string;
  person_id: string;
  household_id: string;
  input_type: string;
  estimate_json: string | null;
  status: string;
  created_at: string;
}

const meals = new Hono<Env>();
meals.use("*", authMiddleware);

// ── POST /api/meals/log — Log a meal (photo or text) ──────────────────

meals.post("/log", withErrorHandling<Env>("meals.log", async (c) => {
  const user = c.get("user");
  const contentType = c.req.header("content-type") ?? "";

  // Multipart: photo-based estimation
  if (contentType.includes("multipart/form-data")) {
    const formData = await c.req.formData();
    const photoFile = formData.get("photo");

    if (!photoFile || !(photoFile instanceof File)) {
      throw new ApiError(400, "missing_photo", "Photo file is required for multipart uploads");
    }

    if (photoFile.size === 0) {
      throw new ApiError(400, "empty_photo", "Photo file must not be empty");
    }

    if (photoFile.size > 10 * 1024 * 1024) {
      throw new ApiError(400, "photo_too_large", "Photo must be 10MB or smaller");
    }

    if (!photoFile.type.startsWith("image/")) {
      throw new ApiError(400, "invalid_photo_type", "File must be an image");
    }

    const personId = getFormStringValue(formData, "person_id") ?? user.user_id;
    const context = getFormStringValue(formData, "context");

    // Save photo to disk
    const photoId = crypto.randomUUID();
    const originalName = sanitizeFilename(photoFile.name || `${photoId}.jpg`);
    const extension = safeImageExtension(originalName);
    const filename = `${photoId}.${extension}`;
    const filepath = `${DATA_DIR}/photos/${filename}`;
    const buffer = await photoFile.arrayBuffer();
    await Bun.write(filepath, buffer);

    // Run estimation pipeline
    const imageBase64 = Buffer.from(buffer).toString("base64");
    const mediaType = extension === "png" ? "image/png" : "image/jpeg";

    const result = await estimateFromPhoto(
      imageBase64,
      mediaType,
      personId,
      user.household_id,
      context,
      filename,
    );

    return c.json({
      meal_log_id: result.meal_log_id,
      input_type: "photo",
      filename,
      status: result.estimate.clarification_needed ? "needs_clarification" : "estimated",
      person_id: personId,
      estimate: result.estimate,
      pantry_deduction: result.pantry_deduction ?? null,
    }, 201);
  }

  // JSON: text-based estimation
  if (contentType.includes("application/json")) {
    const body = await c.req.json() as Record<string, unknown>;

    const description = body.description;
    if (!description || typeof description !== "string" || description.trim().length === 0) {
      throw new ApiError(400, "missing_description", "A text description of the meal is required");
    }

    if (description.length > 2000) {
      throw new ApiError(400, "description_too_long", "Description must be 2000 characters or fewer");
    }

    const personId = (typeof body.person_id === "string" && body.person_id.trim())
      ? body.person_id.trim()
      : user.user_id;
    const context = typeof body.context === "string" ? body.context.trim() : undefined;

    const result = await estimateFromText(
      description.trim(),
      personId,
      user.household_id,
      context,
    );

    return c.json({
      meal_log_id: result.meal_log_id,
      input_type: "text",
      status: result.estimate.clarification_needed ? "needs_clarification" : "estimated",
      person_id: personId,
      estimate: result.estimate,
      pantry_deduction: result.pantry_deduction ?? null,
    }, 201);
  }

  throw new ApiError(400, "invalid_content_type", "Expected multipart/form-data (photo) or application/json (text description)");
}));

// ── POST /api/meals/log/:id/clarify — Answer clarification question ───

const clarifySchema = z.object({
  answer: z.string().min(1).max(1000),
});

meals.post("/log/:id/clarify", withErrorHandling<Env>("meals.clarify", async (c) => {
  const user = c.get("user");
  const mealLogId = c.req.param("id");

  if (!mealLogId) {
    throw new ApiError(400, "missing_id", "Meal log ID is required");
  }

  const body = await c.req.json();
  const { answer } = validateWithSchema(clarifySchema, body);

  // Verify the meal log belongs to this household
  const row = appDb.prepare(
    "SELECT id, household_id, status FROM meal_logs WHERE id = ?",
  ).get(mealLogId) as { id: string; household_id: string; status: string } | null;

  if (!row) {
    throw new ApiError(404, "not_found", "Meal log not found");
  }

  if (row.household_id !== user.household_id) {
    throw new ApiError(403, "forbidden", "You do not have access to this meal log");
  }

  if (row.status !== "needs_clarification") {
    throw new ApiError(400, "already_estimated", "This meal log does not need clarification");
  }

  const result = await reEstimateWithClarification(mealLogId, answer, user.household_id);

  if (!result) {
    throw new ApiError(500, "re_estimation_failed", "Failed to re-estimate meal with clarification");
  }

  return c.json({
    meal_log_id: result.meal_log_id,
    status: result.estimate.clarification_needed ? "needs_clarification" : "estimated",
    estimate: result.estimate,
    pantry_deduction: result.pantry_deduction ?? null,
  });
}));

// ── GET /api/meals/log — List recent meal logs ────────────────────────

meals.get("/log", withErrorHandling<Env>("meals.list", async (c) => {
  const user = c.get("user");
  const requestedLimit = Number(c.req.query("limit") ?? "20");
  const limit = Number.isFinite(requestedLimit) && requestedLimit > 0
    ? Math.min(requestedLimit, 100)
    : 20;

  const rows = appDb.prepare(
    "SELECT * FROM meal_logs WHERE household_id = ? ORDER BY created_at DESC LIMIT ?",
  ).all(user.household_id, limit) as MealLogRow[];

  return c.json({
    count: rows.length,
    logs: rows.map((row) => ({
      meal_log_id: row.id,
      person_id: row.person_id,
      input_type: row.input_type,
      status: row.status,
      estimate: safeJsonParse(row.estimate_json, null as Record<string, unknown> | null),
      created_at: row.created_at,
    })),
  });
}));

// ── Helpers ────────────────────────────────────────────────────────────

function getFormStringValue(formData: FormData, key: string): string | undefined {
  const value = formData.get(key);
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export default meals;
