import type { Context, Env, MiddlewareHandler } from "hono";
import { z } from "zod";

type ErrorOptions = {
  cause?: unknown;
  details?: unknown;
  expose?: boolean;
};

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;
  readonly expose: boolean;

  constructor(status: number, code: string, message: string, options: ErrorOptions = {}) {
    super(message, { cause: options.cause });
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = options.details;
    this.expose = options.expose ?? status < 500;
  }
}

export function jsonError(
  _c: Context,
  status: number,
  code: string,
  message: string,
  details?: unknown,
): Response {
  return new Response(
    JSON.stringify({
      error: {
        code,
        message,
        ...(details !== undefined ? { details } : {}),
      },
    }),
    {
      status,
      headers: {
        "content-type": "application/json; charset=UTF-8",
      },
    },
  );
}

export function safeJsonParse<T>(input: string | null | undefined, fallback: T): T {
  if (!input) return fallback;

  try {
    return JSON.parse(input) as T;
  } catch {
    return fallback;
  }
}

export function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown error";
}

export function handleError(c: Context, routeName: string, error: unknown): Response {
  if (error instanceof ApiError) {
    if (!error.expose) {
      console.error(`[http] ${routeName}:`, error.cause ?? error);
    }

    return jsonError(
      c,
      error.status,
      error.code,
      error.message,
      error.expose ? error.details : undefined,
    );
  }

  if (error instanceof z.ZodError) {
    return jsonError(c, 400, "validation_error", "Invalid request body", error.issues);
  }

  console.error(`[http] ${routeName}:`, error);
  return jsonError(c, 500, "internal_error", "Internal server error");
}

export function withErrorHandling<E extends Env = Env>(
  routeName: string,
  handler: (c: Context<E>) => Promise<Response> | Response,
): (c: Context<E>) => Promise<Response> {
  return async (c: Context<E>) => {
    try {
      return await handler(c);
    } catch (error) {
      return handleError(c, routeName, error);
    }
  };
}

export function middlewareWithErrorHandling<E extends Env = Env>(
  middlewareName: string,
  handler: MiddlewareHandler<E>,
): MiddlewareHandler<E> {
  return async (c, next) => {
    try {
      return await handler(c, next);
    } catch (error) {
      return handleError(c, middlewareName, error);
    }
  };
}

export async function parseJsonBody<TSchema extends z.ZodTypeAny>(
  c: Context,
  schema: TSchema,
): Promise<z.infer<TSchema>> {
  let body: unknown;

  try {
    body = await c.req.json();
  } catch (error) {
    throw new ApiError(400, "invalid_json", "Request body must be valid JSON", {
      cause: error,
      expose: true,
    });
  }

  return validateWithSchema(schema, body);
}

export function validateWithSchema<TSchema extends z.ZodTypeAny>(
  schema: TSchema,
  value: unknown,
): z.infer<TSchema> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new ApiError(400, "validation_error", "Invalid request body", {
      details: parsed.error.issues,
      expose: true,
    });
  }

  return parsed.data;
}
