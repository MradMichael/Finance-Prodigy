// docs/plans/older-data-keys.md: Profile's button and Home's note for an account whose data key was made from its password.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

const strengthen = vi.fn();
vi.mock("../lib/auth", () => ({ strengthenDataKey: (...a: unknown[]) => strengthen(...a) }));

import StrongerKey from "./StrongerKey";
import StrongerKeyNote, { strongerKeyLater } from "./StrongerKeyNote";
import { STRONGER_KEY as SAYS } from "../lib/strongerKeyMessages";
import { ThemeProvider } from "../contexts/ThemeContext";

const CODE = "K7QM-4XPZ-9RTL-2WJC";
const LOCK = { v: 1, iv: "a", ct: "b" };
const account = (more: object = {}) => localStorage.setItem("essa_users_v1", JSON.stringify([{ id: "u1", email: "m@example.test", createdAt: "2026-06-15T09:00:00.000Z", wrappedDekPassword: LOCK, ...more }]));
beforeEach(() => { localStorage.clear(); account(); strengthen.mockReset().mockResolvedValue({ ok: true, replaced: true, recoveryCode: CODE, note: "a note", fingerprintOff: false }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("Profile", () => {
  const onCode = vi.fn();
  const ui = (codeOnScreen = false) => <ThemeProvider><StrongerKey userId="u1" codeOnScreen={codeOnScreen} onCode={onCode} /></ThemeProvider>;
  const type = (v: string) => fireEvent.change(screen.getByLabelText("Your password"), { target: { value: v } });
  const press = (name: string = SAYS.button) => act(async () => { fireEvent.click(screen.getByRole("button", { name })); });
  beforeEach(() => onCode.mockReset());

  it("asks for the password, hands over the new code, and says it's done once the code is saved", async () => {
    const { rerender } = render(ui());
    expect(screen.getByText(SAYS.intro)).toBeTruthy();
    type("my password");
    await press();
    expect(strengthen).toHaveBeenCalledWith("u1", "my password");
    expect(onCode).toHaveBeenCalledWith(CODE, "a note");
    rerender(ui(true));
    account({ dataKeyId: "k" });
    rerender(ui(false));
    expect(screen.getByRole("status").textContent).toBe(SAYS.done);
    expect(screen.queryByLabelText("Your password")).toBeNull();
  });

  it("no code to show: says which one to keep, and that fingerprint unlock went off", async () => {
    strengthen.mockImplementation(async () => { account({ dataKeyId: "k" }); return { ok: true, replaced: true, fingerprintOff: true }; });
    render(ui());
    type("my password");
    await press();
    expect(onCode).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toBe(`${SAYS.done} ${SAYS.sameCode} ${SAYS.fingerprintOff}`);
  });

  it("a refusal is said, and it can be tried again", async () => {
    strengthen.mockResolvedValue({ ok: false, error: SAYS.wrongPassword });
    render(ui());
    type("nope");
    await press();
    expect(screen.getByRole("status").textContent).toBe(SAYS.wrongPassword);
    expect(screen.getByRole("button", { name: SAYS.button })).toBeTruthy();
  });

  it("the key wasn't replaced but the code changed: the code is still handed over, and it says so", async () => {
    strengthen.mockResolvedValue({ ok: true, replaced: false, recoveryCode: CODE, fingerprintOff: false });
    render(ui());
    type("my password");
    await press();
    expect(onCode).toHaveBeenCalledWith(CODE, undefined);
    expect(screen.getByRole("status").textContent).toBe(SAYS.codeOnly);
  });

  it("a code that was never confirmed as saved: offers another", async () => {
    account({ dataKeyId: "k", codeToSave: true });
    strengthen.mockResolvedValue({ ok: true, replaced: false, recoveryCode: CODE, fingerprintOff: false });
    render(ui());
    expect(screen.getByText(SAYS.codeIntro)).toBeTruthy();
    type("my password");
    await press(SAYS.codeButton);
    expect(onCode).toHaveBeenCalledWith(CODE, undefined);
    expect(screen.getByRole("status").textContent).toBe(SAYS.codeDone);
  });

  it.each([["made since", { createdAt: "2026-09-01T00:00:00.000Z" }], ["already done", { dataKeyId: "k" }]] as const)("an account %s sees nothing", (_name, more) => {
    account(more);
    render(ui());
    expect(screen.queryByText(SAYS.title)).toBeNull();
  });
});

describe("Home", () => {
  const open = vi.fn();
  const note = () => render(<ThemeProvider><StrongerKeyNote userId="u1" onOpenProfile={open} /></ThemeProvider>);

  it("says so and opens Profile", () => {
    note();
    fireEvent.click(screen.getByRole("button", { name: SAYS.openProfile }));
    expect(open).toHaveBeenCalled();
  });

  it("Not now puts it off for two weeks", () => {
    note();
    fireEvent.click(screen.getByRole("button", { name: SAYS.notNow }));
    expect(screen.queryByText(SAYS.homeTitle)).toBeNull();
    cleanup(); note();
    expect(screen.queryByText(SAYS.homeTitle)).toBeNull();
    cleanup();
    localStorage.setItem(strongerKeyLater("u1"), `key|${new Date(Date.now() - 15 * 86_400_000).toISOString()}`);
    note();
    expect(screen.getByText(SAYS.homeTitle)).toBeTruthy();
  });

  it("a code still to save is said even when the key's note was put off", () => {
    localStorage.setItem(strongerKeyLater("u1"), `key|${new Date().toISOString()}`);
    account({ dataKeyId: "k", codeToSave: true });
    note();
    expect(screen.getByText(SAYS.homeCodeTitle)).toBeTruthy();
  });

  it("any other account sees nothing", () => {
    account({ dataKeyId: "k" });
    note();
    expect(screen.queryByRole("button", { name: SAYS.openProfile })).toBeNull();
  });
});
