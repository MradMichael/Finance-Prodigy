// App plan item 5 (owner, 2026-12-12): the encrypted data kept in the app's own storage too.
//
// ESSA keeps everything in the page's storage (localStorage): the encrypted records, the accounts list with each
// password-wrapped key, the session and the settings. In the phone app that storage belongs to the web view, which
// the phone can clear. So in the app build every write of an ESSA key ("essa_...") to localStorage is also made to
// the app's own storage (Capacitor Preferences: Android's private app files, kept out of cloud backup and device
// transfer by data_extraction_rules.xml), in the order it was made, and on every start AppStorageGate puts back any
// key the web view lost before a screen reads it. The page's own copy always wins over the app's.
//
// Only what is already in localStorage is copied, as it is there: records stay encrypted, and the unlocked key and
// sync token stay in sessionStorage (decision D1), which is never copied. The website changes in nothing.
import { isAppBuild } from "./appTarget";

export interface AppStoragePlugin {
  get(o: { key: string }): Promise<{ value: string | null }>;
  set(o: { key: string; value: string }): Promise<void>;
  remove(o: { key: string }): Promise<void>;
  keys(): Promise<{ keys: string[] }>;
}

let override: AppStoragePlugin | null = null;
export function setAppStoragePluginForTests(p: AppStoragePlugin | null): void { override = p; }
async function plugin(): Promise<AppStoragePlugin> {
  if (override) return override;
  // A plain object that calls through, never the plugin itself as a promise's value (lib/capacitorPlugins.test.ts).
  const prefs = (await import("@capacitor/preferences")).Preferences as unknown as AppStoragePlugin;
  return {
    get: (o) => prefs.get(o), set: (o) => prefs.set(o), remove: (o) => prefs.remove(o), keys: () => prefs.keys(),
  };
}

/** A throwaway write that checks the page has room for a record; never worth keeping. */
const NOT_KEPT = new Set(["essa_quota_probe"]);
export function isMirroredKey(key: string): boolean { return key.startsWith("essa_") && !NOT_KEPT.has(key); }

// One queue, so the app's storage gets the writes in the order the page made them.
let queue: Promise<void> = Promise.resolve();
let pending = 0;
function enqueue(step: (p: AppStoragePlugin) => Promise<void>): void {
  pending++;
  queue = queue.then(async () => {
    try { await step(await plugin()); } catch { /* the page's copy still holds it */ } finally { pending--; }
  });
}

/** Resolves once every write so far has reached the app's storage (or failed). Delete account waits on it. */
export function appStorageSettled(): Promise<void> { return queue; }

/** The longest Sign out waits on the app's storage, so a storage that never answers can't keep anyone signed in. */
export const APP_STORAGE_WAIT_MS = 3000;

/**
 * Review of 12 Dec: runs `then` once every write so far has reached the app's storage, so that closing the app straight
 * after can't leave the old value there for the next start to put back (Sign out waits on this). With nothing queued,
 * which is always so on the website, it runs at once. Never waits more than APP_STORAGE_WAIT_MS; runs exactly once.
 */
export function afterAppStorage(then: () => void): void {
  if (pending === 0) { then(); return; }
  let done = false;
  const once = () => { if (done) return; done = true; clearTimeout(timer); then(); };
  const timer = setTimeout(once, APP_STORAGE_WAIT_MS);
  void queue.then(once);
}

let restoring = false;

/**
 * App build only: copies every later write of an ESSA key to localStorage into the app's storage. Returns the undo
 * (tests; the app keeps it on). Storage.prototype is patched, not localStorage itself, because assigning a property
 * on a Storage object stores an item of that name.
 */
export function installAppStorageMirror(): () => void {
  if (!isAppBuild() || typeof Storage === "undefined") return () => {};
  const proto = Storage.prototype;
  const { setItem, removeItem, clear } = proto;
  const isPage = (s: Storage) => typeof localStorage !== "undefined" && s === localStorage;
  proto.setItem = function (this: Storage, key: string, value: string) {
    setItem.call(this, key, value); // throws when the page is full; then nothing is copied either
    if (!restoring && isPage(this) && isMirroredKey(key)) { const v = String(value); enqueue((p) => p.set({ key, value: v })); }
  };
  proto.removeItem = function (this: Storage, key: string) {
    removeItem.call(this, key);
    if (!restoring && isPage(this) && isMirroredKey(key)) enqueue((p) => p.remove({ key }));
  };
  proto.clear = function (this: Storage) {
    const gone = isPage(this) ? Object.keys(this).filter(isMirroredKey) : [];
    clear.call(this);
    for (const key of gone) enqueue((p) => p.remove({ key }));
  };
  return () => { proto.setItem = setItem; proto.removeItem = removeItem; proto.clear = clear; };
}

/**
 * App build only, on every start before any screen reads localStorage: puts back each ESSA key the web view lost,
 * and copies into the app's storage any the page holds that it hasn't (the first start after this update). The
 * page's own value wins wherever both have one. Never throws: if the app's storage fails, the app opens as before.
 */
export async function restoreAppStorage(): Promise<void> {
  if (!isAppBuild()) return;
  let p: AppStoragePlugin;
  let kept: string[];
  try { p = await plugin(); kept = (await p.keys()).keys.filter(isMirroredKey); } catch { return; }
  restoring = true;
  try {
    for (const key of kept) {
      if (localStorage.getItem(key) !== null) continue;
      try {
        const { value } = await p.get({ key });
        if (value !== null) localStorage.setItem(key, value);
      } catch { /* this one stays lost; the rest still come back */ }
    }
  } finally { restoring = false; }
  const keptSet = new Set(kept);
  for (const key of Object.keys(localStorage).filter(isMirroredKey)) {
    const value = localStorage.getItem(key);
    if (value === null) continue;
    if (!keptSet.has(key)) { enqueue((q) => q.set({ key, value })); continue; }
    enqueue(async (q) => { if ((await q.get({ key })).value !== value) await q.set({ key, value }); });
  }
}
