/**
 * Subscription middleware — gate expensive operations behind active subscription or trial.
 */

import type { MiddlewareHandler } from "hono";
import { getSubscriptionStatus } from "../db.ts";
import { authMiddleware, type AuthUser } from "../routes/auth.ts";

type Env = {
  Variables: {
    user: AuthUser;
  };
};

export function requireSubscription(): MiddlewareHandler<Env> {
  return async (c, next) => {
    const user = c.get("user");
    if (!user) {
      return c.json({
        error: {
          code: "authentication_required",
          message: "Authentication required",
        },
      }, 401);
    }

    const subscription = getSubscriptionStatus(user.household_id);
    if (subscription.status === "active" || subscription.status === "trial") {
      c.set("subscription", subscription);
      await next();
      return;
    }

    return c.json({
      error: {
        code: "subscription_required",
        message: "An active subscription or trial is required to use this feature",
      },
      subscription,
    }, 402);
  };
}
