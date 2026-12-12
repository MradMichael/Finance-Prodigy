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
vi.mock("@capgo/capacitor-native-biometric", () => ({ NativeBiometric: hostile({ isAvailable: { isAvailable: true } }) }));

import { setPhoneRemindersOn, clearPhoneReminders } from "./phoneReminders";
import { canOfferDeviceUnlock } from "./deviceUnlock";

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
