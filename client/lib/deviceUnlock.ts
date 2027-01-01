// App plan item 3 (owner, 2026-12-12, "Start building"): in the phone app, a fingerprint or face opens ESSA after a
// restart in place of the password. The website keeps D1 (the password at every cold start): none of this runs there.
//
// What is kept, and where: the account's data key and its backup token, which a password sign-in puts in
// sessionStorage, are also saved by the phone's own secure storage (Android Keystore) behind a key that only a
// fresh fingerprint or face check opens (BIOMETRY_CURRENT_SET, no grace period: every read asks). A fingerprint
// added later invalidates it, so someone who adds theirs can't open ESSA; the person then signs in with their
// password and can turn it on again. Page storage holds only which account it's for (no secret), so the sign-in
// page knows to offer it.
//
// It is switched off by: Sign out (the explicit one), deleting the account, and every path that changes the
// password on this device (the saved backup token comes from the password).
import { isAppBuild } from "./appTarget";
import { t } from "./words";

/** The part of @capgo/capacitor-native-biometric this uses (its setData / getSecureData API, v9). */
export interface UnlockPlugin {
  isAvailable(o?: { useFallback?: boolean }): Promise<{ isAvailable: boolean }>;
  setData(o: { key: string; value: string; accessControl?: number; authValidityDuration?: number; title?: string; negativeButtonText?: string }): Promise<void>;
  getSecureData(o: { key: string; title?: string; subtitle?: string; negativeButtonText?: string }): Promise<{ value: string }>;
  deleteData(o: { key: string }): Promise<void>;
}

const SECRET_KEY = "essa.unlock.v1";
const MARK = "essa_device_unlock_v1";
const DECLINED = (userId: string) => `essa_device_unlock_declined_${userId}`;
const BIOMETRY_CURRENT_SET = 1;
/** The plugin's code when nothing protected is stored (deleted, or dropped by Android after a fingerprint change). */
const NOTHING_STORED = "21";

export const DEVICE_UNLOCK = {
  get offerTitle() { return t("Unlock with your fingerprint next time?"); },
  get offerBody() { return t("ESSA will open with your fingerprint or face instead of your password. Signing out switches it off."); },
  get turnOn() { return t("Turn on"); },
  get notNow() { return t("Not now"); },
  get unlock() { return t("Unlock with fingerprint or face"); },
  get usePassword() { return t("Use password"); },
  get promptTitle() { return t("Unlock ESSA"); },
  get setupTitle() { return t("Turn on fingerprint unlock"); },
  get switchedOff() { return t("Fingerprint unlock was switched off because this phone's fingerprints or face changed. Sign in with your password to turn it on again."); },
  get failed() { return t("Fingerprint unlock didn't work this time. Sign in with your password."); },
};

let override: UnlockPlugin | null = null;
/** Tests swap the phone's plugin for a fake; null puts the real one back. */
export function setDeviceUnlockPluginForTests(p: UnlockPlugin | null): void { override = p; }

async function plugin(): Promise<UnlockPlugin> {
  if (override) return override;
  // Not the plugin object itself as the promise's value: a Capacitor plugin is a proxy whose `then` is a native
  // call, so awaiting it throws. A plain object that calls through to it.
  const nb = (await import("@capgo/capacitor-native-biometric")).NativeBiometric as unknown as UnlockPlugin;
  return {
    isAvailable: (o) => nb.isAvailable(o),
    setData: (o) => nb.setData(o),
    getSecureData: (o) => nb.getSecureData(o),
    deleteData: (o) => nb.deleteData(o),
  };
}

interface Saved { v: 1; userId: string; email: string; name: string; dek: string; syncToken: string; /** The data key's id, for an account whose key was replaced (docs/plans/older-data-keys.md). */ keyId?: string }

/** True in the app when the phone has a fingerprint or face set up. Never on the website. */
export async function canOfferDeviceUnlock(): Promise<boolean> {
  if (!isAppBuild()) return false;
  try { return (await (await plugin()).isAvailable({ useFallback: false })).isAvailable === true; }
  catch { return false; }
}

/** The account device unlock is on for, if any (no secret: just whose it is). */
export function deviceUnlockAccount(): { userId: string; email: string } | null {
  if (!isAppBuild()) return null;
  try {
    const v = JSON.parse(localStorage.getItem(MARK) ?? "null");
    return v && typeof v.userId === "string" && typeof v.email === "string" ? { userId: v.userId, email: v.email } : null;
  } catch { return null; }
}

/** Saves this unlocked session's key behind the phone's biometric lock. The phone asks for a fingerprint to save it. */
export async function turnOnDeviceUnlock(): Promise<{ ok: boolean }> {
  if (!isAppBuild()) return { ok: false };
  const { getSession } = await import("./auth");
  const { getActiveDek, getSyncToken, toB64, dataKeyIdOf } = await import("./crypto");
  const session = getSession();
  const dek = getActiveDek();
  const syncToken = getSyncToken();
  if (!session || !dek || !syncToken) return { ok: false };
  const saved: Saved = { v: 1, userId: session.userId, email: session.email, name: session.name, dek: toB64(dek), syncToken };
  const keyId = dataKeyIdOf(session.userId);
  if (keyId) saved.keyId = keyId;
  try {
    await (await plugin()).setData({
      key: SECRET_KEY, value: JSON.stringify(saved), accessControl: BIOMETRY_CURRENT_SET, authValidityDuration: 0,
      title: DEVICE_UNLOCK.setupTitle, negativeButtonText: t("Cancel"),
    });
  } catch { return { ok: false }; }
  localStorage.setItem(MARK, JSON.stringify({ userId: session.userId, email: session.email }));
  localStorage.removeItem(DECLINED(session.userId));
  return { ok: true };
}

/** Asks the phone for a fingerprint or face, and on a match brings the session back. `error` is "" for a cancel. */
export async function unlockWithDevice(): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!deviceUnlockAccount()) return { ok: false, error: "" };
  let raw: string;
  try {
    raw = (await (await plugin()).getSecureData({ key: SECRET_KEY, title: DEVICE_UNLOCK.promptTitle, negativeButtonText: DEVICE_UNLOCK.usePassword })).value;
  } catch (e) {
    if (String((e as { code?: unknown })?.code) === NOTHING_STORED) {
      forgetDeviceUnlock();
      return { ok: false, error: DEVICE_UNLOCK.switchedOff };
    }
    return { ok: false, error: "" }; // a cancel, or "use password": the form is there
  }
  let saved: Saved;
  try {
    saved = JSON.parse(raw);
    if (saved?.v !== 1 || !saved.userId || !saved.dek || !saved.syncToken) throw new Error("bad");
  } catch {
    forgetDeviceUnlock();
    return { ok: false, error: DEVICE_UNLOCK.failed };
  }
  const { restoreUnlockedSession } = await import("./auth");
  if (!restoreUnlockedSession(saved)) {
    forgetDeviceUnlock();
    return { ok: false, error: DEVICE_UNLOCK.failed };
  }
  return { ok: true };
}

/** Switches device unlock off: the mark at once, the phone's saved key as soon as the phone answers. */
export function forgetDeviceUnlock(): void {
  try { localStorage.removeItem(MARK); } catch { /* storage unavailable */ }
  if (!isAppBuild() && !override) return;
  plugin().then((p) => p.deleteData({ key: SECRET_KEY })).catch(() => { /* nothing stored, or no plugin */ });
}

/** Switches device unlock off if it's on for this email (a password change on this device makes its token stale). */
export function forgetDeviceUnlockFor(email: string): void {
  const on = deviceUnlockAccount();
  if (on && on.email === email.toLowerCase().trim()) forgetDeviceUnlock();
}

export function declineDeviceUnlock(userId: string): void {
  try { localStorage.setItem(DECLINED(userId), "1"); } catch { /* storage unavailable */ }
}

export function wasDeviceUnlockDeclined(userId: string): boolean {
  try { return localStorage.getItem(DECLINED(userId)) === "1"; } catch { return false; }
}
