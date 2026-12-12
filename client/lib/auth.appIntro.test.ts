// App plan item 8: Delete account removes the account's "seen the app's first-open note" flag, like its other keys.
import { it, expect, beforeEach } from "vitest";
import { deleteAccount } from "./auth";
import { appIntroKey } from "../components/AppFirstOpenNote";

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("essa_users_v1", JSON.stringify([{ id: "u1", email: "maya@example.test", name: "Maya", pwHash: "x", createdAt: "2026-01-01" }]));
  localStorage.setItem(appIntroKey("u1"), "2026-12-12T00:00:00.000Z");
  localStorage.setItem(appIntroKey("u2"), "2026-12-12T00:00:00.000Z");
});

it("Delete account removes it, and only this account's", async () => {
  await deleteAccount("u1");
  expect(localStorage.getItem(appIntroKey("u1"))).toBeNull();
  expect(localStorage.getItem(appIntroKey("u2"))).not.toBeNull();
});
