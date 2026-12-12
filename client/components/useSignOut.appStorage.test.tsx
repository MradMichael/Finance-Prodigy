// Review of 12 Dec (bug 3): in the phone app, Sign out leaves only once the app's own storage has lost the session too.
// Before, it went to the sign-in page at once while that removal was still queued; closing the app then let the next
// start put the session back (lib/appStorage.ts restores what the web view lost).
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";
import type { LocalFinancials } from "../lib/localData";

const ROUTER = { push: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
vi.mock("../lib/auth", () => ({ signOut: () => localStorage.removeItem("essa_session_v1") }));
vi.mock("../lib/deviceUnlock", () => ({ forgetDeviceUnlock: () => localStorage.removeItem("essa_device_unlock_v1") }));
vi.mock("../lib/phoneReminders", () => ({ clearPhoneReminders: async () => {} }));
vi.mock("../lib/syncRefused", () => ({ isSyncRefused: () => false }));
vi.mock("../lib/signOutBackup", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/signOutBackup")>()),
  isBehind: async () => false,
}));

import { useSignOut } from "./useSignOut";
import { ThemeProvider } from "../contexts/ThemeContext";
import { DEFAULT_DATA } from "../lib/localData";
import { installAppStorageMirror, setAppStoragePluginForTests, appStorageSettled, type AppStoragePlugin } from "../lib/appStorage";

const kept = new Map<string, string>();
const slow: AppStoragePlugin = {
  async get({ key }) { return { value: kept.get(key) ?? null }; },
  async set({ key, value }) { kept.set(key, value); },
  async remove({ key }) { await new Promise((r) => setTimeout(r, 40)); kept.delete(key); },
  async keys() { return { keys: [...kept.keys()] }; },
};
const savedTarget = process.env.NEXT_PUBLIC_ESSA_TARGET;
let uninstall = () => {};

function Page() {
  const { signOut, dialog } = useSignOut({ session: { userId: "u1", email: "u1@example.invalid" }, copy: () => ({ ...DEFAULT_DATA } as LocalFinancials) });
  return <ThemeProvider><button onClick={signOut}>Sign out</button>{dialog}</ThemeProvider>;
}

beforeEach(async () => {
  localStorage.clear(); kept.clear(); ROUTER.push.mockReset();
  process.env.NEXT_PUBLIC_ESSA_TARGET = "app";
  setAppStoragePluginForTests(slow); uninstall = installAppStorageMirror();
  localStorage.setItem("essa_session_v1", "{session}");
  localStorage.setItem("essa_device_unlock_v1", "{mark}");
  await appStorageSettled();
});
afterEach(async () => {
  cleanup(); await appStorageSettled(); uninstall(); setAppStoragePluginForTests(null);
  if (savedTarget === undefined) delete process.env.NEXT_PUBLIC_ESSA_TARGET; else process.env.NEXT_PUBLIC_ESSA_TARGET = savedTarget;
});

it("goes to the sign-in page only once the app's storage has lost the session and the fingerprint mark", async () => {
  render(<Page />);
  fireEvent.click(screen.getByText("Sign out"));
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  expect(localStorage.getItem("essa_session_v1")).toBeNull(); // the page's copy goes at once, as before
  expect(ROUTER.push).not.toHaveBeenCalled();                   // but the app's copy is still being removed
  expect(kept.has("essa_session_v1")).toBe(true);
  await act(async () => { await appStorageSettled(); await new Promise((r) => setTimeout(r, 0)); });
  expect(kept.has("essa_session_v1")).toBe(false);
  expect(kept.has("essa_device_unlock_v1")).toBe(false);
  expect(ROUTER.push.mock.calls).toEqual([["/sign-in"]]);
});
