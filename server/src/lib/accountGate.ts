/** The per-account lock (accountLimit.ts) as a request meets it: one count per app, whichever route takes the credentials. */
import type { Request, Response } from "express";
import { lockedSentence, type AccountLimit } from "./accountLimit";
import { clientAddress } from "./clientKey";
import { emailRef } from "./emailRef";
import { logger } from "./logger";

export const accountLimit = (req: Request): AccountLimit => req.app.locals.accountLimit as AccountLimit;
/** A locked account is refused here, before any lookup or comparison. True when refused. */
export async function refuseIfLocked(req: Request, res: Response, email: string): Promise<boolean> {
  const ms = await accountLimit(req).lockedFor(email, clientAddress(req));
  if (!ms) return false;
  const seconds = Math.ceil(ms / 1000);
  logger.warn("sync_denied_account_locked", { emailRef: emailRef(email), userAgent: req.header("user-agent") ?? null, retryAfterSeconds: seconds });
  res.setHeader("Retry-After", String(seconds));
  res.status(429).json({ error: lockedSentence(ms), accountLocked: true, retryAfterSeconds: seconds });
  return true;
}
