// Copy on a loan reminder says whether it copied (docs/plans/laptop-test-small-fixes.md, 4).
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import LentScreen from "./LentScreen";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { DEFAULT_DATA, type LocalFinancials } from "../../lib/localData";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] }); vi.setSystemTime(new Date("2026-12-21T12:00:00")); });
afterEach(() => { cleanup(); clipboard(undefined); vi.useRealTimers(); });

const clipboard = (value: unknown) => Object.defineProperty(navigator, "clipboard", { value, configurable: true });
const FAILED = "Couldn't copy. Select the words above and copy them yourself.";

function openReminder() {
  const d = { ...DEFAULT_DATA, lbpRate: 89500, moneyLent: [{ id: "l1", person: "Rami", amount: 200, currency: "USD", date: "2026-12-01", repayments: [], createdAt: "2026-12-01T09:00:00.000Z" }] } as LocalFinancials;
  render(<ThemeProvider><LentScreen financials={d} onChange={vi.fn()} /></ThemeProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Remind" }));
}
const tap = (name: string) => act(async () => { fireEvent.click(screen.getByRole("button", { name })); });

it("says Copied for two seconds, with the words as edited on the clipboard", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  clipboard({ writeText });
  openReminder();
  fireEvent.change(screen.getByRole("textbox", { name: "Reminder to Rami" }), { target: { value: "Hey Rami!" } });
  await tap("Copy");
  expect(writeText).toHaveBeenCalledWith("Hey Rami!");
  expect(screen.getByRole("button", { name: "Copied ✓" })).toBeTruthy();
  act(() => { vi.advanceTimersByTime(2000); });
  expect(screen.getByRole("button", { name: "Copy" })).toBeTruthy();
});

it("the browser refuses: says so, and a copy that works clears it", async () => {
  const writeText = vi.fn().mockRejectedValueOnce(new Error("denied")).mockResolvedValue(undefined);
  clipboard({ writeText });
  openReminder();
  await tap("Copy");
  expect(screen.getByRole("alert").textContent).toBe(FAILED);
  expect(screen.queryByRole("button", { name: "Copied ✓" })).toBeNull();
  await tap("Copy");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByRole("button", { name: "Copied ✓" })).toBeTruthy();
});

it("no clipboard in this browser: says so", async () => {
  clipboard(undefined);
  openReminder();
  await tap("Copy");
  expect(screen.getByRole("alert").textContent).toBe(FAILED);
});
