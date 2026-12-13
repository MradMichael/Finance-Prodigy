// App plan item 4: Delete account removes the phone's scheduled reminders and the account's switch with it.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
const clear = vi.fn(async () => {});
vi.mock("./phoneReminders", () => ({ clearPhoneReminders: () => clear() }));
import { deleteAccount, signOut } from "./auth";

beforeEach(() => {
  localStorage.clear(); clear.mockClear();
  localStorage.setItem("essa_users_v1", JSON.stringify([{ id: "u1", email: "maya@example.test", name: "Maya", pwHash: "x", createdAt: "2026-01-01" }]));
  localStorage.setItem("essa_phone_reminders_u1", "1");
});
afterEach(() => vi.restoreAllMocks());

it("Delete account", async () => {
  await deleteAccount("u1");
  expect(clear).toHaveBeenCalled();
  expect(localStorage.getItem("essa_phone_reminders_u1")).toBeNull();
});

it("not the forced sign-out of a session without its key (reminders are for a closed app too)", () => {
  signOut();
  expect(clear).not.toHaveBeenCalled();
  expect(localStorage.getItem("essa_phone_reminders_u1")).toBe("1");
});
