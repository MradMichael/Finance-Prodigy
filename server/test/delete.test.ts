// PRIORITY 3 -- DELETE. Privacy page:
//   "deleting your account also removes that backup copy (and anything
//    derived from it) from our server automatically"
// and
//   "Turning backup off lets you delete the server copy or keep it."
// Both rest on this one handler.
//
// LB6: the old analytics warehouse is gone (its tables are dropped by the
// migration 20261212180000_drop_analytics_warehouse), so the backup row is
// the only copy there is. Deleting it is the whole promise, and the handler
// touches no other table -- the fake below no longer has any, so a call into
// one fails the request.
import { describe, it, expect } from "vitest";
import { store } from "./support/fakePrisma";
import { api, hash, storedData } from "./support/http";

const A = "deleter-a@example.com";
const B = "bystander-b@example.com";
const del = (email: string, token: string) => api().delete("/api/sync").send({ email, token });

describe("deleting removes the copy, and it is the only copy", () => {
  it("the right token removes the user_sync row and writes nothing else", async () => {
    store.seedUserSync({ email: A, authTokenHash: hash("token-of-A"), dataJson: storedData() });
    const res = await del(A, "token-of-A");
    expect(res.status).toBe(200);
    expect(store.userSync.has(A)).toBe(false);
    expect(store.writes).toEqual([{ op: "delete", table: "userSync", key: A }]);
  });

  it("only that account's row goes -- another account is untouched", async () => {
    store.seedUserSync({ email: A, authTokenHash: hash("token-of-A") });
    store.seedUserSync({ email: B, authTokenHash: hash("token-of-B"), dataJson: storedData() });
    await del(A, "token-of-A");
    expect(store.userSync.has(B)).toBe(true);
  });
});

describe("nobody can delete an account they do not own", () => {
  it("a wrong token deletes NOTHING", async () => {
    store.seedUserSync({ email: A, authTokenHash: hash("token-of-A"), dataJson: storedData() });
    const res = await del(A, "token-of-someone-else");
    expect(res.status).toBe(401);
    expect(store.userSync.has(A)).toBe(true);
    expect(store.writes).toEqual([]);
  });

  it("a row with no registered token deletes nothing -- there is nothing to verify against", async () => {
    store.seedUserSync({ email: A, authTokenHash: null, dataJson: storedData() });
    const res = await del(A, "anything");
    expect(res.status).toBe(401);
    expect(store.userSync.has(A)).toBe(true);
    expect(store.writes).toEqual([]);
  });

  it("an account with no backup row answers ok and writes nothing", async () => {
    const res = await del("no-backup-yet@example.com", "anything");
    expect(res.status).toBe(200);
    expect(store.writes).toEqual([]);
  });
});
