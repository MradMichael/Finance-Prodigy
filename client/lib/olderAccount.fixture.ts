// Tests only: a device's account as one made before 4 July 2026 left it (docs/plans/older-data-keys.md), written out by
// hand: the data key made from the password with 120,000 rounds, everything on the device locked with it.
import { rewrapEnvelopes, sealWithDek, openWithDek, deriveRecoveryToken, fromB64, toB64, type Envelope } from "./crypto";
import type { StoredUser } from "./auth";
import type { NextDataKey } from "./dataKey";

export const OLDER_SINCE = "2026-06-15T09:00:00.000Z";
export const readRow = (email: string): StoredUser => (JSON.parse(localStorage.getItem("essa_users_v1")!) as StoredUser[]).find((u) => u.email === email)!;
export const putRow = (row: StoredUser): void =>
  localStorage.setItem("essa_users_v1", JSON.stringify((JSON.parse(localStorage.getItem("essa_users_v1")!) as StoredUser[]).map((u) => (u.id === row.id ? row : u))));

export async function keyFromPassword(password: string, userId: string): Promise<Uint8Array> {
  const e = new TextEncoder();
  const k = await crypto.subtle.importKey("raw", e.encode(password), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", salt: e.encode(`essa-v1-${userId}`), iterations: 120_000, hash: "SHA-256" }, k, 256));
}

/** Everything on this device locked with an account's data key: the item's name and its stored text. */
export function lockedItems(userId: string): [string, string][] {
  return Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!).filter((k) => k.includes(userId)).map((k) => [k, localStorage.getItem(k)!] as [string, string])
    .filter(([, v]) => { try { const e = JSON.parse(v) as Partial<Envelope>; return e.v === 1 && !!e.iv && !!e.ct; } catch { return false; } });
}

/**
 * Turns this device's account, signed in with `password` (its session's key is `from`), into an older one with the same
 * data and signs it out. Returns the key and the recovery code that go with it.
 */
export async function makeOlder(email: string, password: string, from: Uint8Array): Promise<{ dek: Uint8Array; recoveryCode: string }> {
  const row = readRow(email);
  const dek = await keyFromPassword(password, row.id);
  for (const [key, raw] of lockedItems(row.id)) localStorage.setItem(key, await sealWithDek(dek, (await openWithDek(from, raw))!));
  const { wrappedPassword, wrappedRecovery, recoveryCode } = await rewrapEnvelopes(dek, password, row.id);
  putRow({ ...row, createdAt: OLDER_SINCE, wrappedDekPassword: wrappedPassword, wrappedDekRecovery: wrappedRecovery, recoveryTokenEnc: await sealWithDek(dek, await deriveRecoveryToken(recoveryCode, email)) });
  sessionStorage.clear();
  localStorage.removeItem("essa_session_v1");
  return { dek, recoveryCode };
}

/** The new key's entry in the row, as a replacement writes it first. */
export async function nextKeyFor(row: StoredUser, oldDek: Uint8Array, password: string, id = "k1"): Promise<{ next: NextDataKey; newDek: Uint8Array; recoveryCode: string }> {
  const newDek = crypto.getRandomValues(new Uint8Array(32));
  const { wrappedPassword, wrappedRecovery, recoveryCode } = await rewrapEnvelopes(newDek, password, row.id);
  return {
    newDek, recoveryCode,
    next: { id, underOld: await sealWithDek(oldDek, toB64(newDek)), wrappedDekPassword: wrappedPassword, wrappedDekRecovery: wrappedRecovery, recoveryTokenEnc: await sealWithDek(newDek, await deriveRecoveryToken(recoveryCode, row.email)) },
  };
}

export const keyInThisTab = (): Uint8Array => fromB64(sessionStorage.getItem("essa_ek_v1")!);
