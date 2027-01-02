// Audit 2.4.165: every log line the sync routes write names the account by
// its keyed reference -- driven through the real routes, one case per event,
// so the check is on what actually reaches the host's logs.
//
// Each case asserts its event was written (the premise) before asserting
// what is absent from it: an absence check over zero lines passes vacuously
// (2.4.163's lesson). The last test reads the log events out of sync.ts and accountGate.ts
// itself, so a new event there fails this file until it has a case.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { store, type UserSyncRow } from "./support/fakePrisma";
import { api, hash } from "./support/http";
import request from "supertest";
import { createApp } from "../src/app";

const KEY = "0123456789abcdef".repeat(4); // a test key, not a secret
const A = "logged-account@example.com";
const UA = "LogLineTest/1.0";
const expectedRef = createHmac("sha256", KEY).update(A).digest("hex").slice(0, 16);

const pull = (token: string) =>
  api().post("/api/sync/pull").set("User-Agent", UA).set("Authorization", `Bearer ${token}`).send({ email: A });
const push = (body: Record<string, unknown>) => api().post("/api/sync/push").set("User-Agent", UA).send({ email: A, ...body });
const relink = (body: Record<string, unknown>) => api().post("/api/sync/relink").set("User-Agent", UA).send({ email: A, ...body });
const del = (token: string) => api().delete("/api/sync").set("User-Agent", UA).send({ email: A, token });

const seed = (row: Partial<UserSyncRow>) => () => { store.seedUserSync({ ...row, email: A }); };

const CASES: { event: string; seed?: () => void; send: () => PromiseLike<unknown> }[] = [
  { event: "push_denied_token_mismatch", seed: seed({ authTokenHash: hash("right") }), send: () => push({ token: "wrong", data: {} }) },
  { event: "push_denied_stale", seed: seed({ authTokenHash: hash("right"), syncedAt: new Date("2026-09-25T10:00:00.000Z") }),
    send: () => push({ token: "right", baseSyncedAt: "2026-09-01T00:00:00.000Z", data: {} }) },
  // Encrypted server backup (owner, 23 Dec 2026): a plain copy sent over a sealed one.
  { event: "push_denied_plain_over_sealed", seed: seed({ authTokenHash: hash("right"), dataJson: JSON.stringify({ format: "essa-sealed-v2", schemaVersion: 1012, iv: "x", ct: "y", wraps: {} }) }),
    send: () => push({ token: "right", data: { schemaVersion: 12 } }) },
  // Sealed backup keys (owner, 25 Dec 2026): older wraps over newer ones, and a first sealed copy under an old code.
  { event: "push_denied_old_wraps", seed: seed({ authTokenHash: hash("right"), dataJson: JSON.stringify({ format: "essa-sealed-v2", schemaVersion: 1012, iv: "x", ct: "y", wraps: {} }) }),
    send: () => push({ token: "right", knowsWraps: true, data: { format: "essa-sealed-v2", schemaVersion: 1012, iv: "x", ct: "y", wraps: { password: { v: 1, iv: "a", ct: "b" } } } }) },
  { event: "push_denied_recovery_code_changed", seed: seed({ authTokenHash: hash("right"), recoveryTokenHash: hash("new") }),
    send: () => push({ token: "right", knowsWraps: true, recoveryToken: "old", data: { format: "essa-sealed-v2", schemaVersion: 1012, iv: "x", ct: "y", wraps: {} } }) },
  { event: "recovery_saved_denied_token_mismatch", seed: seed({ authTokenHash: hash("s"), recoveryTokenHash: hash("new"), dataJson: JSON.stringify({ format: "essa-sealed-v2", wraps: {} }) }),
    send: () => api().post("/api/sync/recovery-saved").set("User-Agent", UA).send({ email: A, recoveryToken: "guess" }) },
  { event: "pull_denied_no_record", send: () => pull("any") },
  { event: "pull_denied_no_token_registered", seed: seed({ authTokenHash: null }), send: () => pull("any") },
  { event: "pull_denied_token_mismatch", seed: seed({ authTokenHash: hash("right") }), send: () => pull("wrong") },
  { event: "relink_denied_no_copy", send: () => relink({ token: "t", recoveryToken: "r", oldRecoveryToken: "any" }) },
  { event: "relink_denied_no_recovery_token_registered", seed: seed({ authTokenHash: hash("s"), recoveryTokenHash: null }),
    send: () => relink({ token: "t", recoveryToken: "r", oldRecoveryToken: "any" }) },
  { event: "relink_denied_old_recovery_token_mismatch", seed: seed({ authTokenHash: hash("s"), recoveryTokenHash: hash("old") }),
    send: () => relink({ token: "t", recoveryToken: "r", oldRecoveryToken: "guess" }) },
  { event: "relink_succeeded", seed: seed({ authTokenHash: hash("s"), recoveryTokenHash: hash("old") }),
    send: () => relink({ token: "t", recoveryToken: "r", oldRecoveryToken: "old" }) },
  { event: "delete_denied_no_token_registered", seed: seed({ authTokenHash: null }), send: () => del("any") },
  { event: "delete_denied_token_mismatch", seed: seed({ authTokenHash: hash("right") }), send: () => del("wrong") },
  // docs/plans/change-password.md
  { event: "change_password_denied_token_mismatch", seed: seed({ authTokenHash: hash("right") }),
    send: () => api().post("/api/sync/change-password").set("User-Agent", UA).send({ email: A, token: "guess", newToken: "n", newStrongToken: "ns" }) },
  { event: "change_password_succeeded", seed: seed({ authTokenHash: hash("right") }),
    send: () => api().post("/api/sync/change-password").set("User-Agent", UA).send({ email: A, token: "right", newToken: "n", newStrongToken: "ns" }) },
  // An app from before the strong token, on an account that keeps it (docs/plans/stronger-passwords.md).
  { event: "sync_denied_outdated_token", seed: seed({ authTokenHash: "v2:" + hash("strong") }), send: () => pull("right") },
  // SEC-07 (session 25, item 4b; merged in session 28): one app, since the per-account count lives on it; six wrong pulls, then the refused one.
  { event: "sync_denied_account_locked", seed: seed({ authTokenHash: hash("right") }), send: async () => {
    const app = createApp();
    const one = (token: string) => request(app).post("/api/sync/pull").set("User-Agent", UA).set("Authorization", `Bearer ${token}`).send({ email: A });
    for (let i = 0; i < 6; i++) await one("wrong");
    return one("right");
  } },
  // SEC-05 (session 30): one app, since the creation count lives on it; two new copies from one address, then a third refused.
  { event: "push_denied_copy_limit", send: async () => {
    const app = createApp();
    const one = (email: string) => request(app).post("/api/sync/push").set("User-Agent", UA).set("X-Forwarded-For", "203.0.113.9").send({ email, token: "t", data: {} });
    await one("first-new@example.com");
    await one("second-new@example.com");
    return one(A);
  } },
  // docs/plans/email-code.md: a new copy for an address nobody confirmed, on a server that emails codes.
  { event: "push_denied_email_not_confirmed", send: () => {
    const app = createApp();
    app.locals.emailCheck = { on: async () => true };
    return request(app).post("/api/sync/push").set("User-Agent", UA).send({ email: A, token: "t", knowsEmailCode: true, data: {} });
  } },
];

/** Everything the process writes to stdout/stderr while `send` runs. */
async function capture(send: () => PromiseLike<unknown>): Promise<{ raw: string; lines: Record<string, unknown>[] }> {
  const chunks: string[] = [];
  const sink = ((c: unknown) => { chunks.push(String(c)); return true; }) as never;
  vi.spyOn(process.stdout, "write").mockImplementation(sink);
  vi.spyOn(process.stderr, "write").mockImplementation(sink);
  try { await send(); } finally { vi.restoreAllMocks(); }
  const raw = chunks.join("");
  const lines = raw.split("\n").filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
  return { raw, lines };
}

let saved: string | undefined;
beforeEach(() => { saved = process.env.LOG_EMAIL_KEY; process.env.LOG_EMAIL_KEY = KEY; });
afterEach(() => { if (saved === undefined) delete process.env.LOG_EMAIL_KEY; else process.env.LOG_EMAIL_KEY = saved; });

describe("with the key set: each event names the account by its keyed reference", () => {
  it.each(CASES.map((c) => [c.event, c] as const))("%s", async (event, c) => {
    c.seed?.();
    const { raw, lines } = await capture(c.send);
    const mine = lines.filter((l) => l.event === event);
    expect(mine).toHaveLength(1); // premise: the event was written
    expect(mine[0].emailRef).toBe(expectedRef);
    expect(mine[0]).not.toHaveProperty("email");
    expect(raw.toLowerCase()).not.toContain("logged-account"); // not the address, nor its local part
    expect(raw).not.toContain(KEY);
    expect(mine[0].userAgent).toBe(UA); // kept, and disclosed
  });
});

describe("with no key: nothing identifying, and no hash of any kind", () => {
  it.each(CASES.map((c) => [c.event, c] as const))("%s", async (event, c) => {
    delete process.env.LOG_EMAIL_KEY;
    c.seed?.();
    const { raw, lines } = await capture(c.send);
    const mine = lines.filter((l) => l.event === event);
    expect(mine).toHaveLength(1); // premise
    expect(mine[0].emailRef).toBe("unkeyed");
    expect(raw.toLowerCase()).not.toContain("logged-account");
    expect(raw).not.toContain(expectedRef);
  });
});

// TODO 154 (owner, 2026-12-07): the refusals of an outdated app hold the two versions, the build and the time, and
// nothing that names the account: no reference, no address, no user agent, none of the pushed data.
const OUTDATED_KEYS = ["build", "event", "level", "pushedVersion", "storedVersion", "ts"];
const NO_ACCOUNT: { event: string; keys: string[]; send: () => PromiseLike<unknown> }[] = [
  { event: "push_denied_outdated_schema", keys: OUTDATED_KEYS, send: async () => {
    store.seedUserSync({ email: A, authTokenHash: hash("t"), dataJson: JSON.stringify({ schemaVersion: 12 }) });
    await push({ token: "t", data: { schemaVersion: 11 } });
  } },
  { event: "push_denied_outdated_build", keys: OUTDATED_KEYS, send: async () => {
    const saved = process.env.MIN_CLIENT_BUILT_AT;
    process.env.MIN_CLIENT_BUILT_AT = "2026-12-07T12:00:00.000Z";
    try { await push({ token: "t", data: { schemaVersion: 12 } }); } finally { if (saved === undefined) delete process.env.MIN_CLIENT_BUILT_AT; else process.env.MIN_CLIENT_BUILT_AT = saved; }
  } },
  // The owner (2026-12-07, after #52): a stored copy that can't be read sets no floor, and says so with the event and the time.
  { event: "push_floor_unreadable_copy", keys: ["event", "level", "ts"], send: async () => {
    store.seedUserSync({ email: A, authTokenHash: hash("t"), dataJson: "{not json" });
    await push({ token: "t", data: { schemaVersion: 12 } });
  } },
];
describe("an outdated app's refusal, and an unreadable copy, name no account", () => {
  it.each(NO_ACCOUNT.map((c) => [c.event, c] as const))("%s", async (event, c) => {
    const { raw, lines } = await capture(c.send);
    const mine = lines.filter((l) => l.event === event);
    expect(mine).toHaveLength(1); // premise
    expect(Object.keys(mine[0]).sort()).toEqual(c.keys);
    expect(raw.toLowerCase()).not.toContain("logged-account");
    expect(raw).not.toContain(expectedRef);
    expect(raw).not.toContain(UA);
  });
});

describe("coverage", () => {
  it("every log event in routes/sync.ts, and in the account check it shares, has a case above", () => {
    const source = ["../src/routes/sync.ts", "../src/lib/accountGate.ts"].map((file) => readFileSync(new URL(file, import.meta.url), "utf8")).join("\n");
    const events = [...source.matchAll(/logger\.(?:info|warn|error)\("([a-z_]+)"/g)].map((m) => m[1]);
    expect(events.length).toBeGreaterThan(0); // premise: the pattern still finds them
    expect([...new Set(events)].sort()).toEqual([...CASES, ...NO_ACCOUNT].map((c) => c.event).sort());
  });
});
