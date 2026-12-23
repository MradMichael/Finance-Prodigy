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
