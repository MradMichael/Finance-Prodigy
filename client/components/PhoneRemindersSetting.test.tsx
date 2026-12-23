// App plan item 4: Profile's switch for reminders on the phone, in the app only.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

const pr = { on: vi.fn((_u: string) => false), set: vi.fn(async (_u: string, on: boolean) => on) };
const nudge = { on: vi.fn((_u: string) => false), set: vi.fn((_u: string, on: boolean) => on) };
vi.mock("../lib/phoneReminders", () => ({
  phoneRemindersOn: (u: string) => pr.on(u),
  setPhoneRemindersOn: (u: string, on: boolean) => pr.set(u, on),
  cashNudgeOn: (u: string) => nudge.on(u),
  setCashNudgeOn: (u: string, on: boolean) => nudge.set(u, on),
}));

import PhoneRemindersSetting from "./PhoneRemindersSetting";
import { ThemeProvider } from "../contexts/ThemeContext";

const saved = process.env.NEXT_PUBLIC_ESSA_TARGET;
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const show = () => render(<ThemeProvider><PhoneRemindersSetting userId="u1" /></ThemeProvider>);
beforeEach(() => { pr.on.mockReset().mockReturnValue(false); pr.set.mockClear(); process.env.NEXT_PUBLIC_ESSA_TARGET = "app"; });
afterEach(() => { cleanup(); if (saved === undefined) delete process.env.NEXT_PUBLIC_ESSA_TARGET; else process.env.NEXT_PUBLIC_ESSA_TARGET = saved; });

it("isn't on the website", () => {
  delete process.env.NEXT_PUBLIC_ESSA_TARGET;
  const { container } = show();
  expect(container.textContent).toBe("");
});

it("off: Turn on asks the phone, and says On when allowed", async () => {
  show();
  expect(screen.getByText("Off")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Turn on" }));
  await settle();
  expect(pr.set).toHaveBeenCalledWith("u1", true);
  expect(screen.getByText("On")).toBeTruthy();
});

it("a refused permission says how to allow it", async () => {
  pr.set.mockResolvedValueOnce(false);
  show();
  fireEvent.click(screen.getByRole("button", { name: "Turn on" }));
  await settle();
  expect(screen.getByText("Off")).toBeTruthy();
  expect(screen.getByText(/phone's settings/)).toBeTruthy();
});

it("on: Turn off", async () => {
  pr.on.mockReturnValue(true);
  show();
  fireEvent.click(screen.getByRole("button", { name: "Turn off" }));
  await settle();
  expect(pr.set).toHaveBeenCalledWith("u1", false);
  expect(screen.getByText("Off")).toBeTruthy();
});

it("quick cash: with reminders on, the evening nudge has its own switch, off until ticked", () => {
  pr.on.mockReturnValue(true);
  show();
  const box = screen.getByRole("checkbox", { name: /Evening nudge to log cash/ }) as HTMLInputElement;
  expect(box.checked).toBe(false);
  fireEvent.click(box);
  expect(nudge.set).toHaveBeenCalledWith("u1", true);
  expect(box.checked).toBe(true);
});

it("quick cash: no nudge switch while reminders are off", () => {
  show();
  expect(screen.queryByRole("checkbox", { name: /Evening nudge to log cash/ })).toBeNull();
});
