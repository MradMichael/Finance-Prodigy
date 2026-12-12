// App plan items 5 and 6: Delete account finishes only once the app's own storage has lost the account's data too, so
// closing the app straight after can't leave a copy there for the next start to put back (lib/appStorage.ts).
import { it, expect, beforeEach, afterEach } from "vitest";
import { installAppStorageMirror, setAppStoragePluginForTests, type AppStoragePlugin } from "./appStorage";
import { deleteAccount } from "./auth";
import { setSharePluginsForTests } from "./phoneShare";

const kept = new Map<string, string>();
const slow: AppStoragePlugin = {
  async get({ key }) { return { value: kept.get(key) ?? null }; },
  async set({ key, value }) { kept.set(key, value); },
  async remove({ key }) { await new Promise((r) => setTimeout(r, 40)); kept.delete(key); },
  async keys() { return { keys: [...kept.keys()] }; },
};
const savedTarget = process.env.NEXT_PUBLIC_ESSA_TARGET;
let uninstall = () => {};
beforeEach(() => {
  localStorage.clear(); kept.clear(); process.env.NEXT_PUBLIC_ESSA_TARGET = "app";
  setAppStoragePluginForTests(slow); uninstall = installAppStorageMirror();
  localStorage.setItem("essa_users_v1", JSON.stringify([{ id: "u1", email: "maya@example.test", name: "Maya", pwHash: "x", createdAt: "2026-01-01" }]));
  localStorage.setItem("essa_data_u1", "ciphertext");
});
afterEach(() => {
  uninstall(); setAppStoragePluginForTests(null);
  if (savedTarget === undefined) delete process.env.NEXT_PUBLIC_ESSA_TARGET; else process.env.NEXT_PUBLIC_ESSA_TARGET = savedTarget;
});

it("Delete account waits for the app's storage to drop the account's records", async () => {
  await new Promise((r) => setTimeout(r, 0));
  await deleteAccount("u1");
  expect(kept.has("essa_data_u1")).toBe(false);
  expect(JSON.parse(kept.get("essa_users_v1") ?? "[]")).toEqual([]);
});

it("Delete account removes a file left in the app's cache by the share sheet (item 6)", async () => {
  const removed: string[] = [];
  setSharePluginsForTests({
    writeFile: async () => ({ uri: "" }), share: async () => ({}),
    rmdir: async (o) => { removed.push(o.path); },
  });
  try { await deleteAccount("u1"); } finally { setSharePluginsForTests(null); }
  expect(removed).toEqual(["exports"]);
});
