// docs/plans/email-code.md: sign-up asks for the code emailed to the address, before the account is made. Skipping it, a
// server that doesn't ask and a device that's offline all still make the account.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, act } from "@testing-library/react";

const ROUTER = { replace: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
const signUp = vi.fn();
let here = false;
vi.mock("../../lib/auth", () => ({
  getSession: () => null,
  accountHere: () => here,
  signUp: (...a: unknown[]) => signUp(...a),
  signIn: vi.fn(async () => ({ ok: true, session: { userId: "u-new", email: "kayan@example.com", name: "Kayan Haddad" } })),
}));
vi.mock("../../lib/syncService", () => ({ checkEmailExists: vi.fn(async () => false), markAutoPulled: vi.fn() }));
const on = vi.fn(), send = vi.fn(), check = vi.fn(), keep = vi.fn();
vi.mock("../../lib/emailCode", () => ({
  emailCodesOn: () => on(), sendEmailCode: (...a: unknown[]) => send(...a), checkEmailCode: (...a: unknown[]) => check(...a), keepEmailTicket: (...a: unknown[]) => keep(...a),
}));

import SignUpPage from "./page";
import { EMAIL_CODE } from "../../lib/emailCodeMessages";
import { ThemeProvider } from "../../contexts/ThemeContext";

let online = true;
beforeEach(() => {
  here = false; online = true;
  signUp.mockReset().mockResolvedValue({ ok: true, recoveryCode: "ABCD-EFGH-JKLM-NPQR" });
  on.mockReset().mockResolvedValue(true);
  send.mockReset().mockResolvedValue({ kind: "sent" });
  check.mockReset().mockResolvedValue({ kind: "right", ticket: "T" });
  keep.mockReset(); ROUTER.push.mockReset();
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const type = (box: string, value: string) => fireEvent.change(screen.getByPlaceholderText(box), { target: { value } });
async function fill({ email = "kayan@example.com", password = "Harbor-Lantern-4471" } = {}) {
  await act(async () => { render(<ThemeProvider><SignUpPage /></ThemeProvider>); });
  type("Your name", "Kayan Haddad"); type("you@email.com", email);
  type("Min. 10 characters", password); type("••••••••", password);
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Create account" })); });
}
const press = (name: string) => act(async () => { fireEvent.click(screen.getByRole("button", { name })); });
/** The recovery code is on screen: the account was made. Saves it and goes on. */
async function savesRecoveryCode() {
  fireEvent.click(await screen.findByRole("checkbox", undefined, { timeout: 3000 }));
  await press("Continue");
  await waitFor(() => expect(ROUTER.push).toHaveBeenCalledWith("/"));
}

describe("with codes on", () => {
  it("no account is made until the code is right; its ticket is then kept for the new account", async () => {
    await fill();
    expect(send).toHaveBeenCalledWith("kayan@example.com");
    expect(screen.getByRole("heading", { name: EMAIL_CODE.title })).toBeTruthy();
    expect(signUp).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(EMAIL_CODE.label), { target: { value: "123456" } });
    await press(EMAIL_CODE.confirm);
    await savesRecoveryCode();
    expect(signUp).toHaveBeenCalledWith("kayan@example.com", "Kayan Haddad", "Harbor-Lantern-4471");
    expect(keep).toHaveBeenCalledWith("u-new", "kayan@example.com", "T");
  });

  it("skipped: the account is made, with nothing kept", async () => {
    await fill();
    await press(EMAIL_CODE.skip);
    await savesRecoveryCode();
    expect(signUp).toHaveBeenCalledTimes(1);
    expect(keep).not.toHaveBeenCalled();
  });

  it("a mistyped address: back to the form, with everything still in it and no account made", async () => {
    await fill({ email: "kayn@example.com" });
    await press(EMAIL_CODE.changeEmail);
    expect((screen.getByPlaceholderText("you@email.com") as HTMLInputElement).value).toBe("kayn@example.com");
    expect((screen.getByPlaceholderText("Min. 10 characters") as HTMLInputElement).value).toBe("Harbor-Lantern-4471");
    expect(signUp).not.toHaveBeenCalled();
    type("you@email.com", "kayan@example.com");
    await press("Create account");
    expect(send.mock.calls.map((c) => c[0])).toEqual(["kayn@example.com", "kayan@example.com"]);
  });

  it("a form sign-up would refuse is refused first, with no code sent", async () => {
    signUp.mockResolvedValue({ ok: false, error: "Password must be at least 10 characters." });
    await fill({ password: "short" });
    expect(await screen.findByText("Password must be at least 10 characters.", undefined, { timeout: 3000 })).toBeTruthy();
    expect(send).not.toHaveBeenCalled();
  });

  it("so is an address this device already has an account for", async () => {
    here = true;
    signUp.mockResolvedValue({ ok: false, error: "An account with this email already exists." });
    await fill();
    expect(await screen.findByText("An account with this email already exists.", undefined, { timeout: 3000 })).toBeTruthy();
    expect(send).not.toHaveBeenCalled();
  });
});

describe("without the step, as before", () => {
  it.each([["the server doesn't ask", false], ["the server can't be reached", null]])("%s", async (_n, answer) => {
    on.mockResolvedValue(answer);
    await fill();
    await savesRecoveryCode();
    expect(send).not.toHaveBeenCalled();
    expect(signUp).toHaveBeenCalledTimes(1);
  });

  it("offline", async () => {
    online = false;
    on.mockReturnValue(new Promise(() => {}));
    await fill();
    await savesRecoveryCode();
    expect(send).not.toHaveBeenCalled();
  });

  it("the server still waking as the form is sent, and then saying it doesn't ask: the account is made with no tap more", async () => {
    on.mockReturnValue(new Promise(() => {}));
    send.mockResolvedValue({ kind: "off" });
    await fill();
    await savesRecoveryCode();
    expect(signUp).toHaveBeenCalledTimes(1);
    expect(keep).not.toHaveBeenCalled();
  });
});
