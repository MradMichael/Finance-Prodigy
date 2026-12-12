// Review of 12 Dec (TODO 171, A, PR 2): Balance Check's close history named each close from its key and the payday it
// was closed under, so a period that a payday change ended early or late showed dates it never had. It names a close
// by its own stored range now (closeLabelLong), as the sync notices already did.
import { it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import BalanceCheckScreen from "./BalanceCheckScreen";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { computeDashboard } from "../../lib/computeDashboard";
import { DEFAULT_DATA, PAYDAY_LOG_FROM_START, type LocalFinancials, type TrackedBalance, type PeriodClose } from "../../lib/localData";
import { asCycleKey } from "../../lib/period";

afterEach(() => { cleanup(); vi.useRealTimers(); });

const CASH: TrackedBalance = {
  id: "tb-cash", name: "Wallet cash", paymentMethod: "cash", currency: "USD",
  startingBalance: 430, startingDate: "2026-07-26", startingAt: "2026-07-26T20:59:59.999Z",
};
// Payday the 27th, then the 1st from August: the period "2026-07" ran 27 Jul - 31 Jul, and was closed so.
const SHORT_JULY: PeriodClose = {
  cycleKey: asCycleKey("2026-07"), rangeStart: "2026-07-27", rangeEnd: "2026-07-31", startDayAtClose: 27,
  closedAt: "2026-08-01T07:00:00.000Z",
  accounts: [{
    trackedBalanceId: CASH.id, actual: 400, actualUSD: 400, expectedAtClose: 410, discrepancy: -10, currency: "USD",
    lbpRateAtClose: 89_500, priorState: { startingBalance: 430, startingDate: "2026-07-26" }, priorStateComplete: true,
  }],
};

it("a close of a period that a payday change ended early is named by the dates it really ran", () => {
  vi.useFakeTimers({ now: new Date("2026-08-10T12:00:00.000Z"), toFake: ["Date"] });
  const d = {
    ...DEFAULT_DATA, income: 3000, cycleStartDay: 1,
    paydayLog: [{ fromKey: PAYDAY_LOG_FROM_START, day: 27 }, { fromKey: asCycleKey("2026-08"), day: 1 }],
    trackedBalances: [CASH], periodCloses: [SHORT_JULY],
  } as LocalFinancials;
  render(<ThemeProvider><BalanceCheckScreen financials={d} dashData={computeDashboard(d)} onChange={vi.fn()} /></ThemeProvider>);
  const [only] = within(screen.getByRole("list", { name: "Close history for Wallet cash" })).getAllByRole("listitem");
  expect(only.querySelector("[data-cycle]")?.textContent).toBe("27 Jul – 31 Jul 2026");
});
