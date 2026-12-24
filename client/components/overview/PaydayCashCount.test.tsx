// A cash count on payday (owner, 24 Dec 2026; docs/plans/payday-cash-count.md): Count cash and Not now.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import PaydayCashCount, { PAYDAY_CASH_COUNT_KEY } from "./PaydayCashCount";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { DEFAULT_DATA, type LocalFinancials } from "../../lib/localData";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 11, 1, 9)); localStorage.clear(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });
const fin = { ...DEFAULT_DATA, income: 2000, trackedBalances: [{ id: "b1", name: "Cash", paymentMethod: "cash", currency: "USD", startingBalance: 100, startingDate: "2026-11-01" }] } as LocalFinancials;

describe("the payday cash count", () => {
  it("Count cash opens Balance Check", () => {
    const onCount = vi.fn();
    render(<ThemeProvider><PaydayCashCount financials={fin} onCount={onCount} /></ThemeProvider>);
    fireEvent.click(screen.getByRole("button", { name: "Count cash" }));
    expect(onCount).toHaveBeenCalled();
  });

  it("Not now hides it for the cycle", () => {
    render(<ThemeProvider><PaydayCashCount financials={fin} onCount={vi.fn()} /></ThemeProvider>);
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(screen.queryByRole("region", { name: "Cash count" })).toBeNull();
    expect(localStorage.getItem(PAYDAY_CASH_COUNT_KEY)).toBeTruthy();
  });
});
