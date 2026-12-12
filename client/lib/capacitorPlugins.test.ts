// Capacitor's plugin objects are proxies that answer every property, `then` included, with a native call; on the
// web (and on a phone, for a method the plugin hasn't got) that call throws. So a plugin must never be the value of
// a promise: `await` would call its `then`. These load each real plugin through a proxy that throws on `then`.
import { it, expect, vi, beforeEach, afterEach } from "vitest";

const hostile = (answers: Record<string, unknown>) => new Proxy({}, {
  get(_t, k) {
    if (k === "then") throw new Error('"then()" is not implemented on web');
    return async () => answers[String(k)] ?? {};
  },
});
vi.mock("@capacitor/local-notifications", () => ({ LocalNotifications: hostile({ requestPermissions: { display: "granted" }, getPending: { notifications: [] } }) }));
const prefCalls = vi.hoisted(() => [] as string[]);
vi.mock("@capacitor/preferences", () => ({
  Preferences: new Proxy({}, {
    get(_t, k) {
      if (k === "then") throw new Error('"then()" is not implemented on web');
      return async () => { prefCalls.push(String(k)); return k === "keys" ? { keys: [] } : {}; };
    },
  }),
}));
vi.mock("@capacitor/filesystem", () => ({ Filesystem: hostile({ writeFile: { uri: "file:///cache/exports/a.json" } }) }));
vi.mock("@capacitor/share", () => ({ Share: hostile({ share: { activityType: "drive" } }) }));
vi.mock("@capgo/capacitor-native-biometric", () => ({ NativeBiometric: hostile({ isAvailable: { isAvailable: true } }) }));

import { setPhoneRemindersOn, clearPhoneReminders } from "./phoneReminders";
import { canOfferDeviceUnlock } from "./deviceUnlock";
import { shareFileFromApp } from "./phoneShare";
import { restoreAppStorage, appStorageSettled, installAppStorageMirror } from "./appStorage";

const saved = process.env.NEXT_PUBLIC_ESSA_TARGET;
beforeEach(() => { localStorage.clear(); process.env.NEXT_PUBLIC_ESSA_TARGET = "app"; });
afterEach(() => { if (saved === undefined) delete process.env.NEXT_PUBLIC_ESSA_TARGET; else process.env.NEXT_PUBLIC_ESSA_TARGET = saved; });

it("local notifications load without awaiting the plugin itself", async () => {
  expect(await setPhoneRemindersOn("u1", true)).toBe(true);
  await expect(clearPhoneReminders()).resolves.toBeUndefined();
});

it("the biometric plugin loads without awaiting the plugin itself", async () => {
  expect(await canOfferDeviceUnlock()).toBe(true);
});

it("the app's own storage loads without awaiting the plugin itself", async () => {
  // A failure there is swallowed (the page's copy still holds everything), so look for the calls reaching it.
  const undo = installAppStorageMirror();
  try {
    localStorage.setItem("essa_data_u1", "ciphertext");
    await appStorageSettled();
    await restoreAppStorage();
    await appStorageSettled();
  } finally { undo(); }
  expect(prefCalls).toContain("set");
  expect(prefCalls).toContain("keys");
});

it("the file and share plugins load without awaiting the plugins themselves", async () => {
  expect(await shareFileFromApp({ name: "a.json", text: "{}", title: "t" })).toBe("shared");
});
