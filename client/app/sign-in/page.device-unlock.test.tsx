// App plan item 3 (owner, 2026-12-12): in the phone app, the sign-in page opens ESSA with a fingerprint or face when
// that's switched on, and offers to switch it on after a password sign-in. The website never shows either.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

const ROUTER = { replace: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
const signIn = vi.fn();
vi.mock("../../lib/auth", () => ({
  getSession: () => null,
  signIn: (...a: unknown[]) => signIn(...a),
  updateDevicePassword: vi.fn(),
  restartDeviceFromServer: vi.fn(),
}));
const du = {
  canOffer: vi.fn(async () => true),
  account: vi.fn((): { userId: string; email: string } | null => null),
  unlock: vi.fn(async (): Promise<{ ok: true } | { ok: false; error: string }> => ({ ok: true })),
  turnOn: vi.fn(async () => ({ ok: true })),
  decline: vi.fn((_id: string) => {}),
  declined: vi.fn((_id: string) => false),
};
vi.mock("../../lib/deviceUnlock", async (orig) => ({
  DEVICE_UNLOCK: (await orig<typeof import("../../lib/deviceUnlock")>()).DEVICE_UNLOCK,
  canOfferDeviceUnlock: () => du.canOffer(),
  deviceUnlockAccount: () => du.account(),
  unlockWithDevice: () => du.unlock(),
  turnOnDeviceUnlock: () => du.turnOn(),
  declineDeviceUnlock: (id: string) => du.decline(id),
  wasDeviceUnlockDeclined: (id: string) => du.declined(id),
}));

import SignInPage from "./page";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { DEVICE_UNLOCK } from "../../lib/deviceUnlock";

const saved = process.env.NEXT_PUBLIC_ESSA_TARGET;
const show = () => render(<ThemeProvider><SignInPage /></ThemeProvider>);
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const SESSION = { userId: "u1", email: "maya@example.test", name: "Maya" };

async function signInWithPassword() {
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: SESSION.email } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "a-password-1" } });
  fireEvent.click(screen.getByRole("button", { name: /^Sign in/ }));
  await act(async () => { await new Promise((r) => setTimeout(r, 350)); });
}

beforeEach(() => {
  process.env.NEXT_PUBLIC_ESSA_TARGET = "app";
  ROUTER.push.mockReset(); signIn.mockReset();
  for (const f of Object.values(du)) f.mockClear();
  du.account.mockReturnValue(null); du.canOffer.mockResolvedValue(true); du.declined.mockReturnValue(false);
  du.unlock.mockResolvedValue({ ok: true });
  signIn.mockResolvedValue({ ok: true, session: SESSION });
});
afterEach(() => {
  cleanup();
  if (saved === undefined) delete process.env.NEXT_PUBLIC_ESSA_TARGET; else process.env.NEXT_PUBLIC_ESSA_TARGET = saved;
});

describe("unlocking with a fingerprint", () => {
  it("asks the phone at once when it's on, and opens ESSA on a match", async () => {
    du.account.mockReturnValue({ userId: "u1", email: SESSION.email });
    show();
    await settle();
    expect(du.unlock).toHaveBeenCalledTimes(1);
    expect(ROUTER.push).toHaveBeenCalledWith("/");
  });

  it("a cancel leaves the password form and a button to try again, with no error", async () => {
    du.account.mockReturnValue({ userId: "u1", email: SESSION.email });
    du.unlock.mockResolvedValue({ ok: false, error: "" });
    show();
    await settle();
    expect(ROUTER.push).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Password")).toBeTruthy();
    expect(screen.getByText(SESSION.email)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: DEVICE_UNLOCK.unlock }));
    await settle();
    expect(du.unlock).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says when the phone switched it off", async () => {
    du.account.mockReturnValueOnce({ userId: "u1", email: SESSION.email }).mockReturnValue(null);
    du.unlock.mockResolvedValue({ ok: false, error: DEVICE_UNLOCK.switchedOff });
    show();
    await settle();
    expect(screen.getByText(DEVICE_UNLOCK.switchedOff)).toBeTruthy();
  });

  it("isn't there when it's off", async () => {
    show();
    await settle();
    expect(du.unlock).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: DEVICE_UNLOCK.unlock })).toBeNull();
  });
});

describe("the offer after a password sign-in", () => {
  it("offers it, and Turn on saves it before opening ESSA", async () => {
    show();
    await signInWithPassword();
    expect(screen.getByText(DEVICE_UNLOCK.offerTitle)).toBeTruthy();
    expect(ROUTER.push).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: DEVICE_UNLOCK.turnOn }));
    await settle();
    expect(du.turnOn).toHaveBeenCalledTimes(1);
    expect(ROUTER.push).toHaveBeenCalledWith("/");
  });

  it("Not now is remembered for this account and opens ESSA", async () => {
    show();
    await signInWithPassword();
    fireEvent.click(screen.getByRole("button", { name: DEVICE_UNLOCK.notNow }));
    await settle();
    expect(du.decline).toHaveBeenCalledWith("u1");
    expect(du.turnOn).not.toHaveBeenCalled();
    expect(ROUTER.push).toHaveBeenCalledWith("/");
  });

  it.each([
    ["the phone has no fingerprint or face", () => du.canOffer.mockResolvedValue(false)],
    ["the person said Not now before", () => du.declined.mockReturnValue(true)],
    ["it's already on for this account", () => du.account.mockReturnValue({ userId: "u1", email: SESSION.email })],
  ])("not made when %s", async (_n, arrange) => {
    show();
    await settle();
    arrange();
    du.unlock.mockResolvedValue({ ok: false, error: "" });
    await signInWithPassword();
    await settle();
    expect(screen.queryByText(DEVICE_UNLOCK.offerTitle)).toBeNull();
    expect(ROUTER.push).toHaveBeenCalledWith("/");
  });
});
