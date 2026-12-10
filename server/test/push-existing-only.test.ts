// TODO 137 (owner, 2026-12-09, D2's guard): the upload a page sends as it goes away carries no recovery token, so it
// must never create the backup. With "existingOnly" and no copy, the server creates nothing, uses nothing of the
// copy limit, and says so with the quiet answer the pull gives (200 { ok: false, notFound: true }). The app's ordinary
// upload then creates it, with the recovery code. With a copy, it's an ordinary push.
import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { store } from "./support/fakePrisma";
import { api, hash, storedData } from "./support/http";

const A = "owner-a@example.com";
const RT = "recovery-of-A";
const leaving = (email: string, extra: Record<string, unknown> = {}) =>
  ({ email, token: `token-of-${email}`, data: { income: 2 }, existingOnly: true, ...extra });

describe("existingOnly: no copy on the server", () => {
  it("creates nothing, and says so quietly", async () => {
    const res = await api().post("/api/sync/push").send(leaving(A));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: false, notFound: true });
    expect(store.userSync.has(A)).toBe(false);
  });

  it("uses nothing of the copy limit: two new copies can still be made from the same address", async () => {
    const app = createApp();
    const push = (body: Record<string, unknown>) => request(app).post("/api/sync/push").set("X-Forwarded-For", "203.0.113.5").send(body);
    for (const e of ["n1@example.com", "n2@example.com", "n3@example.com"]) expect((await push(leaving(e))).body).toEqual({ ok: false, notFound: true });
    expect((await push({ email: "n1@example.com", token: "token-of-n1@example.com", data: { income: 1 } })).status).toBe(200);
    expect((await push({ email: "n2@example.com", token: "token-of-n2@example.com", data: { income: 1 } })).status).toBe(200);
  });

  it("without the flag, a push with no copy creates it, with its recovery hash, as before", async () => {
    const res = await api().post("/api/sync/push").send({ email: A, token: `token-of-${A}`, recoveryToken: RT, data: { income: 1 } });
    expect(res.status).toBe(200);
    expect(store.userSync.get(A)?.recoveryTokenHash).toBe(hash(RT));
  });
});

describe("existingOnly: a copy on the server", () => {
  it("updates it as any push does, and keeps its recovery hash", async () => {
    store.seedUserSync({ email: A, authTokenHash: hash(`token-of-${A}`), recoveryTokenHash: hash(RT), dataJson: storedData(), syncedAt: new Date("2026-12-09T18:00:00.000Z") });
    const res = await api().post("/api/sync/push").send(leaving(A, { baseSyncedAt: "2026-12-09T18:00:00.000Z" }));
    expect(res.status).toBe(200);
    expect(typeof res.body.syncedAt).toBe("string");
    expect(JSON.parse(store.userSync.get(A)!.dataJson)).toEqual({ income: 2 });
    expect(store.userSync.get(A)?.recoveryTokenHash).toBe(hash(RT));
  });

  it("still checks the token", async () => {
    store.seedUserSync({ email: A, authTokenHash: hash(`token-of-${A}`), dataJson: storedData() });
    const res = await api().post("/api/sync/push").send(leaving(A, { token: "wrong-token" }));
    expect(res.status).toBe(401);
  });

  it("still refuses a stale copy", async () => {
    store.seedUserSync({ email: A, authTokenHash: hash(`token-of-${A}`), dataJson: storedData(), syncedAt: new Date("2026-12-09T18:00:00.000Z") });
    const res = await api().post("/api/sync/push").send(leaving(A, { baseSyncedAt: "2026-12-09T10:00:00.000Z" }));
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("stale_push");
  });
});
