/**
 * What proves the password to the server (docs/plans/stronger-passwords.md). The app makes two tokens from it: the
 * first with 120,000 rounds, and the strong one from the first with 480,000 more, so a guess at the password from what
 * is stored here costs all 600,000. Only a hash of a token is stored: "v2:" and the strong one's once an app has sent
 * it with proof of the first, else the first one's. Only a password reset from an older app puts a first one's back.
 */
import { createHash, timingSafeEqual } from "crypto";

const STRONG = "v2:";
export const hashToken = (token: string): string => createHash("sha256").update(token).digest("hex");

/** Constant time. The lengths differ only between the two kinds of hash, which says nothing of either token. */
export const hashesEqual = (a: string, b: string): boolean => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export interface Credentials { token: string; strongToken?: string }

/** The hash kept for these: the strong token's when the app sent it. */
export const hashToKeep = ({ token, strongToken }: Credentials): string => (strongToken ? STRONG + hashToken(strongToken) : hashToken(token));

/** "outdated": the account keeps the strong token and the app sent none, so it's from before it. Not a wrong password. */
export function checkCredentials(kept: string, sent: Credentials): "right" | "wrong" | "outdated" {
  const strong = kept.startsWith(STRONG);
  if (strong && !sent.strongToken) return "outdated";
  return hashesEqual(kept, strong ? hashToKeep(sent) : hashToken(sent.token)) ? "right" : "wrong";
}
