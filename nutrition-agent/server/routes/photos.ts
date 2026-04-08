/**
 * Photo routes — upload meal photos and get calorie estimates.
 */

import { Hono } from "hono";
import { z } from "zod";
import { DATA_DIR } from "../config.ts";
import { stmts } from "../db.ts";
import { dbAll, dbRun } from "../db-utils.ts";
import { ApiError, safeJsonParse, validateWithSchema, withErrorHandling } from "../http.ts";
import { safeImageExtension, sanitizeFilename } from "../middleware/security.ts";
import { authMiddleware, type AuthUser } from "./auth.ts";

type Env = { Variables: { user: AuthUser } };

interface PhotoLogRow {
  id: string;
  user_id: string;
  household_id: string;
  filename: string;
  estimate_json: string | null;
  status: string;
  created_at: string;
}

const photos = new Hono<Env>();
photos.use("*", authMiddleware);

const uploadPhotoSchema = z.object({
  photo: z.instanceof(File)
    .refine((file) => file.size > 0, "Photo must not be empty")
    .refine((file) => file.size <= 10 * 1024 * 1024, "Photo must be 10MB or smaller")
    .refine((file) => file.type.startsWith("image/"), "Photo must be an image"),
  person_id: z.string().min(1).max(100).optional(),
  context: z.string().min(1).max(1_000).optional(),
});

function getFormStringValue(formData: FormData, key: string): string | undefined {
  const value = formData.get(key);
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

photos.post("/", withErrorHandling<Env>("photos.upload", async (c) => {
  const user = c.get("user");
  const contentType = c.req.header("content-type") ?? "";

  if (!contentType.includes("multipart/form-data")) {
    throw new ApiError(400, "invalid_content_type", "Expected multipart/form-data");
  }

  const formData = await c.req.formData();
  const { photo, person_id, context } = validateWithSchema(uploadPhotoSchema, {
    photo: formData.get("photo"),
    person_id: getFormStringValue(formData, "person_id") ?? user.user_id,
    context: getFormStringValue(formData, "context"),
  });

  const photoId = crypto.randomUUID();
  const originalName = sanitizeFilename(photo.name || `${photoId}.jpg`);
  const extension = safeImageExtension(originalName);
  const filename = `${photoId}.${extension}`;
  const filepath = `${DATA_DIR}/photos/${filename}`;
  const buffer = await photo.arrayBuffer();

  await Bun.write(filepath, buffer);

  dbRun(
    stmts.insertPhotoLog,
    "photos.upload.insertPhotoLog",
    photoId,
    user.user_id,
    user.household_id,
    filename,
    null,
    "pending",
  );

  let estimate: Record<string, unknown> | null = null;
  const apiKey = process.env.ANTHROPIC_API_KEY;

  if (apiKey) {
    try {
      const imageBase64 = Buffer.from(buffer).toString("base64");
      const mediaType = extension === "png" ? "image/png" : "image/jpeg";
      const contextLine = context ? `\nAdditional context: "${context}"` : "";

      const response = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: "claude-sonnet-4-20250514",
          max_tokens: 2048,
          messages: [
            {
              role: "user",
              content: [
                {
                  type: "image",
                  source: { type: "base64", media_type: mediaType, data: imageBase64 },
                },
                {
                  type: "text",
                  text: `Analyze this food photo and estimate the calorie and macro content.${contextLine}

Return ONLY a JSON object with fields for is_food, source, items, total_calories, total_protein_g, total_carbs_g, total_fat_g, overall_confidence, restaurant_name, clarification_needed, clarification_question.`,
                },
              ],
            },
          ],
        }),
      });

      if (response.ok) {
        const result = await response.json() as { content?: Array<{ type: string; text: string }> };
        const text = result.content?.[0]?.text ?? "{}";
        const jsonMatch = text.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          estimate = JSON.parse(jsonMatch[0]) as Record<string, unknown>;
        }
      } else {
        console.error(`[photos] Vision request failed with status ${response.status}`);
      }
    } catch (error) {
      console.error("[photos] Vision estimation error:", error);
    }
  }

  const status = estimate ? "estimated" : "pending";
  dbRun(
    stmts.updatePhotoLog,
    "photos.upload.updatePhotoLog",
    photoId,
    estimate ? JSON.stringify(estimate) : null,
    status,
  );

  return c.json({
    photo_id: photoId,
    filename,
    status,
    person_id,
    estimate,
  }, 201);
}));

photos.get("/", withErrorHandling<Env>("photos.list", async (c) => {
  const user = c.get("user");
  const requestedLimit = Number(c.req.query("limit") ?? "20");
  const limit = Number.isFinite(requestedLimit) && requestedLimit > 0
    ? Math.min(requestedLimit, 100)
    : 20;
  const rows = dbAll(
    stmts.getPhotoLogs,
    "photos.list.getPhotoLogs",
    user.household_id,
    limit,
  ) as PhotoLogRow[];

  return c.json({
    count: rows.length,
    logs: rows.map((row) => ({
      photo_id: row.id,
      user_id: row.user_id,
      filename: row.filename,
      status: row.status,
      estimate: safeJsonParse(row.estimate_json, null as Record<string, unknown> | null),
      created_at: row.created_at,
    })),
  });
}));

export default photos;
