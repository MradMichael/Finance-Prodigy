// App plan item 5: the encrypted data kept in the app's own storage too, so it survives the web view being cleared.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  installAppStorageMirror, restoreAppStorage, appStorageSettled, setAppStoragePluginForTests, isMirroredKey,
  afterAppStorage, APP_STORAGE_WAIT_MS, type AppStoragePlugin,
} from "./appStorage";

/** The app's own storage, in memory; `delayFor` makes chosen writes slow, to catch writes landing out of order. */
function fakeStore(opts: { delayFor?: (key: string, value: string | null) => number; fail?: boolean } = {}) {
  const map = new Map<string, string>();
  const calls: string[] = [];
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const plugin: AppStoragePlugin = {
    async get({ key }) { calls.push(`get ${key}`); if (opts.fail) throw new Error("no"); return { value: map.get(key) ?? null }; },
    async set({ key, value }) {
      calls.push(`set ${key}`); if (opts.fail) throw new Error("no");
      await wait(opts.delayFor?.(key, value) ?? 0); map.set(key, value);
    },
    async remove({ key }) {
      calls.push(`remove ${key}`); if (opts.fail) throw new Error("no");
      await wait(opts.delayFor?.(key, null) ?? 0); map.delete(key);
    },
    async keys() { calls.push("keys"); if (opts.fail) throw new Error("no"); return { keys: [...map.keys()] }; },
  };
  return { map, calls, plugin };
}

/** What Android or iOS does when it clears the web view: the page's storage goes, with no call the page sees. */
function webViewCleared() { const saved = Storage.prototype.removeItem; Object.keys(localStorage).forEach((k) => saved.call(localStorage, k)); }

const savedTarget = process.env.NEXT_PUBLIC_ESSA_TARGET;
let uninstall: () => void = () => {};
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); process.env.NEXT_PUBLIC_ESSA_TARGET = "app"; });
afterEach(async () => {
  await appStorageSettled(); uninstall(); uninstall = () => {}; setAppStoragePluginForTests(null);
  if (savedTarget === undefined) delete process.env.NEXT_PUBLIC_ESSA_TARGET; else process.env.NEXT_PUBLIC_ESSA_TARGET = savedTarget;
});

describe("which keys are kept", () => {
  it("keeps ESSA's own keys and nothing else", () => {
    expect(isMirroredKey("essa_data_u1")).toBe(true);
    expect(isMirroredKey("essa_users_v1")).toBe(true);
    expect(isMirroredKey("essa_session_v1")).toBe(true);
    expect(isMirroredKey("essa_quota_probe")).toBe(false); // a throwaway write that checks the page has room
    expect(isMirroredKey("theme")).toBe(false);
    expect(isMirroredKey("ESSA_data")).toBe(false);
  });
});

describe("in the app", () => {
  it("brings the data back after the web view is cleared and the app restarts", async () => {
    const s = fakeStore(); setAppStoragePluginForTests(s.plugin);
    uninstall = installAppStorageMirror();
    localStorage.setItem("essa_users_v1", "[users]");
    localStorage.setItem("essa_data_u1", "ciphertext");
    localStorage.setItem("essa_session_v1", "{session}");
    await appStorageSettled();
    uninstall(); uninstall = () => {};           // the app closes
    webViewCleared();
    expect(localStorage.getItem("essa_data_u1")).toBeNull();
    await restoreAppStorage();                    // the next start, before any screen reads the page's storage
    expect(localStorage.getItem("essa_users_v1")).toBe("[users]");
    expect(localStorage.getItem("essa_data_u1")).toBe("ciphertext");
    expect(localStorage.getItem("essa_session_v1")).toBe("{session}");
  });

  it("never keeps what the session holds (the unlocked key and sync token), or other sites' keys", async () => {
    const s = fakeStore(); setAppStoragePluginForTests(s.plugin);
    uninstall = installAppStorageMirror();
    sessionStorage.setItem("essa_ek_v1", "the unlocked key");
    sessionStorage.setItem("essa_st_v1", "the sync token");
    localStorage.setItem("something_else", "x");
    localStorage.setItem("essa_quota_probe", "x");
    await appStorageSettled();
    expect([...s.map.keys()]).toEqual([]);
  });

  it("a key removed in the app stays removed after a cleared web view", async () => {
    const s = fakeStore(); setAppStoragePluginForTests(s.plugin);
    uninstall = installAppStorageMirror();
    localStorage.setItem("essa_data_u1", "ciphertext");
    localStorage.setItem("essa_session_v1", "{session}");
    localStorage.removeItem("essa_session_v1");  // signed out
    await appStorageSettled();
    uninstall(); uninstall = () => {}; webViewCleared();
    await restoreAppStorage();
    expect(localStorage.getItem("essa_session_v1")).toBeNull();
    expect(localStorage.getItem("essa_data_u1")).toBe("ciphertext");
  });

  it("clearing the page's storage clears ESSA's keys from the app's storage too", async () => {
    const s = fakeStore(); setAppStoragePluginForTests(s.plugin);
    uninstall = installAppStorageMirror();
    localStorage.setItem("essa_data_u1", "ciphertext");
    localStorage.clear();
    await appStorageSettled();
    expect(s.map.has("essa_data_u1")).toBe(false);
  });

  it("writes reach the app's storage in the order they were made, even when one is slow", async () => {
    const s = fakeStore({ delayFor: (_k, v) => (v === "old" ? 30 : 0) }); setAppStoragePluginForTests(s.plugin);
    uninstall = installAppStorageMirror();
    localStorage.setItem("essa_data_u1", "old");
    localStorage.setItem("essa_data_u1", "new");
    localStorage.setItem("essa_seen_u1", "a");
    localStorage.removeItem("essa_seen_u1");
    await appStorageSettled();
    expect(s.map.get("essa_data_u1")).toBe("new");
    expect(s.map.has("essa_seen_u1")).toBe(false);
  });

  it("on the first start after an update, copies what the page already holds; the page's own copy wins", async () => {
    const s = fakeStore(); setAppStoragePluginForTests(s.plugin);
    s.map.set("essa_data_u1", "stale");
    s.map.set("essa_theme", "forest");
    localStorage.setItem("essa_data_u1", "current");
    localStorage.setItem("essa_users_v1", "[users]");
    await restoreAppStorage();
    expect(localStorage.getItem("essa_data_u1")).toBe("current");
    expect(localStorage.getItem("essa_theme")).toBe("forest");
    await appStorageSettled();
    expect(s.map.get("essa_data_u1")).toBe("current");
    expect(s.map.get("essa_users_v1")).toBe("[users]");
  });

  it("restoring writes nothing back through the mirror (no copying in circles)", async () => {
    const s = fakeStore(); setAppStoragePluginForTests(s.plugin);
    s.map.set("essa_data_u1", "ciphertext");
    uninstall = installAppStorageMirror();
    await restoreAppStorage();
    await appStorageSettled();
    expect(s.calls.filter((c) => c.startsWith("set "))).toEqual([]);
  });

  it("if the app's storage fails, the page's storage still works and the app still opens", async () => {
    const s = fakeStore({ fail: true }); setAppStoragePluginForTests(s.plugin);
    uninstall = installAppStorageMirror();
    localStorage.setItem("essa_data_u1", "ciphertext");
    expect(localStorage.getItem("essa_data_u1")).toBe("ciphertext");
    await expect(appStorageSettled()).resolves.toBeUndefined();
    await expect(restoreAppStorage()).resolves.toBeUndefined();
  });
});

describe("on the website", () => {
  it("changes nothing: no mirror, no restore", async () => {
    delete process.env.NEXT_PUBLIC_ESSA_TARGET;
    const s = fakeStore(); setAppStoragePluginForTests(s.plugin);
    const before = Storage.prototype.setItem;
    uninstall = installAppStorageMirror();
    expect(Storage.prototype.setItem).toBe(before);
    localStorage.setItem("essa_data_u1", "ciphertext");
    await restoreAppStorage();
    await appStorageSettled();
    expect(s.calls).toEqual([]);
  });
});

// Review of 12 Dec (bug 3): Sign out removed the session from the page at once, but its removal from the app's storage
// only queued. Closing the app before the queue drained let the next start put the session back. Sign out now waits
// on this before it leaves; with nothing queued (always, on the website) it doesn't wait at all.
describe("afterAppStorage", () => {
  it("on the website, runs at once", () => {
    delete process.env.NEXT_PUBLIC_ESSA_TARGET;
    let ran = false;
    afterAppStorage(() => { ran = true; });
    expect(ran).toBe(true);
  });

  it("in the app with nothing queued, runs at once", async () => {
    const s = fakeStore(); setAppStoragePluginForTests(s.plugin);
    uninstall = installAppStorageMirror();
    localStorage.setItem("essa_session_v1", "{session}");
    await appStorageSettled();
    let ran = false;
    afterAppStorage(() => { ran = true; });
    expect(ran).toBe(true);
  });

  it("runs only once a removal has reached the app's storage", async () => {
    const s = fakeStore({ delayFor: (_k, v) => (v === null ? 40 : 0) }); setAppStoragePluginForTests(s.plugin);
    uninstall = installAppStorageMirror();
    localStorage.setItem("essa_session_v1", "{session}");
    await appStorageSettled();
    localStorage.removeItem("essa_session_v1");
    const seen: boolean[] = [];
    afterAppStorage(() => { seen.push(s.map.has("essa_session_v1")); });
    expect(seen).toEqual([]);
    await appStorageSettled();
    await new Promise((r) => setTimeout(r, 0));
    expect(seen).toEqual([false]);
  });

  it("runs once, after at most APP_STORAGE_WAIT_MS, if the app's storage never answers", async () => {
    let unstick: () => void = () => {};
    const stuck: AppStoragePlugin = {
      async get() { return { value: null }; },
      async set() {},
      remove: () => new Promise<void>((r) => { unstick = r; }),
      async keys() { return { keys: [] }; },
    };
    setAppStoragePluginForTests(stuck);
    uninstall = installAppStorageMirror();
    vi.useFakeTimers();
    try {
      localStorage.setItem("essa_session_v1", "{session}");
      localStorage.removeItem("essa_session_v1");
      let runs = 0;
      afterAppStorage(() => { runs++; });
      await vi.advanceTimersByTimeAsync(APP_STORAGE_WAIT_MS - 1);
      expect(runs).toBe(0);
      await vi.advanceTimersByTimeAsync(1);
      expect(runs).toBe(1);
      unstick();
      await vi.advanceTimersByTimeAsync(0);
      expect(runs).toBe(1);
    } finally { unstick(); vi.useRealTimers(); }
  });
});
