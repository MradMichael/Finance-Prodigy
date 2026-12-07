// TODO 154 (owner, 2026-12-07), the app's half: the server refuses an upload from an app older than the stored copy (the
// schema floor) or than MIN_CLIENT_BUILT_AT (the build floor) with 409 client_outdated. The app reads the code:
// schema, it stops as for a backup from newer code (NEWER_BACKUP_MESSAGE, S1); build, it stops with S2. Every push
// carries the build it came from: { commit, builtAt }, baked into the page by next.config. The server's copies of the
// two sentences are the app's, word for word.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { pushToServer, mergeAndPush, NEWER_BACKUP_MESSAGE, OUTDATED_BUILD_MESSAGE } from "./syncService";
import { DEFAULT_DATA, CURRENT_SCHEMA_VERSION, type LocalFinancials } from "./localData";

const DATA = { ...DEFAULT_DATA, income: 3150.75 } as LocalFinancials;
const EMAIL = "floor.app@example.invalid";
const S2 = "This version of ESSA is out of date, so this device has stopped syncing. Reload ESSA to update it. Until then, changes stay on this device.";
const refusal = (reason: "schema" | "build") => new Response(JSON.stringify({ code: "client_outdated", reason, error: reason === "build" ? S2 : NEWER_BACKUP_MESSAGE }), { status: 409, headers: { "Content-Type": "application/json" } });

let env: Record<string, string | undefined>;
beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  sessionStorage.setItem("essa_st_v1", "tok");
  env = { c: process.env.NEXT_PUBLIC_ESSA_COMMIT, b: process.env.NEXT_PUBLIC_ESSA_BUILT_AT };
});
afterEach(() => {
  vi.unstubAllGlobals(); vi.restoreAllMocks();
  for (const [k, v] of [["NEXT_PUBLIC_ESSA_COMMIT", env.c], ["NEXT_PUBLIC_ESSA_BUILT_AT", env.b]] as const) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
});

describe("the refusal", () => {
  it("schema: the app stops as for a backup from newer code", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => refusal("schema")));
    expect(await pushToServer(EMAIL, DATA)).toEqual({ ok: false, newerVersion: true });
  });
  it("build: the app stops, and says this version is out of date", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => refusal("build")));
    expect(await pushToServer(EMAIL, DATA)).toEqual({ ok: false, outdatedBuild: true });
  });
  it("a conflict's merged push, refused, says the same", async () => {
    for (const reason of ["schema", "build"] as const) {
      vi.stubGlobal("fetch", vi.fn(async (url: string) => String(url).includes("/pull")
        ? new Response(JSON.stringify({ data: { ...DEFAULT_DATA, schemaVersion: CURRENT_SCHEMA_VERSION }, syncedAt: "2026-12-07T09:00:00.000Z" }), { status: 200, headers: { "Content-Type": "application/json" } })
        : refusal(reason)));
      const r = await mergeAndPush(EMAIL, DATA);
      expect(r).toEqual(reason === "build" ? { ok: false, outdatedBuild: true } : { ok: false, newerVersion: true });
    }
  });
});

describe("the build, with every push", () => {
  const bodyOf = async () => {
    const f = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({ syncedAt: "2026-12-07T10:00:00.000Z" }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", f);
    await pushToServer(EMAIL, DATA);
    return JSON.parse(String(f.mock.calls[0][1]!.body));
  };
  it("the commit and the build time, as next.config baked them in", async () => {
    process.env.NEXT_PUBLIC_ESSA_COMMIT = "abc1234"; process.env.NEXT_PUBLIC_ESSA_BUILT_AT = "2026-12-07T10:00:00.000Z";
    expect((await bodyOf()).build).toEqual({ commit: "abc1234", builtAt: "2026-12-07T10:00:00.000Z" });
  });
  it("no commit (a local build): null", async () => {
    process.env.NEXT_PUBLIC_ESSA_COMMIT = ""; process.env.NEXT_PUBLIC_ESSA_BUILT_AT = "2026-12-07T10:00:00.000Z";
    expect((await bodyOf()).build).toEqual({ commit: null, builtAt: "2026-12-07T10:00:00.000Z" });
  });
  it("no build time: no build sent (the server's build floor then refuses it, if set)", async () => {
    delete process.env.NEXT_PUBLIC_ESSA_COMMIT; delete process.env.NEXT_PUBLIC_ESSA_BUILT_AT;
    expect(await bodyOf()).not.toHaveProperty("build");
  });
});

describe("one set of words", () => {
  it("the server's two sentences are the app's", () => {
    const server = fs.readFileSync(path.join(process.cwd(), "../server/src/lib/clientVersion.ts"), "utf8");
    const said = (name: string) => server.match(new RegExp(`export const ${name} = "([^"]+)";`))?.[1];
    expect(said("OUTDATED_SCHEMA_SENTENCE")).toBe(NEWER_BACKUP_MESSAGE);
    expect(said("OUTDATED_BUILD_SENTENCE")).toBe(OUTDATED_BUILD_MESSAGE);
    expect(OUTDATED_BUILD_MESSAGE).toBe(S2); // approved by the owner (Q2, 2026-12-07)
  });
  it("next.config bakes the build into the page", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const config = require(path.join(process.cwd(), "next.config.js"));
    expect(config.env.NEXT_PUBLIC_ESSA_BUILT_AT).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    expect(config.env.NEXT_PUBLIC_ESSA_COMMIT).toMatch(/^([0-9a-f]{7})?$/);
  });
});
