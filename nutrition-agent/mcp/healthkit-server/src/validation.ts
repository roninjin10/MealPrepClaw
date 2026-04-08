/**
 * Input validation using Zod schemas from the shared schema definitions.
 * Re-exports shared schemas and adds HTTP-specific validation helpers.
 */

import { z } from "zod";
import {
  dailyHealthSchema,
  weeklyHealthSummarySchema,
  workoutSchema,
} from "../../../schemas/health-summary";

// Re-export shared schemas
export { dailyHealthSchema, weeklyHealthSummarySchema, workoutSchema };

// ── HTTP-specific schemas ───────────────────────────────────────────

/** Schema for the source metadata sent by companion apps */
export const sourceMetadataSchema = z.object({
  device_id: z.string().min(1, "device_id is required"),
});

/** POST /v1/daily-summaries body */
export const dailyUploadSchema = z.object({
  summary: dailyHealthSchema,
  source: sourceMetadataSchema.optional(),
});

/** POST /v1/daily-summaries:batch body */
export const batchUploadSchema = z.object({
  summaries: z.array(dailyHealthSchema).min(1).max(30, "Batch size limited to 30 days"),
  source: sourceMetadataSchema.optional(),
});

/** Validate a date string is in YYYY-MM-DD format */
export function isValidDate(str: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(str) && !isNaN(Date.parse(str));
}

// ── Error formatting ────────────────────────────────────────────────

export function formatZodError(err: z.ZodError): { field: string; message: string }[] {
  return err.errors.map((e) => ({
    field: e.path.join("."),
    message: e.message,
  }));
}
