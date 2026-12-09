// TODO 153 (owner, 2026-12-09), the sync service's half.
// F1: the stale refusal pointed to Pull ("Server data has changed since your last sync. Pull the latest before
// pushing."), and Pull replaces this device's copy. It now says E, pointing to Merge, whatever the server's words, and
// the server sends the same words for older apps.
// D2: with no backup, the merge says so (`notFound`), so Profile's Merge can upload this device's copy; the internal
// text loses "Push first." and keeps the start sign-in reads (auth.ts, "No account found").
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as sync from "./syncService";
import { DEFAULT_DATA, type LocalFinancials } from "./localData";

const E = "Your backup has changed since this device last synced. Use Merge to combine the two.";
const DATA = { ...DEFAULT_DATA, income: 3150.75 } as LocalFinancials;

function answer(status: number, body: unknown) {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));
}

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  sessionStorage.setItem("essa_st_v1", "tok");
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("F1: the stale refusal points to Merge", () => {
  it("the app's sentence is E", () => {
    expect((sync as Record<string, unknown>).STALE_PUSH_MESSAGE).toBe(E);
  });
  it("a stale push says E, not the server's old words", async () => {
    answer(409, { code: "stale_push", error: "Server data has changed since your last sync. Pull the latest before pushing." });
    expect(await sync.pushToServer("u1@example.com", DATA)).toMatchObject({ ok: false, conflict: true, error: E });
  });
  it("whatever the server's words, or none", async () => {
    for (const error of ["Anything else.", { detail: "x" }, undefined]) {
      answer(409, { code: "stale_push", ...(error === undefined ? {} : { error }) });
      expect(await sync.pushToServer("u1@example.com", DATA)).toMatchObject({ ok: false, conflict: true, error: E });
    }
  });
  it("the server's sentence is the app's, word for word", () => {
    const server = fs.readFileSync(path.join(process.cwd(), "../server/src/routes/sync.ts"), "utf8");
    expect(server.match(/export const STALE_PUSH_SENTENCE = "([^"]+)";/)?.[1]).toBe(E);
  });
});

describe("D2: no backup", () => {
  it("the internal text keeps sign-in's start and has no Push", async () => {
    answer(200, { ok: false, notFound: true });
    const r = await sync.pullFromServer("u1@example.com");
    expect(r).toMatchObject({ ok: false, notFound: true });
    if (r.ok) return;
    expect(r.error.startsWith("No data on server yet")).toBe(true);
    expect(r.error).not.toMatch(/push/i);
  });
  it("the same from an older server's 404", async () => {
    answer(404, { error: "No sync data found for this account." });
    const r = await sync.pullFromServer("u1@example.com");
    expect(r).toMatchObject({ ok: false, notFound: true });
    if (!r.ok) expect(r.error).not.toMatch(/push/i);
  });
  it("the merge says there's no backup, and uploads nothing itself", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ ok: false, notFound: true }), { status: 200 }));
    vi.stubGlobal("fetch", f);
    expect(await sync.mergeAndPush("u1@example.com", DATA)).toMatchObject({ ok: false, notFound: true });
    expect(f.mock.calls.map((c) => String((c as unknown[])[0]))).toEqual(["/api/sync/pull"]);
  });
});

describe("no sentence tells anyone to push or pull", () => {
  /** Every non-test source file under these folders. */
  function sources(dir: string): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) return e.name === "node_modules" ? [] : sources(p);
      return /\.(ts|tsx)$/.test(e.name) && !/\.test\.(ts|tsx)$/.test(e.name) ? [p] : [];
    });
  }
  it("no \"Push first\" and no \"Pull the latest\" in the app or the server", () => {
    const roots = ["app", "lib", "components"].map((d) => path.join(process.cwd(), d)).concat(path.join(process.cwd(), "../server/src"));
    const found = roots.flatMap(sources).filter((f) => /Push first|Pull the latest/.test(fs.readFileSync(f, "utf8")));
    expect(found.map((f) => path.relative(process.cwd(), f))).toEqual([]);
  });
});
