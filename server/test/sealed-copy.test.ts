// Encrypted server backup (owner, 23 Dec 2026: "Build it"; plan docs/plans/encrypted-backup.md).
// - A sealed copy (encrypted on the device) is stored and served exactly as sent: the server reads none of it.
// - Its outside schemaVersion (the data's own plus 1000) is what the schema floor compares, so a plain copy from older
//   code can't replace it, and a sealed one from newer code isn't replaced by an older sealed one.
// - A plain copy never replaces a sealed one: 409 sealed_copy, the copy untouched, and it doesn't count toward the
//   account's lock (it isn't a wrong password).
// - A plain copy is replaced by a sealed one as usual (a device's first sealed upload).
import { describe, it, expect } from "vitest";
import { store } from "./support/fakePrisma";
import { api, hash } from "./support/http";

const A = "sealed-account@example.com";
const TOKEN = "token-of-sealed";
const SENTENCE = "Your backup is now encrypted, and this device needs your password once to open it. Sign out and sign in again here. Your data on this device is safe.";
const SEALED = { format: "essa-sealed-v2", schemaVersion: 1016, iv: "aXY=", ct: "Y2lwaGVydGV4dA==", wraps: { password: { v: 1, iv: "aQ==", ct: "Yw==" } } };
const push = (data: Record<string, unknown>) => api().post("/api/sync/push").send({ email: A, token: TOKEN, data });
const pull = () => api().post("/api/sync/pull").set("Authorization", `Bearer ${TOKEN}`).send({ email: A });
const seed = (data: Record<string, unknown>) =>
  store.seedUserSync({ email: A, authTokenHash: hash(TOKEN), dataJson: JSON.stringify(data), syncedAt: new Date("2026-12-23T09:00:00.000Z") });

// The wraps change only with the credentials (owner, 25 Dec 2026: "Fix it now"; plan docs/plans/sealed-backup-keys.md):
// /relink stores new ones with the new tokens, in one write, and a push can't bring back older ones.
const env = (n: string) => ({ v: 1, iv: "aXY=", ct: n });
const WRAPS = { password: env("cHc="), recovery: env("cmM=") };
const NEW_WRAPS = { password: env("cHcy"), recovery: env("cmMy") };
const COPY = { ...SEALED, wraps: WRAPS };
const AT = "2026-12-23T09:00:00.000Z";
const OLD_APP = "Your backup is encrypted, and this version of ESSA is too old to change its password or recovery code. Reload ESSA to update it, then try again.";
const seedCopy = (extra: Record<string, unknown> = {}) =>
  store.seedUserSync({ email: A, authTokenHash: hash(TOKEN), recoveryTokenHash: hash("code-1"), dataJson: JSON.stringify({ ...COPY, ...extra }), syncedAt: new Date(AT) });
const relink = (body: Record<string, unknown>) => api().post("/api/sync/relink").send({ email: A, token: "token-2", recoveryToken: "code-2", oldRecoveryToken: "code-1", ...body });
const saved = (recoveryToken: string) => api().post("/api/sync/recovery-saved").send({ email: A, recoveryToken });
const row = () => store.userSync.get(A)!;

describe("new credentials for a sealed copy", () => {
  it("without the new wraps: refused with the copy to wrap again, and nothing changes", async () => {
    seedCopy();
    const before = { ...row() };
    const res = await relink({});
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ code: "rewrap_needed", data: COPY, syncedAt: AT, error: OLD_APP });
    expect(row()).toEqual(before);
    expect(store.writes).toHaveLength(0);
  });

  it("with them: the tokens and the wraps change in one write; the data inside doesn't", async () => {
    seedCopy();
    expect((await relink({ rewrap: { wraps: NEW_WRAPS, copySyncedAt: AT } })).body).toEqual({ ok: true });
    expect(store.writes).toHaveLength(1);
    expect(row().authTokenHash).toBe(hash("token-2"));
    expect(row().recoveryTokenHash).toBe(hash("code-2"));
    expect(JSON.parse(row().dataJson)).toMatchObject({ ...COPY, wraps: NEW_WRAPS });
    expect(row().syncedAt.toISOString()).toBe(AT);
  });

  it("made for a copy that has since changed: refused with the newer copy, nothing changes", async () => {
    seedCopy();
    const res = await relink({ rewrap: { wraps: NEW_WRAPS, copySyncedAt: "2026-12-22T09:00:00.000Z" } });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("rewrap_needed");
    expect(row().recoveryTokenHash).toBe(hash("code-1"));
  });

  it("a wrong recovery code gets no copy", async () => {
    seedCopy();
    const res = await relink({ oldRecoveryToken: "guess" });
    expect(res.status).toBe(401);
    expect(JSON.stringify(res.body)).not.toContain(COPY.ct);
  });

  it("the code that proved the change keeps working until the new one is saved, and opens its own wrap", async () => {
    seedCopy();
    await relink({ rewrap: { wraps: NEW_WRAPS, copySyncedAt: AT } });
    const again = await relink({ token: "token-3", recoveryToken: "code-3" }); // code-1 again
    expect(again.status).toBe(409);
    expect(again.body.data).toEqual({ ...COPY, wraps: { password: NEW_WRAPS.password, recovery: WRAPS.recovery } });
    // What's kept of the old code is the server's own; no phone sees it.
    const pulled = await api().post("/api/sync/pull").set("Authorization", "Bearer token-2").send({ email: A });
    expect(pulled.body.data).toEqual({ ...COPY, wraps: NEW_WRAPS });
    expect((await saved("code-2")).body).toEqual({ ok: true });
    expect((await relink({ token: "token-3", recoveryToken: "code-3" })).status).toBe(401);
  });

  it("only the new code ends the old one", async () => {
    seedCopy();
    await relink({ rewrap: { wraps: NEW_WRAPS, copySyncedAt: AT } });
    expect((await saved("code-1")).status).toBe(401);
    expect((await saved("a guess")).status).toBe(401);
    expect((await relink({ token: "token-3", recoveryToken: "code-3" })).status).toBe(409); // code-1 still proves
  });
});

describe("a push over a sealed copy", () => {
  const send = (data: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
    api().post("/api/sync/push").send({ email: A, token: TOKEN, data, knowsWraps: true, ...extra });

  it("with the copy's own wraps is stored", async () => {
    seedCopy();
    expect((await send({ ...COPY, ct: "bmV3" })).status).toBe(200);
    expect(JSON.parse(row().dataJson)).toEqual({ ...COPY, ct: "bmV3" });
  });

  it("with other wraps is refused as out of date, so the phone takes the copy's first", async () => {
    seedCopy();
    const res = await send({ ...COPY, wraps: NEW_WRAPS });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("stale_push");
    expect(JSON.parse(row().dataJson)).toEqual(COPY);
  });

  it("from an app that doesn't know this, is told to reload instead", async () => {
    seedCopy();
    const res = await push({ ...COPY, wraps: NEW_WRAPS });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "client_outdated", reason: "build" });
    expect((await push({ ...COPY, ct: "bmV3" })).status).toBe(200); // the same wraps: stored, as before
  });

  it("keeps the old code's wrap until a push that carries the new code", async () => {
    seedCopy();
    await relink({ token: TOKEN, rewrap: { wraps: NEW_WRAPS, copySyncedAt: AT } });
    const next = { ...COPY, wraps: NEW_WRAPS };
    expect((await send(next)).status).toBe(200);
    expect((await relink({ recoveryToken: "code-3" })).status).toBe(409); // code-1 still proves
    expect((await send(next, { recoveryToken: "code-2" })).status).toBe(200);
    expect((await relink({ recoveryToken: "code-3" })).status).toBe(401);
  });

  it("can't plant an old code's wrap of its own", async () => {
    seedCopy();
    await send({ ...COPY, previousRecovery: { tokenHash: hash("planted"), wrap: env("eA==") } });
    expect((await relink({ oldRecoveryToken: "planted" })).status).toBe(401);
  });
});

describe("a first sealed copy over a readable one", () => {
  const send = (extra: Record<string, unknown>) => api().post("/api/sync/push").send({ email: A, token: TOKEN, data: COPY, ...extra });
  const seedPlain = () => store.seedUserSync({ email: A, authTokenHash: hash(TOKEN), recoveryTokenHash: hash("code-2"), dataJson: JSON.stringify({ schemaVersion: 16, income: 1 }) });

  it("is stored when it comes with the code the server has", async () => {
    seedPlain();
    expect((await send({ knowsWraps: true, recoveryToken: "code-2" })).status).toBe(200);
  });

  it("is refused with another code, or none: the server's code couldn't open it", async () => {
    seedPlain();
    for (const extra of [{ recoveryToken: "code-1" }, {}]) {
      const res = await send({ knowsWraps: true, ...extra });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe("recovery_code_changed");
    }
    expect((await send({ recoveryToken: "code-1" })).body).toMatchObject({ code: "client_outdated", reason: "build" }); // an older app
    expect(JSON.parse(row().dataJson).income).toBe(1);
  });
});

describe("a sealed copy", () => {
  it("is stored and served exactly as sent", async () => {
    const res = await push(SEALED);
    expect(res.status).toBe(200);
    expect(JSON.parse(store.userSync.get(A)!.dataJson)).toEqual(SEALED);
    const back = await pull();
    expect(back.status).toBe(200);
    expect(back.body.data).toEqual(SEALED);
  });

  it("replaces a plain copy (a device's first sealed upload)", async () => {
    seed({ schemaVersion: 16, income: 1 });
    expect((await push(SEALED)).status).toBe(200);
    expect(JSON.parse(store.userSync.get(A)!.dataJson).format).toBe("essa-sealed-v2");
  });

  it("isn't replaced by a plain copy: 409 sealed_copy, the copy untouched, no lock count", async () => {
    seed(SEALED);
    const before = store.userSync.get(A)!.dataJson;
    for (let i = 0; i < 6; i++) {
      const res = await push({ schemaVersion: 2000, income: 1 });
      expect(res.status).toBe(409);
      expect(res.body).toEqual({ code: "sealed_copy", error: SENTENCE });
    }
    expect(store.userSync.get(A)!.dataJson).toBe(before);
    expect((await pull()).status).toBe(200); // six refusals locked nothing
  });

  it("from older code (a lower outside version) isn't stored over one from newer code", async () => {
    seed({ ...SEALED, schemaVersion: 1017 });
    const res = await push(SEALED);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("client_outdated");
  });
});
