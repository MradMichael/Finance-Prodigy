/** The French and Arabic lines the owner changes for everyone (docs/plans/arabic.md, part 3b). */
import { Router, type Request, type RequestHandler } from "express";
import { z } from "zod";
import type { Change, ChangedWords, Language } from "../lib/changedWords";
import { logger } from "../lib/logger";
import { isOwner } from "../lib/owner";
import { emailSchema, tokenSchema } from "../lib/validation";
import { lineIsRight } from "../lib/wording";

const router = Router();
const changedWords = (req: Request) => req.app.locals.changedWords as ChangedWords;

const proof = { email: emailSchema, token: tokenSchema, strongToken: tokenSchema.optional() };
const proofSchema = z.object(proof);
const NOT_OWNER = { code: "not_owner", error: "This account can't publish changes here." };

const language = z.enum(["fr", "ar"]);
const text = z.string().max(3000);
const publishSchema = z.object({
  ...proof,
  changes: z.array(z.object({ language, english: z.string().min(1).max(2000), line: z.union([text, z.record(z.string(), text)]).nullable() })).min(1).max(1000),
});

// POST /api/words/owner — body: { email, token, strongToken? }. Says whether this account may publish, and nothing else.
router.post("/owner", async (req, res, next) => {
  try {
    const { email, token, strongToken } = proofSchema.parse(req.body);
    if (!(await isOwner(req, email, { token, strongToken }))) return res.status(403).json(NOT_OWNER);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// POST /api/words/publish — body: { email, token, strongToken?, changes: [{ language, english, line }] }. All of them or none.
router.post("/publish", async (req, res, next) => {
  try {
    const { email, token, strongToken, changes } = publishSchema.parse(req.body);
    if (!(await isOwner(req, email, { token, strongToken }))) return res.status(403).json(NOT_OWNER);
    const wrong = changes.filter((c) => c.line !== null && !lineIsRight(c.english, c.line)).map((c) => c.english);
    if (wrong.length > 0) return res.status(422).json({ code: "wrong_line", error: "A line has a figure missing or a form left empty.", lines: wrong });
    await changedWords(req).publish(changes as Change[]);
    logger.info("words_published", { changes: changes.length });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// GET /api/words/fr and /api/words/ar — the changed lines, for anyone: they're what the screens say. Nothing about who asks is read.
const linesIn = (asked: Language): RequestHandler => async (req, res, next) => {
  try {
    const lines = await changedWords(req).of(asked);
    if (lines === null) return res.status(503).json({ error: "The changed lines can't be read right now." });
    res.json({ lines });
  } catch (err) {
    next(err);
  }
};
router.get("/fr", linesIn("fr"));
router.get("/ar", linesIn("ar"));

export default router;
