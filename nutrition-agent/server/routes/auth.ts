/**
 * Auth routes — simple token-based auth for a household app.
 */

import type { MiddlewareHandler } from "hono";
import { Hono } from "hono";
import { z } from "zod";
import { appDb, getSubscriptionStatus, startTrial, stmts } from "../db.ts";
import { dbGet, dbRun } from "../db-utils.ts";
import { ApiError, parseJsonBody, withErrorHandling } from "../http.ts";
import { hashToken, tokenExpiresAt } from "../middleware/security.ts";

export type AuthUser = {
  user_id: string;
  household_id: string;
  user_name: string;
  email: string | null;
  role: string;
};

type Env = {
  Variables: {
    user: AuthUser;
  };
};

type TokenRow = {
  token_hash: string;
  user_id: string;
  household_id: string;
  expires_at: string;
  user_name: string;
  email: string | null;
  role: string;
};

type LoginRow = {
  id: string;
  household_id: string;
  name: string;
  email: string | null;
  role: string;
  household_name: string;
};

const registerSchema = z.object({
  household_name: z.string().min(1).max(200),
  members: z.array(
    z.object({
      name: z.string().min(1).max(200),
      email: z.string().email().optional(),
      role: z.enum(["admin", "member"]).default("member"),
    }),
  ).min(1).max(10),
});

const loginSchema = z.object({
  email: z.string().email(),
});

export const authMiddleware: MiddlewareHandler<Env> = async (c, next) => {
  try {
    const authHeader = c.req.header("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      throw new ApiError(401, "invalid_authorization_header", "Missing or invalid Authorization header");
    }

    const token = authHeader.slice(7);
    const row = dbGet(
      stmts.getTokenInfo,
      "authMiddleware.getTokenInfo",
      hashToken(token),
    ) as TokenRow | null;

    if (!row) {
      throw new ApiError(401, "invalid_token", "Invalid token");
    }

    if (new Date(`${row.expires_at}Z`) < new Date()) {
      throw new ApiError(401, "expired_token", "Token expired");
    }

    c.set("user", {
      user_id: row.user_id,
      household_id: row.household_id,
      user_name: row.user_name,
      email: row.email,
      role: row.role,
    } satisfies AuthUser);

    await next();
  } catch (error) {
    if (error instanceof ApiError) {
      return c.json({
        error: {
          code: error.code,
          message: error.message,
          ...(error.details !== undefined ? { details: error.details } : {}),
        },
      }, error.status);
    }

    console.error("[auth] authMiddleware:", error);
    return c.json({
      error: {
        code: "internal_error",
        message: "Internal server error",
      },
    }, 500);
  }
};

const auth = new Hono<Env>();

auth.post("/register", withErrorHandling("auth.register", async (c) => {
  const { household_name, members } = await parseJsonBody(c, registerSchema);
  const householdId = crypto.randomUUID();
  const createdMembers: Array<{ name: string; user_id: string; token: string }> = [];

  const insertAll = appDb.transaction(() => {
    dbRun(stmts.insertHousehold, "auth.register.insertHousehold", householdId, household_name);

    for (const member of members) {
      const userId = crypto.randomUUID();
      const token = crypto.randomUUID();

      dbRun(
        stmts.insertUser,
        "auth.register.insertUser",
        userId,
        householdId,
        member.name,
        member.email ?? null,
        member.role,
      );
      dbRun(
        stmts.insertToken,
        "auth.register.insertToken",
        hashToken(token),
        userId,
        householdId,
        tokenExpiresAt(),
      );

      createdMembers.push({
        name: member.name,
        user_id: userId,
        token,
      });
    }
  });

  insertAll();
  startTrial(householdId);

  return c.json({
    household_id: householdId,
    household_name,
    members: createdMembers,
    subscription: getSubscriptionStatus(householdId),
  }, 201);
}));

auth.post("/login", withErrorHandling("auth.login", async (c) => {
  const { email } = await parseJsonBody(c, loginSchema);
  const row = dbGet(stmts.getUserByEmail, "auth.login.getUserByEmail", email) as LoginRow | null;

  if (!row) {
    throw new ApiError(401, "invalid_credentials", "Invalid credentials");
  }

  const token = crypto.randomUUID();
  dbRun(
    stmts.insertToken,
    "auth.login.insertToken",
    hashToken(token),
    row.id,
    row.household_id,
    tokenExpiresAt(),
  );

  return c.json({
    token,
    user_id: row.id,
    household_id: row.household_id,
    name: row.name,
    role: row.role,
    subscription: getSubscriptionStatus(row.household_id),
  });
}));

export default auth;
