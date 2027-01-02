/**
 * The Express app, built without listening and without process-level
 * handlers, so tests can construct it (audit 2.4.156). index.ts owns the
 * process: it installs the uncaught-error handlers and calls listen.
 *
 * A FACTORY, not a module-level instance, so each test file gets fresh
 * rate limiters -- otherwise every test in a run would draw from the same
 * 30-per-15-minute bucket. Moved verbatim from index.ts; nothing about the
 * middleware, the limits or the route order changed.
 */
import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { createAccountLimit } from "./lib/accountLimit";
import { signInGuardStore } from "./lib/signInGuard";
import { createCopyCreationLimit } from "./lib/copyCreationLimit";
import { createEmailCheck } from "./lib/emailCheck";
import { gmailScriptSender } from "./lib/emailSender";
import { ZodError } from "zod";
import sync from "./routes/sync";
import auth from "./routes/auth";
import events from "./routes/events";
import cspReport from "./routes/cspReport";
import clientErrors from "./routes/clientErrors";
import words from "./routes/words";
import { createChangedWords } from "./lib/changedWords";
import { logger } from "./lib/logger";
import { limiterKey } from "./lib/clientKey";
import { allowedOrigins } from "./lib/allowedOrigins";

export function createApp(): express.Express {
  const app = express();
  // SEC-07 (owner, session 25, item 4b; merged in session 28): wrong credentials counted per account, one count per app.
  app.locals.accountLimit = createAccountLimit(signInGuardStore);
  // SEC-05 (owner, session 30): new server copies counted per client address, one count per app.
  app.locals.copyCreationLimit = createCopyCreationLimit();
  // The French and Arabic lines the owner changed, one copy in memory per app.
  app.locals.changedWords = createChangedWords();
  // docs/plans/email-code.md: off until its settings and its table are there.
  app.locals.emailCheck = createEmailCheck(gmailScriptSender);
  // Railway (like most PaaS hosts) puts exactly one reverse proxy in front of
  // this process. Without this, express-rate-limit's default keyGenerator
  // (req.ip) resolves to that proxy's own address for every request — every
  // real user collapses onto the SAME rate-limit bucket, turning "100 sync
  // requests per user per 15 min" into "100 total for the whole app." Trusting
  // exactly one hop (not `true`, which would trust an unbounded chain and let
  // a client spoof X-Forwarded-For) is the correct setting for this topology.
  // SEC-04 / R1 (session 55): behind the site's own proxy route that one hop is the site, the same for every
  // person, so each limiter keys on lib/clientKey.ts's address instead: the person's, when the request proves it
  // came from our proxy; otherwise this one. This stays 1: 2 would believe a direct caller's own header.
  app.set("trust proxy", 1);
  // crossOriginResourcePolicy defaults to "same-origin", which would make
  // browsers block the client's fetch to this API — the client is always a
  // different origin from this server (different port in dev, different
  // domain once deployed), so that's the one default this API needs to opt out of.
  app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
  // App plan item 1 (2026-12-12): the website's origin, plus the phone app's when APP_ORIGINS lists them
  // (lib/allowedOrigins.ts). With APP_ORIGINS unset the one origin is passed as before, as a string, so the
  // website's answers are unchanged byte for byte; a list makes cors() answer each caller with its own origin.
  const origins = allowedOrigins();
  app.use(cors({ origin: origins.length === 1 ? origins[0] : origins }));

  // Content-policy violation reports (FB-1c, SEC-03). The route parses its
  // own two content types (application/csp-report, application/reports+json),
  // capped at 8 KB; the app-wide parser below reads only application/json.
  // Its own limiter: a page can batch several reports, but a client sending
  // more than this in 15 minutes is flooding, not reporting.
  const cspReportLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 60,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: limiterKey,
    message: { error: "Too many requests. Please wait a few minutes and try again." },
  });
  app.use("/api/csp-report", cspReportLimiter, cspReport);

  // INF-02 (owner, session 30): the app's error reports (routes/clientErrors.ts parses its own
  // 8 KB body). A page sends at most five a load; more than this in 15 minutes is a flood.
  const clientErrorsLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: limiterKey,
    message: { error: "Too many requests. Please wait a few minutes and try again." },
  });
  app.use("/api/client-errors", clientErrorsLimiter, clientErrors);

  // express.json()'s own default limit (100kb) is well under sync.ts's
  // documented 2MB payload cap — without raising it here, any push over
  // ~100KB never reaches that check at all; body-parser rejects it first
  // with a raw, unfriendly 413. This just moves the actual cutoff to where
  // the zod validation (and its clear error message) already expects it.
  app.use(express.json({ limit: "3mb" }));

  app.get("/api/health", (_req, res) => res.json({ ok: true, service: "essa-api" }));

  // Generous enough for normal auto-sync usage (debounced client-side, so a
  // real user isn't hammering this), tight enough to bound brute-forcing a
  // sync token via repeated /pull attempts or hammering /push. Tune once
  // real usage patterns are known.
  const syncLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 100,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: limiterKey,
    message: { error: "Too many sync requests. Please wait a few minutes and try again." },
  });
  app.use("/api/sync", syncLimiter, sync);

  // Tighter than the sync limiter — this is an email-existence check, which
  // is inherently an enumeration surface (the response itself reveals
  // whether an email has synced data), so it's worth bounding harder even
  // though a legitimate user only ever triggers it once per sign-up attempt.
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: limiterKey,
    message: { error: "Too many requests. Please wait a few minutes and try again." },
  });
  app.use("/api/auth", authLimiter, auth);

  // Separate instance from authLimiter, even though the settings match today —
  // express-rate-limit keys purely on IP, not path, so sharing one middleware
  // instance across two routes meant they silently drew from the same 30
  // req/15 min bucket. On a shared IP (office NAT, campus network), onboarding
  // event pings could burn down the budget check-email needs, 429-ing a
  // legitimate sign-up attempt for a reason that had nothing to do with it.
  const eventsLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: limiterKey,
    message: { error: "Too many requests. Please wait a few minutes and try again." },
  });
  app.use("/api/events", eventsLimiter, events);

  // The owner's changes to the French and Arabic lines (docs/plans/arabic.md, part 3b).
  const wordsLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 60,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: limiterKey,
    message: { error: "Too many requests. Please wait a few minutes and try again." },
  });
  app.use("/api/words", wordsLimiter, words);

  // Central error handler — Zod issues come back as 422 with details.
  app.use((err: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err instanceof ZodError) {
      return res.status(422).json({ error: "Validation failed", issues: err.issues });
    }
    // express.json() throws a SyntaxError for a malformed request body (bad
    // JSON) — that's a client mistake, not a server fault, so it should come
    // back as a 400 like the validation errors above, not a generic 500.
    if (err instanceof SyntaxError && "body" in err) {
      return res.status(400).json({ error: "Malformed JSON in request body." });
    }
    logger.error("unhandled_request_error", err, { method: req.method, path: req.path });
    res.status(500).json({ error: "Something went wrong on our side. Your data is safe." });
  });
  return app;
}
