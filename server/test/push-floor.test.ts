// TODO 154 (owner, 2026-12-07): a minimum version for uploads.
// - The schema floor: a push whose data is older than the stored copy's (its schemaVersion; none counts as 0) is
//   refused, 409 client_outdated, and the copy is untouched. Equal or newer is accepted; a first copy always is.
// - The build floor: with MIN_CLIENT_BUILT_AT set on the server, a push from a build made before it, or with no
//   build, is refused the same way. Unset (or unreadable), there is no build floor.
// - The check and the write are one step: the write applies only while the row is still the one that was checked,
//   so two pushes racing can't both pass (the owner's change 1).
// - The refusal's log line holds the two versions, the build and its time, and nothing else (the owner's change 2).
// - A refusal doesn't count toward the account's lock (it isn't a wrong password).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import request from "supertest";
import { store } from "./support/fakePrisma";
import { api, hash, SENTINEL } from "./support/http";
import { createApp } from "../src/app";

const A = "floor-account@example.com";
const TOKEN = "token-of-floor";
const S1 = "Your backup was saved by a newer version of ESSA, so this device has stopped syncing. Reload ESSA to update it. Until then, changes stay on this device.";
const S2 = "This version of ESSA is out of date, so this device has stopped syncing. Reload ESSA to update it. Until then, changes stay on this device.";
const BUILD = { commit: "abc1234", builtAt: "2026-12-07T10:00:00.000Z" };
const push = (body: Record<string, unknown>) => api().post("/api/sync/push").set("User-Agent", "FloorTest/1.0").send({ email: A, token: TOKEN, ...body });
const seed = (data: Record<string, unknown>, syncedAt = new Date("2026-12-07T09:00:00.000Z")) =>
  store.seedUserSync({ email: A, authTokenHash: hash(TOKEN), dataJson: JSON.stringify({ ...data, note: SENTINEL }), syncedAt });
const storedVersion = () => JSON.parse(store.userSync.get(A)!.dataJson).schemaVersion;

let savedFloor: string | undefined;
beforeEach(() => { savedFloor = process.env.MIN_CLIENT_BUILT_AT; delete process.env.MIN_CLIENT_BUILT_AT; });
afterEach(() => { if (savedFloor === undefined) delete process.env.MIN_CLIENT_BUILT_AT; else process.env.MIN_CLIENT_BUILT_AT = savedFloor; vi.restoreAllMocks(); });

describe("the schema floor", () => {
  it("a push older than the stored copy is refused, and the copy is untouched", async () => {
    seed({ schemaVersion: 12 });
    const before = JSON.stringify(store.userSync.get(A));
    const res = await push({ data: { schemaVersion: 11, income: 1 }, build: BUILD });
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ code: "client_outdated", reason: "schema", error: S1 });
    expect(JSON.stringify(store.userSync.get(A))).toBe(before);
    expect(store.writes).toEqual([]);
    expect(JSON.stringify(res.body)).not.toContain(SENTINEL);
  });
  it("a push with no schema version counts as 0", async () => {
    seed({ schemaVersion: 12 });
    const res = await push({ data: { income: 1 } });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("client_outdated");
  });
  it("newer and equal are accepted; a first copy always is", async () => {
    seed({ schemaVersion: 11 });
    expect((await push({ data: { schemaVersion: 12 } })).status).toBe(200);
    expect(storedVersion()).toBe(12);
    expect((await push({ data: { schemaVersion: 12, income: 2 } })).status).toBe(200);
    store.reset();
    expect((await push({ data: { schemaVersion: 3 } })).status).toBe(200);
  });
  it("a stored copy that can't be read sets no floor, and says so in one line: the event and the time, nothing else", async () => {
    store.seedUserSync({ email: A, authTokenHash: hash(TOKEN), dataJson: "{not json" });
    const chunks: string[] = [];
    vi.spyOn(process.stdout, "write").mockImplementation(((c: unknown) => { chunks.push(String(c)); return true; }) as never);
    vi.spyOn(process.stderr, "write").mockImplementation(((c: unknown) => { chunks.push(String(c)); return true; }) as never);
    const res = await push({ data: { schemaVersion: 1 } });
    vi.restoreAllMocks();
    expect(res.status).toBe(200);
    // The owner (2026-12-07, after #52): no floor, but not silent: a corrupted copy shows in the log.
    const raw = chunks.join("");
    const mine = raw.split("\n").filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }).filter((l) => l.event === "push_floor_unreadable_copy");
    expect(mine).toHaveLength(1);
    expect(Object.keys(mine[0]).sort()).toEqual(["event", "level", "ts"]);
    expect(raw.toLowerCase()).not.toContain("floor-account");
    expect(raw).not.toContain("not json");
  });
  it("a readable copy with no version isn't unreadable: no line", async () => {
    store.seedUserSync({ email: A, authTokenHash: hash(TOKEN), dataJson: JSON.stringify({ income: 1 }) });
    const chunks: string[] = [];
    vi.spyOn(process.stdout, "write").mockImplementation(((c: unknown) => { chunks.push(String(c)); return true; }) as never);
    expect((await push({ data: { schemaVersion: 1 } })).status).toBe(200);
    vi.restoreAllMocks();
    expect(chunks.join("")).not.toContain("push_floor_unreadable_copy");
  });
  it("the token is checked first: a wrong one with an old version is 401, and nothing about the version is said", async () => {
    seed({ schemaVersion: 12 });
    const res = await api().post("/api/sync/push").send({ email: A, token: "wrong", data: { schemaVersion: 11 } });
    expect(res.status).toBe(401);
    expect(JSON.stringify(res.body)).not.toMatch(/outdated|version/i);
  });
  it("outdated and stale at once: outdated is what's said", async () => {
    seed({ schemaVersion: 12 }, new Date("2026-12-07T09:00:00.000Z"));
    const res = await push({ data: { schemaVersion: 11 }, baseSyncedAt: "2026-12-01T00:00:00.000Z" });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("client_outdated");
  });
});

describe("the build, with every push", () => {
  it("a valid build, or none, is accepted; a malformed one is refused as any malformed body is (422)", async () => {
    seed({ schemaVersion: 12 });
    expect((await push({ data: { schemaVersion: 12 }, build: BUILD })).status).toBe(200);
    expect((await push({ data: { schemaVersion: 12 }, build: { commit: null, builtAt: BUILD.builtAt } })).status).toBe(200);
    expect((await push({ data: { schemaVersion: 12 } })).status).toBe(200);
    expect((await push({ data: { schemaVersion: 12 }, build: { commit: "XYZ", builtAt: BUILD.builtAt } })).status).toBe(422);
    expect((await push({ data: { schemaVersion: 12 }, build: { commit: "abc1234", builtAt: "yesterday" } })).status).toBe(422);
  });
});

describe("the build floor (MIN_CLIENT_BUILT_AT)", () => {
  it("set: a build made before it is refused with its own sentence; no build is refused; a later one is accepted", async () => {
    seed({ schemaVersion: 12 });
    process.env.MIN_CLIENT_BUILT_AT = "2026-12-07T12:00:00.000Z";
    const old = await push({ data: { schemaVersion: 12 }, build: BUILD });
    expect(old.status).toBe(409);
    expect(old.body).toEqual({ code: "client_outdated", reason: "build", error: S2 });
    expect((await push({ data: { schemaVersion: 12 } })).body.reason).toBe("build");
    expect((await push({ data: { schemaVersion: 12 }, build: { ...BUILD, builtAt: "2026-12-07T12:00:00.000Z" } })).status).toBe(200);
    expect(store.writes).toHaveLength(1); // only the last
  });
  it("a first copy from an old build is refused too", async () => {
    process.env.MIN_CLIENT_BUILT_AT = "2026-12-07T12:00:00.000Z";
    expect((await push({ data: { schemaVersion: 12 }, build: BUILD })).status).toBe(409);
    expect(store.userSync.has(A)).toBe(false);
  });
  it("unset, or not a time: no build floor", async () => {
    seed({ schemaVersion: 12 });
    expect((await push({ data: { schemaVersion: 12 } })).status).toBe(200);
    process.env.MIN_CLIENT_BUILT_AT = "not a time";
    vi.spyOn(process.stdout, "write").mockImplementation((() => true) as never); // the warning it writes once
    expect((await push({ data: { schemaVersion: 12 } })).status).toBe(200);
  });
});

describe("the refusal's log line: the two versions, the build and its time, nothing else", () => {
  async function linesOf(send: () => PromiseLike<unknown>) {
    const chunks: string[] = [];
    vi.spyOn(process.stdout, "write").mockImplementation(((c: unknown) => { chunks.push(String(c)); return true; }) as never);
    vi.spyOn(process.stderr, "write").mockImplementation(((c: unknown) => { chunks.push(String(c)); return true; }) as never);
    await send();
    vi.restoreAllMocks();
    const raw = chunks.join("");
    return { raw, lines: raw.split("\n").filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }) };
  }
  it("schema", async () => {
    seed({ schemaVersion: 12 });
    const { raw, lines } = await linesOf(() => push({ data: { schemaVersion: 11, income: 1 }, build: BUILD }));
    const mine = lines.filter((l) => l.event === "push_denied_outdated_schema");
    expect(mine).toHaveLength(1);
    expect(Object.keys(mine[0]).sort()).toEqual(["build", "event", "level", "pushedVersion", "storedVersion", "ts"]);
    expect(mine[0]).toMatchObject({ storedVersion: 12, pushedVersion: 11, build: BUILD });
    expect(raw.toLowerCase()).not.toContain("floor-account");
    expect(raw).not.toContain(SENTINEL);
    expect(raw).not.toContain("FloorTest");
  });
  it("build", async () => {
    seed({ schemaVersion: 12 });
    process.env.MIN_CLIENT_BUILT_AT = "2026-12-07T12:00:00.000Z";
    const { raw, lines } = await linesOf(() => push({ data: { schemaVersion: 12 }, build: BUILD }));
    const mine = lines.filter((l) => l.event === "push_denied_outdated_build");
    expect(mine).toHaveLength(1);
    expect(Object.keys(mine[0]).sort()).toEqual(["build", "event", "level", "pushedVersion", "storedVersion", "ts"]);
    expect(raw.toLowerCase()).not.toContain("floor-account");
  });
});

describe("the check and the write are one step (two pushes racing)", () => {
  it("an old push that read the copy before a newer one wrote it is refused, not written over it", async () => {
    seed({ schemaVersion: 11 });
    const hold = store.holdNextRead(A);
    // The old device's push (no baseSyncedAt, as older apps send none) reads the v11 copy, then waits.
    const old = push({ data: { schemaVersion: 11, income: 1 } }).then((r) => r);
    await hold.reached;
    // Meanwhile the updated device writes v12.
    const updated = await push({ data: { schemaVersion: 12, income: 2 } });
    expect(updated.status).toBe(200);
    hold.release();
    const res = await old;
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("client_outdated");
    expect(storedVersion()).toBe(12);
    expect(JSON.parse(store.userSync.get(A)!.dataJson).income).toBe(2);
  });
  it("two first pushes for one new account: one copy, the other re-checked against it", async () => {
    const hold = store.holdNextRead(A);
    const first = push({ data: { schemaVersion: 11 } }).then((r) => r);
    await hold.reached; // it read "no copy"
    expect((await push({ data: { schemaVersion: 12 } })).status).toBe(200);
    hold.release();
    const res = await first;
    expect(res.status).toBe(409); // its create met the other's copy, and v11 is older than it
    expect(storedVersion()).toBe(12);
  });
});

it("refusals don't count toward the account's lock (one app, as the lock lives on it)", async () => {
  seed({ schemaVersion: 12 });
  const app = createApp();
  const send = (data: Record<string, unknown>) => request(app).post("/api/sync/push").send({ email: A, token: TOKEN, data });
  for (let i = 0; i < 12; i++) expect((await send({ schemaVersion: 11 })).status).toBe(409); // five failures are free, then it locks
  expect((await send({ schemaVersion: 12 })).status).toBe(200);
  // The control: wrong passwords on the same app do lock it.
  for (let i = 0; i < 6; i++) await request(app).post("/api/sync/push").send({ email: A, token: "wrong", data: { schemaVersion: 12 } });
  expect((await send({ schemaVersion: 12 })).status).toBe(429);
});
