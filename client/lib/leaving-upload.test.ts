// TODO 137 (owner, 2026-12-09), the sync service's half.
// A: an upload owed when the page goes away is sent at once, from inside the event. Nothing is awaited before the
//    request starts (a closing page never runs what comes after a wait), and it goes as `keepalive`, which outlives the
//    page, when its body is 60,000 bytes or less, counted in bytes.
// D2: that upload carries no recovery token, and it only ever updates a backup that exists ("existingOnly"). With no
//    copy on the server, the server creates nothing and says so; the ordinary upload creates it, with the recovery code.
// D3: every upload goes as `keepalive` when it fits, counting this app's own others still in flight. One the browser
//    refuses at once is sent again, once, as an ordinary request.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { recovery } = vi.hoisted(() => ({ recovery: vi.fn(async (): Promise<string | undefined> => "r".repeat(64)) }));
vi.mock("./auth", () => ({
  getRecoveryTokenForSync: () => recovery(),
  getSession: () => ({ userId: "u1", email: "u1@example.com", name: "U One" }),
}));

import * as sync from "./syncService";
import { saveSeen } from "./syncSeen";
import { activateSessionKey, strongTokenFor } from "./crypto";
import { DEFAULT_DATA, type LocalFinancials, type StoredTransaction } from "./localData";

const A = "u1@example.com";
const LAST_SYNC = "essa_last_sync_u1";
const T0 = "2026-12-09T18:00:00.000Z";
const T1 = "2026-12-09T20:00:00.000Z";
const on = { syncChoice: { enabled: true, decidedAt: "2026-12-01T09:00:00.000Z" } };
const entry = (i: number, description: string): StoredTransaction => ({
  id: `e${i}`, amount: 12.5, currency: "USD", bucket: "WANTS", paymentMethod: "card", description, date: "2026-12-01",
  createdAt: "2026-12-01T09:00:00.000Z", updatedAt: "2026-12-01T09:00:00.000Z",
} as StoredTransaction);
const withEntries = (n: number, description = "Groceries at the corner shop") =>
  ({ ...DEFAULT_DATA, ...on, income: 3150.75, transactions: Array.from({ length: n }, (_, i) => entry(i, description)) }) as LocalFinancials;
const SMALL = withEntries(3);
const LARGE = withEntries(400);

type Init = RequestInit & { keepalive?: boolean };
const OK = () => new Response(JSON.stringify({ ok: true, syncedAt: T1 }), { status: 200 });
function answer(make: () => Response = OK) {
  const f = vi.fn(async (_url: string, _init: Init) => make());
  vi.stubGlobal("fetch", f);
  return f;
}
const initOf = (f: ReturnType<typeof answer>, n = 0) => f.mock.calls[n][1] as Init;
const bodyOf = (f: ReturnType<typeof answer>, n = 0) => JSON.parse(initOf(f, n).body as string) as Record<string, unknown>;
const bytes = (s: string) => new TextEncoder().encode(s).length;

beforeEach(async () => {
  localStorage.clear(); sessionStorage.clear();
  sessionStorage.setItem("essa_st_v1", "tok");
  await strongTokenFor(A, "tok"); // as the sign-in, or this tab's first request, leaves it
  localStorage.setItem(LAST_SYNC, T0);
  activateSessionKey(new Uint8Array(32).fill(7));
  recovery.mockClear();
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("A: the upload sent as the page goes away", () => {
  it("starts its request before the call returns: nothing is awaited first", async () => {
    const f = answer();
    const sent = sync.pushToServer(A, SMALL, { leaving: true });
    expect(f).toHaveBeenCalledTimes(1);
    expect(await sent).toMatchObject({ ok: true, syncedAt: T1 });
  });

  it("goes as keepalive when its body is 60,000 bytes or less", async () => {
    const f = answer();
    await sync.pushToServer(A, SMALL, { leaving: true });
    expect(bytes(initOf(f).body as string)).toBeLessThanOrEqual(60_000);
    expect(initOf(f).keepalive).toBe(true);
  });

  it("goes as an ordinary request when its body is larger", async () => {
    const f = answer();
    await sync.pushToServer(A, LARGE, { leaving: true });
    expect(bytes(initOf(f).body as string)).toBeGreaterThan(60_000);
    expect(initOf(f).keepalive).not.toBe(true);
  });

  it("counts bytes, not characters: Arabic text under 60,000 characters but over 60,000 bytes isn't keepalive", async () => {
    const f = answer();
    await sync.pushToServer(A, withEntries(180, "دكان ".repeat(20)), { leaving: true });
    const body = initOf(f).body as string;
    expect(body.length).toBeLessThan(60_000);
    expect(bytes(body)).toBeGreaterThan(60_000);
    expect(initOf(f).keepalive).not.toBe(true);
  });

  it("an empty copy holding no deletions isn't sent: its check asks the server, so it waits for the next open", async () => {
    const f = answer();
    const empty = { ...DEFAULT_DATA, ...on } as LocalFinancials;
    expect(await sync.pushToServer(A, empty, { leaving: true })).toMatchObject({ ok: false, notSent: true });
    expect(f).not.toHaveBeenCalled();
  });
});

describe("D2: no recovery token, and it never creates the backup", () => {
  it("carries no recovery token, and none is decrypted", async () => {
    const f = answer();
    await sync.pushToServer(A, SMALL, { leaving: true });
    expect(bodyOf(f)).not.toHaveProperty("recoveryToken");
    expect(recovery).not.toHaveBeenCalled();
  });

  it("asks the server to update only a copy that exists", async () => {
    const f = answer();
    await sync.pushToServer(A, SMALL, { leaving: true });
    expect(bodyOf(f).existingOnly).toBe(true);
  });

  it("the ordinary upload is unchanged: it sends the recovery token, and may create the backup", async () => {
    const f = answer();
    await sync.pushToServer(A, SMALL);
    expect(bodyOf(f).recoveryToken).toBe("r".repeat(64));
    expect(bodyOf(f)).not.toHaveProperty("existingOnly");
  });

  it("no copy on the server: says so, and records nothing", async () => {
    answer(() => new Response(JSON.stringify({ ok: false, notFound: true }), { status: 200 }));
    expect(await sync.pushToServer(A, SMALL, { leaving: true })).toMatchObject({ ok: false, noCopy: true });
    expect(localStorage.getItem(LAST_SYNC)).toBe(T0);
  });
});

describe("D3: every upload goes as keepalive when it fits", () => {
  it("an ordinary upload that fits: keepalive; a larger one: not", async () => {
    const f = answer();
    await sync.pushToServer(A, SMALL);
    await sync.pushToServer(A, LARGE);
    expect(initOf(f, 0).keepalive).toBe(true);
    expect(initOf(f, 1).keepalive).not.toBe(true);
  });

  it("counts this app's own keepalive uploads still in flight: two that don't fit together, the second goes ordinarily", async () => {
    const held: ((r: Response) => void)[] = [];
    const f = vi.fn((_url: string, _init: Init) => new Promise<Response>((r) => { held.push(r); }));
    vi.stubGlobal("fetch", f);
    const first = withEntries(200), second = withEntries(200);
    const p1 = sync.pushToServer(A, first);
    await vi.waitFor(() => expect(f).toHaveBeenCalledTimes(1));
    const p2 = sync.pushToServer(A, second);
    await vi.waitFor(() => expect(f).toHaveBeenCalledTimes(2));
    const b1 = bytes(initOf(f as never, 0).body as string), b2 = bytes(initOf(f as never, 1).body as string);
    expect(b1).toBeLessThanOrEqual(60_000);
    expect(b2).toBeLessThanOrEqual(60_000);
    expect(b1 + b2).toBeGreaterThan(60_000);
    expect(initOf(f as never, 0).keepalive).toBe(true);
    expect(initOf(f as never, 1).keepalive).not.toBe(true);
    held[0](OK()); held[1](OK());
    await p1; await p2;
    // The room is given back once the first has its answer.
    const p3 = sync.pushToServer(A, withEntries(200));
    await vi.waitFor(() => expect(f).toHaveBeenCalledTimes(3));
    expect(initOf(f as never, 2).keepalive).toBe(true);
    held[2](OK());
    await p3;
  });

  it("refused at once by the browser: sent again once, ordinarily, with the same body", async () => {
    const f = vi.fn(async (_url: string, init: Init) => {
      if (init.keepalive) throw new TypeError("Failed to fetch");
      return OK();
    });
    vi.stubGlobal("fetch", f);
    expect(await sync.pushToServer(A, SMALL)).toMatchObject({ ok: true, syncedAt: T1 });
    expect(f).toHaveBeenCalledTimes(2);
    expect(initOf(f as never, 1).keepalive).not.toBe(true);
    expect(initOf(f as never, 1).body).toBe(initOf(f as never, 0).body);
  });

  it("no answer in time isn't sent again", async () => {
    const f = vi.fn(async () => { throw new DOMException("timed out", "TimeoutError"); });
    vi.stubGlobal("fetch", f);
    expect(await sync.pushToServer(A, SMALL)).toMatchObject({ ok: false, unreachable: true, timedOut: true });
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe("a leaving upload that landed, its answer never read (the page had gone)", () => {
  it("at the next open, the fetch finds nothing to store, nothing to upload and nothing to say", async () => {
    const before = withEntries(3);
    await saveSeen("u1", before); // what this device last recorded as backed up
    const now = { ...before, transactions: [entry(9, "Amber stool"), ...before.transactions] } as LocalFinancials;
    // The server took `now` (a newer copy); this device recorded neither its time nor the copy.
    answer(() => new Response(JSON.stringify({ ok: true, data: now, syncedAt: T1, hasRecoveryCode: true }), { status: 200 }));
    const r = await sync.fetchAndMerge(A, () => now);
    if (!r.ok || r.skipped) throw new Error("expected a merge");
    expect(r.localChanged).toBe(false);
    expect(r.serverBehind).toBe(false);
    expect(r.addedFromServer).toBe(0);
    expect(r.conflictDetails).toEqual([]);
    expect(r.nonTransactionDivergence ?? []).toEqual([]);
    expect(r.closedEdits ?? []).toEqual([]);
  });
});
