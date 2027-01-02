/**
 * Whether a request comes from ESSA's owner (docs/plans/arabic.md, part 3b): the account named in OWNER_EMAIL, with the same
 * password proof its backup asks for. With OWNER_EMAIL unset, nobody is.
 *
 * Every refusal reads the same, a locked account included, so asking can't tell a stranger which email is the owner's. Wrong
 * tries count toward the account's lock like any other.
 */
import type { Request } from "express";
import { accountLimit } from "./accountGate";
import { clientAddress } from "./clientKey";
import { emailRef } from "./emailRef";
import { logger } from "./logger";
import { prisma } from "./prisma";
import { checkCredentials, type Credentials } from "./syncCredentials";
import { emailSchema } from "./validation";

export async function isOwner(req: Request, email: string, sent: Credentials): Promise<boolean> {
  const owner = emailSchema.safeParse(process.env.OWNER_EMAIL);
  if (!owner.success || owner.data !== email) return false;
  const client = clientAddress(req);
  const refused = (why: string) => { logger.warn("owner_refused", { emailRef: emailRef(email), why }); return false; };
  if (await accountLimit(req).lockedFor(email, client)) return refused("locked");
  const record = await prisma.userSync.findUnique({ where: { email } });
  if (!record?.authTokenHash) return refused("no_backup");
  const proof = checkCredentials(record.authTokenHash, sent);
  if (proof === "wrong") await accountLimit(req).fail(email, client);
  if (proof !== "right") return refused(proof);
  await accountLimit(req).succeed(email, client);
  return true;
}
