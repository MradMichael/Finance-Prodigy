// POST /api/sync/change-password (docs/plans/change-password.md): the password changes with proof of the one before it,
// in one write with the encrypted backup's lock, and the recovery code stays as it is.
import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { store } from "./support/fakePrisma";
import { hash, storedData, SENTINEL } from "./support/http";

const A = "changes@example.com";
const strongHash = (t: string) => "v2:" + hash(t);
const AT = new Date("2026-12-29T08:00:00.000Z");
const env = (n: string) => ({ v: 1 as const, iv: "iv-" + n, ct: "ct-" + n });
const SEALED = {
  format: "essa-sealed-v2", schemaVersion: 1016, iv: "x", ct: SENTINEL, wraps: { password: env("old"), recovery: env("code") },
  previousRecovery: { tokenHash: "kept-by-the-server", wrap: env("code-before") },
};
let app: ReturnType<typeof createApp>;
beforeEach(() => { app = createApp(); });

const seed = (row: Record<string, unknown> = {}) =>
  store.seedUserSync({ email: A, authTokenHash: strongHash("old-strong"), recoveryTokenHash: hash("code"), dataJson: storedData(), syncedAt: AT, ...row });
const change = (more: Record<string, unknown> = {}) => request(app).post("/api/sync/change-password")
  .send({ email: A, token: "old", strongToken: "old-strong", newToken: "new", newStrongToken: "new-strong", ...more });
const row = () => store.userSync.get(A)!;

describe("a readable backup", () => {
  it("takes the new password with proof of the old one; the data, its time and the recovery code stay", async () => {
    seed();
    const res = await change();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(row()).toMatchObject({ authTokenHash: strongHash("new-strong"), recoveryTokenHash: hash("code"), dataJson: storedData(), syncedAt: AT });
  });

  it("an account still on the first token changes too, and moves to the strong one", async () => {
    seed({ authTokenHash: hash("old") });
    expect((await change()).status).toBe(200);
    expect(row().authTokenHash).toBe(strongHash("new-strong"));
  });

  it("without the right old password: refused with the code the app knows, nothing written, no data, and it counts toward the lock", async () => {
    seed();
    for (let i = 0; i < 6; i++) {
      const res = await change({ strongToken: `guess-${i}` });
      expect(res.status).toBe(401);
      expect(res.body.code).toBe("credentials_refused");
      expect(res.text.includes(SENTINEL)).toBe(false);
    }
    expect(store.writes).toEqual([]);
    expect((await change()).status).toBe(429);
  });

  it("the recovery code isn't proof here, nor is anything missing", async () => {
    seed();
    expect((await change({ strongToken: "code" })).status).toBe(401);
    expect((await change({ strongToken: undefined })).status).toBe(409);
    expect((await change({ newStrongToken: undefined })).status).toBe(422);
    expect(store.writes).toEqual([]);
  });

  it("sent again because its answer was lost: the change stands, and nothing is written twice", async () => {
    seed();
    await change();
    const writes = store.writes.length;
    const res = await change();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, already: true });
    expect(store.writes.length).toBe(writes);
  });

  it("no backup: says so, creates nothing, and doesn't count", async () => {
    for (let i = 0; i < 8; i++) {
      const res = await change();
      expect(res.status).toBe(404);
      expect(res.body.code).toBe("no_copy");
    }
    expect(store.writes).toEqual([]);
  });
});

describe("an encrypted backup", () => {
  it("without its new lock nothing changes: the copy comes back to be locked again, without what the server keeps for itself", async () => {
    seed({ dataJson: JSON.stringify(SEALED) });
    const res = await change();
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("rewrap_needed");
    expect(res.body.data.wraps).toEqual(SEALED.wraps);
    expect(res.body.data.previousRecovery).toBeUndefined();
    expect(res.body.syncedAt).toBe(AT.toISOString());
    expect(store.writes).toEqual([]);
  });

  it("a wrong old password never gets the copy", async () => {
    seed({ dataJson: JSON.stringify(SEALED) });
    const res = await change({ strongToken: "guess" });
    expect(res.status).toBe(401);
    expect(res.text.includes(SENTINEL)).toBe(false);
  });

  it("with it: the password and its lock change in one write; the recovery code's lock and the server's own part stay", async () => {
    seed({ dataJson: JSON.stringify(SEALED) });
    const res = await change({ rewrap: { password: env("new"), copySyncedAt: AT.toISOString() } });
    expect(res.status).toBe(200);
    expect(store.writes).toHaveLength(1);
    expect(row().authTokenHash).toBe(strongHash("new-strong"));
    expect(JSON.parse(row().dataJson)).toEqual({ ...SEALED, wraps: { password: env("new"), recovery: env("code") } });
  });

  it("a lock made for the copy as it was before another phone's upload isn't taken", async () => {
    seed({ dataJson: JSON.stringify(SEALED) });
    const res = await change({ rewrap: { password: env("new"), copySyncedAt: "2026-12-29T07:00:00.000Z" } });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("rewrap_needed");
    expect(store.writes).toEqual([]);
  });
});
