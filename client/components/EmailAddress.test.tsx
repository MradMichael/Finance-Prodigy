// docs/plans/email-code.md: the address in Profile, and whether it's confirmed.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

let here = false;
const on = vi.fn(), send = vi.fn(), check = vi.fn();
vi.mock("../lib/emailCode", () => ({
  emailConfirmedHere: () => here, emailCodesOn: () => on(), sendEmailCode: (...a: unknown[]) => send(...a), checkEmailCode: (...a: unknown[]) => check(...a),
  keepEmailTicket: () => { here = true; },
}));

import EmailAddress from "./EmailAddress";
import { EMAIL_CODE } from "../lib/emailCodeMessages";
import { ThemeProvider } from "../contexts/ThemeContext";

const SESSION = { userId: "u1", email: "had-a-backup@example.com" };
const done = vi.fn();
beforeEach(() => {
  here = false; done.mockReset();
  on.mockReset().mockResolvedValue(true);
  send.mockReset().mockResolvedValue({ kind: "sent" });
  check.mockReset().mockResolvedValue({ kind: "right", ticket: "T" });
});
afterEach(cleanup);
const open = () => act(async () => { render(<ThemeProvider><EmailAddress session={SESSION} onConfirmed={done} /></ThemeProvider>); });
const press = (name: string) => act(async () => { fireEvent.click(screen.getByRole("button", { name })); });

it("not confirmed: offers it, says nothing depends on it, and sends nothing by itself", async () => {
  await open();
  expect(screen.getByText(EMAIL_CODE.notConfirmed)).toBeTruthy();
  expect(send).not.toHaveBeenCalled();
  await press(EMAIL_CODE.open);
  expect(send).toHaveBeenCalledWith(SESSION.email);
  fireEvent.change(screen.getByLabelText(EMAIL_CODE.label), { target: { value: "123456" } });
  await press(EMAIL_CODE.confirm);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByText(`✓ ${EMAIL_CODE.confirmed}`)).toBeTruthy();
  expect(done).toHaveBeenCalledTimes(1);
});

it("a backup that waits for it: says so, not that backup works either way", async () => {
  await act(async () => { render(<ThemeProvider><EmailAddress session={SESSION} waiting onConfirmed={done} /></ThemeProvider>); });
  expect(screen.getByText(EMAIL_CODE.backupWaits)).toBeTruthy();
  expect(screen.queryByText(EMAIL_CODE.notConfirmed)).toBeNull();
});

it("confirmed already: says so, and asks the server nothing", async () => {
  here = true;
  await open();
  expect(screen.getByText(`✓ ${EMAIL_CODE.confirmed}`)).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
  expect(on).not.toHaveBeenCalled();
});

it.each([[false], [null]])("a server that sends no codes, or can't say (%s): nothing shows", async (answer) => {
  on.mockResolvedValue(answer);
  await open();
  expect(screen.queryByText(SESSION.email)).toBeNull();
});
