// A server backup ESSA can't read is refused where it arrives (docs/plans/unreadable-data.md): it isn't restored as an
// empty account, merged into this device's data, or replaced by an upload that follows the merge.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
vi.mock("./auth", () => ({ getRecoveryTokenForSync: vi.fn(async () => undefined), getSession: () => ({ userId: "u1", email: "u1@example.com", name: "U One" }) }));
import { fetchAndMerge, mergeAndPush, pullFromServer } from "./syncService";
import { CURRENT_SCHEMA_VERSION, DEFAULT_DATA, type LocalFinancials } from "./localData";

const TEXT = "ESSA couldn't read your backup on the server. It's still there, unchanged.";
const LOCAL = { ...DEFAULT_DATA, income: 3000, syncChoice: { enabled: true, decidedAt: "2026-12-01T12:00:00.000Z" } } as LocalFinancials;
const CASES: [string, unknown][] = [
  ["nothing where the account should be", null],
  ["a list", [1, 2]],
  ["fields that aren't ESSA's", { foo: 1 }],
  ["a broken entry", { ...DEFAULT_DATA, transactions: [null] }],
  ["a broken entry from an older version", { ...DEFAULT_DATA, schemaVersion: 1, transactions: [null] }],
];
let calls: string[];
const serve = (data: unknown) => vi.stubGlobal("fetch", vi.fn(async (url: string) => {
  calls.push(url);
  return new Response(JSON.stringify({ ok: true, data, syncedAt: "2026-12-25T19:00:00.000Z", hasRecoveryCode: true }), { status: 200 });
}));
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); sessionStorage.setItem("essa_st_v1", "tok"); calls = []; });
afterEach(() => { vi.unstubAllGlobals(); });

describe.each(CASES)("the server's copy is %s", (_name, data) => {
  it("a restore is refused, in plain words", async () => {
    serve(data);
    expect(await pullFromServer("u1@example.com")).toEqual({ ok: false, unreadable: true, error: TEXT });
  });

  it("a merge stops before anything is uploaded", async () => {
    serve(data);
    expect(await mergeAndPush("u1@example.com", LOCAL)).toMatchObject({ ok: false, error: TEXT });
    expect(calls).toEqual(["/api/sync/pull"]);
  });

  it("the automatic fetch merges nothing", async () => {
    serve(data);
    expect((await fetchAndMerge("u1@example.com", () => LOCAL)).ok).toBe(false);
  });
});

it("a copy from a newer version is still told apart: the merge says to update", async () => {
  serve({ ...DEFAULT_DATA, schemaVersion: CURRENT_SCHEMA_VERSION + 1, transactions: { later: "shape" } });
  expect(await mergeAndPush("u1@example.com", LOCAL)).toEqual({ ok: false, newerVersion: true });
});

it("a copy that can be read is restored as before", async () => {
  serve({ ...DEFAULT_DATA, income: 4200 });
  expect(await pullFromServer("u1@example.com")).toMatchObject({ ok: true, data: { income: 4200 } });
});
