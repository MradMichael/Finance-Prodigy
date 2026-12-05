// TODO 142 (AUDIT 2.4.190; plan B, owner-approved 2026-11-29/30, built 2026-12-01): what a sign-out asks before it goes, and
// the upload it makes. Behind = backup on and something here differs from the last copy recorded as backed up. The upload
// says whether it landed, timed out or failed. A conflict is merged and uploaded, but not stored here: the merge would go
// unsaid, as the page is leaving; the next sign-in's fetch merges it here and says so (as item 8b, session 56).
import { describe, it, expect, vi, beforeEach } from "vitest";
import { DEFAULT_DATA, CURRENT_SCHEMA_VERSION, type LocalFinancials, type StoredTransaction } from "./localData";
import { activateSessionKey } from "./crypto";

const push = vi.fn();
const merge = vi.fn();
vi.mock("./syncService", () => ({
  pushToServer: (...a: unknown[]) => push(...a),
  mergeAndPush: (...a: unknown[]) => merge(...a),
}));
const stored = vi.fn();
vi.mock("./localData", async (importOriginal) => ({ ...(await importOriginal<typeof import("./localData")>()), saveData: (...a: unknown[]) => stored(...a) }));

import { isBehind, backUpForSignOut, SIGN_OUT } from "./signOutBackup";
import { saveSeen, seenOf, sameSeen } from "./syncSeen";
import { isSyncRefused, markSyncRefused } from "./syncRefused";

const ON = { enabled: true, decidedAt: "2026-09-28T12:00:00.000Z" };
const TX = { id: "t1", amount: 10, currency: "USD", bucket: "NEEDS", description: "Bread", date: "2026-11-20" } as StoredTransaction;
const data = (o: Partial<LocalFinancials> = {}) => ({ ...DEFAULT_DATA, income: 3000, transactions: [TX], syncChoice: ON, ...o }) as LocalFinancials;

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  activateSessionKey(new Uint8Array(32).fill(7));
  push.mockReset(); merge.mockReset(); stored.mockReset();
});

describe("behind its last backup", () => {
  it("not when nothing differs from what was recorded", async () => {
    await saveSeen("u1", data());
    expect(await isBehind("u1", data())).toBe(false);
  });

  const CHANGES: [string, Partial<LocalFinancials>][] = [
    ["an entry added", { transactions: [TX, { ...TX, id: "t2" }] }],
    ["an entry changed", { transactions: [{ ...TX, amount: 11 }] }],
    ["an entry removed", { transactions: [] }],
    ["an entry deleted (kept 30 days)", { transactions: [{ ...TX, deletedAt: "2026-11-21T00:00:00.000Z" }] }],
    ["a setting", { income: 3100 }],
    ["a list item added", { wishlist: [{ id: "w1", name: "Stool", price: 20 }] as unknown as LocalFinancials["wishlist"] }],
    ["a month's snapshot", { netWorthHistory: [{ ym: "2026-11", value: 5 }] as unknown as LocalFinancials["netWorthHistory"] }],
  ];
  it.each(CHANGES)("when there is: %s", async (_, change) => {
    await saveSeen("u1", data());
    expect(await isBehind("u1", data(change))).toBe(true);
  });

  it("when something was removed here that the record holds", async () => {
    await saveSeen("u1", data({ debts: [{ id: "d1", name: "Car" }] as unknown as LocalFinancials["debts"] }));
    expect(await isBehind("u1", data())).toBe(true);
  });

  it("when this device has no record of a backup", async () => {
    expect(await isBehind("u1", data())).toBe(true);
  });

  it("never with backup off, or undecided", async () => {
    expect(await isBehind("u1", data({ syncChoice: { enabled: false, decidedAt: "2026-09-28T12:00:00.000Z" } }))).toBe(false);
    expect(await isBehind("u1", data({ syncChoice: undefined }))).toBe(false);
  });

  it("never with a copy from newer code", async () => {
    expect(await isBehind("u1", data({ schemaVersion: CURRENT_SCHEMA_VERSION + 1 }))).toBe(false);
  });

  // TODO 149 (F2): the comparison is asked first, and the refusal doesn't answer for it; the flow then decides between
  // an upload and B-S8 (components/useSignOut.tsx).
  it("a refused password doesn't answer for the comparison: behind when something differs, not when nothing does", async () => {
    await saveSeen("u1", data());
    markSyncRefused("u1");
    expect(await isBehind("u1", data({ income: 3100 }))).toBe(true);
    expect(await isBehind("u1", data())).toBe(false);
    expect(await isBehind("u1", data({ income: 3100, syncChoice: { enabled: false, decidedAt: "2026-09-28T12:00:00.000Z" } }))).toBe(false);
  });

  it("the record is the account's own", async () => {
    await saveSeen("u2", data());
    expect(await isBehind("u1", data())).toBe(true);
  });

  it("the same record whatever the order its keys are in; not with a kind or a key more or less", () => {
    const a = seenOf(data({ transactions: [TX, { ...TX, id: "t2" }] }));
    const b = seenOf(data({ transactions: [{ ...TX, id: "t2" }, TX] }));
    expect(sameSeen(a, b)).toBe(true);
    expect(sameSeen(a, { v: 1, kinds: { ...a.kinds, goals: undefined } })).toBe(false);
    expect(sameSeen({ v: 1, kinds: { ...a.kinds, goals: undefined } }, a)).toBe(false);
    expect(sameSeen(a, { v: 1, kinds: { ...a.kinds, transactions: { ...a.kinds.transactions, t3: "x" } } })).toBe(false);
    expect(sameSeen({ v: 1, kinds: { ...a.kinds, transactions: { ...a.kinds.transactions, t3: "x" } } }, a)).toBe(false);
  });
});

describe("the upload", () => {
  const run = () => backUpForSignOut("u1", "u1@example.invalid", data());
  it("lands", async () => {
    push.mockResolvedValue({ ok: true, syncedAt: "x" });
    expect(await run()).toBe("done");
    expect(push).toHaveBeenCalledTimes(1);
    expect(push.mock.calls[0]).toEqual(["u1@example.invalid", data()]);
  });
  it("landed, though this device couldn't note when", async () => {
    push.mockResolvedValue({ ok: true, syncedAt: "x", notRecorded: true });
    expect(await run()).toBe("done");
  });
  it("times out", async () => {
    push.mockResolvedValue({ ok: false, unreachable: true, timedOut: true, error: "x" });
    expect(await run()).toBe("timeout");
  });
  it("fails outright: refused, unreachable, too large, from newer code, or throwing", async () => {
    for (const r of [{ ok: false, error: "x" }, { ok: false, unreachable: true, error: "x" }, { ok: false, tooLarge: true, error: "x" }, { ok: false, newerVersion: true }]) {
      push.mockResolvedValueOnce(r);
      expect(await run()).toBe("failed");
    }
    push.mockRejectedValueOnce(new Error("x"));
    expect(await run()).toBe("failed");
    expect(isSyncRefused("u1")).toBe(false);
  });
  // TODO 149 (C): kept, it's nothing left to wait for, but not an upload: its own answer, so it's never "backed up".
  it("the person kept their backup when asked (COPY-11): declined, its own answer", async () => {
    push.mockResolvedValue({ ok: false, declined: true, error: "x" });
    expect(await run()).toBe("declined");
  });
  it("refused credentials: refused, its own answer, and this device asks no more (each ask counts toward the account's lock)", async () => {
    push.mockResolvedValue({ ok: false, credentialsRefused: true, error: "x" });
    expect(await run()).toBe("refused");
    expect(isSyncRefused("u1")).toBe(true);
    expect(await run()).toBe("refused");
    expect(push).toHaveBeenCalledTimes(1);
  });
  it("refused before: refused, with no request", async () => {
    markSyncRefused("u1");
    expect(await run()).toBe("refused");
    expect(push).not.toHaveBeenCalled();
  });
  it("a conflict is merged and uploaded, and nothing is stored or recorded here", async () => {
    push.mockResolvedValue({ ok: false, conflict: true, error: "x" });
    merge.mockResolvedValue({ ok: true, syncedAt: "x", mergedData: data({ income: 1 }) });
    const keys = JSON.stringify(Object.entries(localStorage));
    expect(await run()).toBe("done");
    expect(merge.mock.calls).toEqual([["u1@example.invalid", data()]]);
    expect(stored).not.toHaveBeenCalled();
    expect(JSON.stringify(Object.entries(localStorage))).toBe(keys);
  });
  it("a conflict whose merge fails: it failed; refused there, this device asks no more", async () => {
    push.mockResolvedValue({ ok: false, conflict: true, error: "x" });
    merge.mockResolvedValueOnce({ ok: false, error: "x" });
    expect(await run()).toBe("failed");
    expect(isSyncRefused("u1")).toBe(false);
    merge.mockResolvedValueOnce({ ok: false, newerVersion: true });
    expect(await run()).toBe("failed");
    merge.mockResolvedValueOnce({ ok: false, credentialsRefused: true, error: "x" });
    expect(await run()).toBe("refused");
    expect(isSyncRefused("u1")).toBe(true);
  });
});

it("the sentences, as approved (B-S1 to B-S6; TODO 149: B-S7 with its button, B-S8)", () => {
  expect(SIGN_OUT).toEqual({
    backingUp: "Backing up your last changes before you sign out.",
    signOutNow: "Sign out now",
    failed: "Your last changes couldn't be backed up. They stay only on this device until you sign in here again.",
    tryAgain: "Try again",
    stay: "Stay signed in",
    ifNow: "If you sign out now, your last changes stay only on this device until you sign in here again.",
    backedUp: "Your last changes are backed up.",
    signOut: "Sign out",
    refused: "Your last changes couldn't be backed up: the server didn't accept this device's password, which may have been changed on another device. They stay only on this device until you sign in here with the new password.",
  });
});
