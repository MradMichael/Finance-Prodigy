/** The French and Arabic lines the owner changes for everyone (docs/plans/arabic.md, part 3b). */
import { Router } from "express";
import { z } from "zod";
import { isOwner } from "../lib/owner";
import { emailSchema, tokenSchema } from "../lib/validation";

const router = Router();

const proofSchema = z.object({ email: emailSchema, token: tokenSchema, strongToken: tokenSchema.optional() });
const NOT_OWNER = { code: "not_owner", error: "This account can't publish changes here." };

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

export default router;
