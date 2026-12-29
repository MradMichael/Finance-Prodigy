/**
 * TODO 154 (owner, 2026-12-07): a minimum version for uploads.
 *
 * - The schema floor: a push whose data is older than the stored copy's (`schemaVersion`; none counts as 0, the
 *   owner's Q3) is refused, so an app that hasn't been reloaded can't write an older shape over a newer one.
 * - The build floor: MIN_CLIENT_BUILT_AT (an instant), when set on the server, refuses a push from a build made
 *   before it, or one that sends no build (the owner's Q1). It is for a change a schema bump can't express (#36).
 * - The build: { commit, builtAt }, baked into the page when it's built and sent with every push.
 *
 * The two sentences are the client's: S1 is NEWER_BACKUP_MESSAGE (approved, session 15); S2 the owner approved on
 * 2026-12-07 (Q2). The server sends them for apps that don't know the code; a client test pins the copies equal.
 */
import { z } from "zod";
import { logger } from "./logger";

export const OUTDATED_SCHEMA_SENTENCE = "Your backup was saved by a newer version of ESSA, so this device has stopped syncing. Reload ESSA to update it. Until then, changes stay on this device.";
export const OUTDATED_BUILD_SENTENCE = "This version of ESSA is out of date, so this device has stopped syncing. Reload ESSA to update it. Until then, changes stay on this device.";

/** The build a push says it came from: the deploy's commit (7 hex) when it has one, and when it was built (UTC). */
export const buildSchema = z.object({
  commit: z.string().regex(/^[0-9a-f]{7}$/).nullable(),
  builtAt: z.string().datetime(),
});
export type ClientBuild = z.infer<typeof buildSchema>;

/** A schema version: a whole number, else 0 (absent, or not one). */
function versionOf(v: unknown): number {
  return typeof v === "number" && Number.isInteger(v) ? v : 0;
}
/** The version the push's data carries. */
export function pushedSchemaVersion(data: Record<string, unknown>): number {
  return versionOf(data.schemaVersion);
}
/**
 * The stored copy's version, or null when the copy can't be read (not JSON, or not an object). The route treats null as no
 * floor and says so in one line (the owner, 2026-12-07, after #52). A readable copy with no version is version 0.
 */
export function storedSchemaVersion(dataJson: string): number | null {
  try {
    const parsed: unknown = JSON.parse(dataJson);
    return parsed !== null && typeof parsed === "object" ? versionOf((parsed as Record<string, unknown>).schemaVersion) : null;
  } catch {
    return null;
  }
}

let warnedFor: string | null = null;
/** MIN_CLIENT_BUILT_AT as a time (ms), or null: unset, or not a time (said once in the log, as a setting). */
export function minClientBuiltAt(): number | null {
  const raw = process.env.MIN_CLIENT_BUILT_AT;
  if (!raw) return null;
  const at = Date.parse(raw);
  if (Number.isNaN(at)) {
    if (warnedFor !== raw) { warnedFor = raw; logger.warn("config_min_client_built_at_unreadable", {}); }
    return null;
  }
  return at;
}

/** Below the build floor: no build, or one made before it. */
export function belowBuildFloor(build: ClientBuild | undefined, floor: number): boolean {
  return !build || Date.parse(build.builtAt) < floor;
}

// Encrypted server backup (owner, 23 Dec 2026; docs/plans/encrypted-backup.md). A sealed copy is encrypted on the
// device; the server can't read it and doesn't try. Its outside carries the format and a schemaVersion (the data's
// own plus 1000), which the floors above compare like any copy's. The one rule here: a plain copy never replaces a
// sealed one, so a device that can't seal yet can't undo the encryption.
export const SEALED_FORMAT = "essa-sealed-v2";
export const SEALED_COPY_SENTENCE = "Your backup is now encrypted, and this device needs your password once to open it. Sign out and sign in again here. Your data on this device is safe.";

export function isSealedData(data: Record<string, unknown>): boolean {
  return data.format === SEALED_FORMAT;
}
export function isSealedJson(dataJson: string): boolean {
  try {
    const parsed: unknown = JSON.parse(dataJson);
    return parsed !== null && typeof parsed === "object" && (parsed as Record<string, unknown>).format === SEALED_FORMAT;
  } catch {
    return false;
  }
}

// The wraps of a sealed copy change only together with the credentials they answer to (owner, 25 Dec 2026: "Fix it
// now"; docs/plans/sealed-backup-keys.md).
/** For an app that doesn't know how to send new wraps with new credentials (a draft). */
export const OLD_APP_REWRAP_SENTENCE = "Your backup is encrypted, and this version of ESSA is too old to change its password or recovery code. Reload ESSA to update it, then try again.";

const envelopeSchema = z.object({ v: z.literal(1), iv: z.string().min(1).max(100), ct: z.string().min(1).max(400) });
type Envelope = z.infer<typeof envelopeSchema>;
/** New wraps for the copy as it stood at `copySyncedAt`, sent with the credentials they answer to. */
export const rewrapSchema = z.object({
  wraps: z.object({ password: envelopeSchema, recovery: envelopeSchema }),
  copySyncedAt: z.string().datetime(),
});

/** The same for a new password alone: the recovery code's wrap isn't the app's to change here. */
export const passwordRewrapSchema = z.object({ password: envelopeSchema, copySyncedAt: z.string().datetime() });

/** A stored sealed copy. `previousRecovery` is the server's own: the code that proved the last change, until the new one is saved. */
export interface StoredSealed extends Record<string, unknown> {
  wraps?: { password?: Envelope; recovery?: Envelope };
  previousRecovery?: { tokenHash: string; wrap?: Envelope };
}
export function storedSealed(dataJson: string): StoredSealed | null {
  return isSealedJson(dataJson) ? (JSON.parse(dataJson) as StoredSealed) : null;
}
/** The copy as a phone gets it: without what the server keeps for itself. */
export function withoutPrevious<T extends Record<string, unknown>>(copy: T): T {
  const { previousRecovery: _own, ...rest } = copy;
  return rest as T;
}
const wrapsKey = (copy: Record<string, unknown>): string => {
  const w = copy.wraps as StoredSealed["wraps"];
  return JSON.stringify([w?.password, w?.recovery].map((e) => [e?.iv ?? null, e?.ct ?? null]));
};
export const sameWraps = (a: Record<string, unknown>, b: Record<string, unknown>): boolean => wrapsKey(a) === wrapsKey(b);
