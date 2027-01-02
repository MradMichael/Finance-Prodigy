import { Router, type Request, type RequestHandler } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { emailSchema } from "../lib/validation";
import { clientAddress } from "../lib/clientKey";
import type { EmailCheck } from "../lib/emailCheck";
import { EMAIL_LANGUAGES } from "../lib/emailSender";

const router = Router();

const checkEmailSchema = z.object({
  email: emailSchema,
});

/**
 * POST /api/auth/check-email — body: { email } — { exists: boolean }
 *
 * 2.4.165 B: the address travels in the body, not the URL, because a query
 * string is written into the hosts' request logs and a body is not. The old
 * GET ?email= form was accepted alongside this until the client had
 * switched, and is now gone (step 3). An address in a POST's URL is never
 * read.
 *
 * There's no real server-side user registry (see README's roadmap: sign-up
 * only ever writes to that browser's own localStorage), so "exists" here
 * specifically means "this email has synced (pushed) at least once from
 * some device" — the only thing the server can actually know. It's an
 * interim mitigation, not full duplicate-email detection: two people can
 * still register the same email locally on two different devices with no
 * warning until one of them tries to sync. Purpose is narrower but still
 * useful — warn someone signing up with an email that already has synced
 * data elsewhere, before they invest in an account that'll conflict with
 * it the first time they push.
 */
const checkEmail: RequestHandler = async (req, res, next) => {
  try {
    const { email } = checkEmailSchema.parse(req.body);
    const record = await prisma.userSync.findUnique({ where: { email }, select: { id: true } });
    res.json({ exists: record !== null });
  } catch (err) {
    next(err);
  }
};
router.post("/check-email", checkEmail);

// docs/plans/email-code.md: a code emailed to an address, and the right code answered with a ticket. An answer here says
// nothing of whether the address has an account.
const emailCheck = (req: Request): EmailCheck => req.app.locals.emailCheck as EmailCheck;

/** GET /api/auth/email-code: { on }, whether this server can send codes. */
router.get("/email-code", async (req, res, next) => {
  try {
    res.setHeader("Cache-Control", "no-store");
    res.json({ on: await emailCheck(req).on() });
  } catch (err) {
    next(err);
  }
});

/** POST /api/auth/email-code, body { email, language? }: sends a code. In English unless the language is one the email has. */
router.post("/email-code", async (req, res, next) => {
  try {
    const { email } = checkEmailSchema.parse(req.body);
    const language = EMAIL_LANGUAGES.find((l) => l === req.body.language);
    const r = await emailCheck(req).ask(email, clientAddress(req), undefined, language);
    if (r.kind === "sent") return res.json({ ok: true });
    if (r.kind === "off") return res.json({ ok: false, code: "off" });
    if (r.kind === "wait") {
      const retryAfterSeconds = Math.max(1, Math.ceil(r.ms / 1000));
      res.setHeader("Retry-After", String(retryAfterSeconds));
      return res.status(429).json({ code: "wait", retryAfterSeconds, error: "A code was just sent. Please wait before asking for another." });
    }
    return res.status(503).json({ code: r.kind, error: "The code couldn't be sent." });
  } catch (err) {
    next(err);
  }
});

const confirmSchema = z.object({ email: emailSchema, code: z.string().regex(/^\d{6}$/) });

/** POST /api/auth/email-confirm, body { email, code }: { ok, ticket } for the right code. */
router.post("/email-confirm", async (req, res, next) => {
  try {
    const { email, code } = confirmSchema.parse(req.body);
    const r = await emailCheck(req).confirm(email, code);
    if (r.kind === "right") return res.json({ ok: true, ticket: r.ticket });
    if (r.kind === "off") return res.json({ ok: false, code: "off" });
    if (r.kind === "expired") return res.status(400).json({ code: "expired", error: "This code no longer works. Ask for a new one." });
    return res.status(400).json({ code: "wrong_code", triesLeft: r.triesLeft, error: "That isn't the code we sent." });
  } catch (err) {
    next(err);
  }
});

export default router;
