// The strong token (docs/plans/stronger-passwords.md): made from the first one, so a device that's signed in needs no
// password for it, and sent with every request that proves the password.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
vi.mock("./auth", () => ({ getRecoveryTokenForSync: vi.fn(async () => undefined), getSession: () => ({ userId: "u1", email: EMAIL, name: "U One" }) }));
import { strongTokenFor, strongTokenNow, initSyncToken, restoreSyncToken, clearSyncToken, getSyncToken, setStrongTokenRoundsForTests, STRONG_TOKEN_ROUNDS, toB64 } from "./crypto";
import { pushToServer, pullFromServer, probeServerCopy, relinkSync, deleteFromServer } from "./syncService";
import { DEFAULT_DATA } from "./localData";

const EMAIL = "u1@example.com";
const T1 = "2026-12-29T08:00:00.000Z";
let sent: { path: string; body: Record<string, unknown> }[];
beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); sent = [];
  vi.stubGlobal("fetch", vi.fn(async (path: string, init: RequestInit) => {
    sent.push({ path, body: JSON.parse(String(init.body)) });
    return new Response(JSON.stringify({ ok: true, syncedAt: T1, data: { ...DEFAULT_DATA } }), { status: 200 });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); });

/** The definition, written out: 480,000 rounds over the first token. */
async function byHand(token: string, email: string, rounds: number): Promise<string> {
  const e = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", e.encode(token), "PBKDF2", false, ["deriveBits"]);
  return toB64(new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", salt: e.encode(`essa-sync-v2-${email}`), iterations: rounds, hash: "SHA-256" }, key, 256)));
}

describe("how it's made", () => {
  it("from the first token with 480,000 more rounds, so 600,000 from the password", async () => {
    expect(STRONG_TOKEN_ROUNDS).toBe(480_000);
    setStrongTokenRoundsForTests(null);
    try { expect(await strongTokenFor(EMAIL, "first")).toBe(await byHand("first", EMAIL, 480_000)); }
    finally { setStrongTokenRoundsForTests(1); }
  });

  it("the same for the same account however the address is typed, and another for another account or token", async () => {
    const one = await strongTokenFor(EMAIL, "first");
    expect(await strongTokenFor(" U1@Example.com ", "first")).toBe(one);
    expect(await strongTokenFor("u2@example.com", "first")).not.toBe(one);
    expect(await strongTokenFor(EMAIL, "second")).not.toBe(one);
  });
});

describe("when it's ready", () => {
  it("at once after a sign-in, and gone at sign-out", async () => {
    const token = await initSyncToken("a long password", EMAIL);
    expect(strongTokenNow(EMAIL, token)).toBe(await strongTokenFor(EMAIL, token));
    clearSyncToken();
    expect(strongTokenNow(EMAIL, token)).toBeNull();
    expect(sessionStorage.length).toBe(0);
  });

  it("only for the session's own token and account", async () => {
    const token = await initSyncToken("a long password", EMAIL);
    expect(strongTokenNow("u2@example.com", token)).toBeNull();
    restoreSyncToken("another token");
    expect(strongTokenNow(EMAIL, "another token")).toBeNull();
    await strongTokenFor(EMAIL, "not the session's");
    expect(strongTokenNow(EMAIL, "not the session's")).toBeNull();
  });
});

describe("where it goes", () => {
  it("with every request that proves the password, and never in the address", async () => {
    restoreSyncToken("first");
    const strong = await strongTokenFor(EMAIL, "first");
    await pushToServer(EMAIL, { ...DEFAULT_DATA, income: 10 });
    await pullFromServer(EMAIL);
    await probeServerCopy(EMAIL);
    await deleteFromServer(EMAIL, getSyncToken()!);
    await relinkSync(EMAIL, "next", "code", "old code");
    expect(sent.map((s) => s.path.split("/").pop())).toEqual(["push", "pull", "pull", "sync", "relink"]);
    expect(sent.slice(0, 4).map((s) => s.body.strongToken)).toEqual([strong, strong, strong, strong]);
    expect(sent[4].body).toMatchObject({ token: "next", strongToken: await strongTokenFor(EMAIL, "next") });
    expect(sent.some((s) => s.path.includes(encodeURIComponent(strong)))).toBe(false);
  });

  it("the upload sent as the page goes away waits for nothing: with no strong token ready, it isn't sent", async () => {
    restoreSyncToken("first");
    const data = { ...DEFAULT_DATA, income: 10 };
    expect(await pushToServer(EMAIL, data, { leaving: true })).toEqual({ ok: false, notSent: true });
    expect(sent).toEqual([]);
    await strongTokenFor(EMAIL, "first");
    void pushToServer(EMAIL, data, { leaving: true });
    expect(sent).toHaveLength(1);
  });
});
