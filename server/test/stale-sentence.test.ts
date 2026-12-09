// TODO 153 (owner, 2026-12-09), F1: the stale refusal said "Pull the latest before pushing.", and Pull replaces the
// device's copy. Older apps show the server's words, so the server says the app's sentence, pointing to Merge (a client
// test pins the two equal).
import { it, expect } from "vitest";
import { store } from "./support/fakePrisma";
import { api, hash, storedData } from "./support/http";

const A = "owner-a@example.com";
const E = "Your backup has changed since this device last synced. Use Merge to combine the two.";

it("a stale push is refused with the sentence that points to Merge", async () => {
  store.seedUserSync({ email: A, authTokenHash: hash("token-of-A"), dataJson: storedData(), syncedAt: new Date("2026-09-25T10:00:00.000Z") });
  const res = await api().post("/api/sync/push").send({ email: A, token: "token-of-A", baseSyncedAt: "2026-09-01T00:00:00.000Z", data: { income: 1 } });
  expect(res.status).toBe(409);
  expect(res.body).toEqual({ code: "stale_push", error: E });
});
