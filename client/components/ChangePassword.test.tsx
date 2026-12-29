// docs/plans/change-password.md: Profile's form for a new password.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

const change = vi.fn();
vi.mock("../lib/auth", () => ({ changePassword: (...a: unknown[]) => change(...a) }));

import ChangePassword from "./ChangePassword";
import { CHANGE_PASSWORD } from "../lib/passwordMessages";
import { ThemeProvider } from "../contexts/ThemeContext";

beforeEach(() => { change.mockReset().mockResolvedValue({ ok: true, fingerprintOff: false }); });
afterEach(cleanup);

function open() {
  render(<ThemeProvider><ChangePassword userId="u1" /></ThemeProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Change password" }));
}
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const fill = (again = "a much newer password") => {
  type("Current password", "correct horse battery");
  type("New password", "a much newer password");
  type("New password again", again);
};
const save = () => act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save new password" })); });

it("changes it, clears the form and says so", async () => {
  open();
  fill();
  await save();
  expect(change).toHaveBeenCalledWith("u1", "correct horse battery", "a much newer password");
  expect(screen.getByRole("status").textContent).toBe(CHANGE_PASSWORD.done);
  expect(screen.queryByLabelText("Current password")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Change password" }));
  expect((screen.getByLabelText("Current password") as HTMLInputElement).value).toBe("");
});

it("says when fingerprint unlock went off with it", async () => {
  change.mockResolvedValue({ ok: true, fingerprintOff: true });
  open();
  fill();
  await save();
  expect(screen.getByRole("status").textContent).toBe(`${CHANGE_PASSWORD.done} ${CHANGE_PASSWORD.fingerprintOff}`);
});

it("two new passwords that differ aren't sent", async () => {
  open();
  fill("a much newer passwrod");
  await save();
  expect(change).not.toHaveBeenCalled();
  expect(screen.getByRole("status").textContent).toBe(CHANGE_PASSWORD.mismatch);
});

it("a refusal is said, with what was typed still there to correct", async () => {
  change.mockResolvedValue({ ok: false, error: CHANGE_PASSWORD.wrongCurrent });
  open();
  fill();
  await save();
  expect(screen.getByRole("status").textContent).toBe(CHANGE_PASSWORD.wrongCurrent);
  expect((screen.getByLabelText("New password") as HTMLInputElement).value).toBe("a much newer password");
});

it("a second press while it's on its way sends nothing more", async () => {
  let done: (r: unknown) => void = () => {};
  change.mockReturnValue(new Promise((r) => { done = r; }));
  open();
  fill();
  const form = screen.getByLabelText("Current password").closest("form")!;
  fireEvent.submit(form);
  fireEvent.submit(form);
  expect(change).toHaveBeenCalledTimes(1);
  await act(async () => { done({ ok: true, fingerprintOff: false }); });
});

it("Cancel forgets what was typed", () => {
  open();
  fill();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  fireEvent.click(screen.getByRole("button", { name: "Change password" }));
  expect((screen.getByLabelText("New password") as HTMLInputElement).value).toBe("");
});
