// A rate check on payday (owner, 24 Dec 2026; docs/plans/rate-reminders.md, part 2). The card: one row per rate,
// Keep it, Change and Not now.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import PaydayRateCheck, { PAYDAY_RATE_CHECK_KEY } from "./PaydayRateCheck";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { DEFAULT_DATA, type LocalFinancials } from "../../lib/localData";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 11, 1, 9)); localStorage.clear(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const fin = { ...DEFAULT_DATA, income: 2000, lbpRate: 89_500, lbpRateUpdatedAt: new Date(2026, 10, 20).toISOString() } as LocalFinancials;
const show = (onKeep = vi.fn(), onChangeRate = vi.fn()) => {
  render(<ThemeProvider><PaydayRateCheck financials={fin} onKeep={onKeep} onChangeRate={onChangeRate} /></ThemeProvider>);
  return { onKeep, onChangeRate };
};

describe("the payday rate check", () => {
  it("asks about the rate, and Keep it marks it checked", () => {
    const { onKeep } = show();
    expect(screen.getByText("Is the lira rate still L£89,500 per $1?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep it" }));
    expect(onKeep).toHaveBeenCalledWith("LBP");
  });

  it("Change opens the Currency screen", () => {
    const { onChangeRate } = show();
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    expect(onChangeRate).toHaveBeenCalled();
  });

  it("Not now hides it for this cycle", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(screen.queryByText(/Is the lira rate still/)).toBeNull();
    expect(localStorage.getItem(PAYDAY_RATE_CHECK_KEY)).toBeTruthy();
    cleanup();
    show();
    expect(screen.queryByText(/Is the lira rate still/)).toBeNull();
  });
});
