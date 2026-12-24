// Gain or loss from rate changes (owner, 24 Dec 2026: "Continue the improvement"; the currencies thread's "monthly gain
// or loss" idea; plan docs/plans/rate-gain-loss.md). What the rate changes since payday did, in dollars, to what you
// hold in lira and other currencies. Typed rates only; nothing is fetched.
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { rateChangeSince, rateChangeLine } from "./rateGainLoss";
import { DEFAULT_DATA, migrateFinancials, type LocalFinancials } from "./localData";
import { computeDashboard } from "./computeDashboard";
import NetWorthHead from "../components/overview/NetWorthHead";
import { ThemeProvider } from "../contexts/ThemeContext";

afterEach(() => { cleanup(); vi.useRealTimers(); });
const AT = "2026-11-01T09:00:00.000Z";
const account = (o: Record<string, unknown> = {}) => migrateFinancials({
  ...JSON.parse(JSON.stringify(DEFAULT_DATA)), income: 2000, cycleStartDay: 1, lbpRate: 90_000,
  lbpRateLog: [{ from: "2026-11-01", value: 89_500 }, { from: "2026-12-10", value: 90_000 }],
  assets: [{ id: "a1", name: "Gold", value: 89_500_000, currency: "LBP", createdAt: AT, updatedAt: AT }, { id: "a2", name: "Car", value: 1000, currency: "USD", createdAt: AT, updatedAt: AT }],
  ...o,
}) as LocalFinancials;

describe("rate changes since payday", () => {
  it("in dollars, for what you hold in another currency: lira worth $1,000 at payday's rate is $994.44 now", () => {
    const d = account();
    expect(rateChangeSince(d, [{ native: 89_500_000, currency: "LBP", owed: false }, { native: 1000, currency: "USD", owed: false }], "2026-12-01"))
      .toEqual({ usd: -5.56, codes: ["LBP"] });
  });

  it("a debt in lira gains when the lira loses", () => {
    expect(rateChangeSince(account(), [{ native: 89_500_000, currency: "LBP", owed: true }], "2026-12-01")).toEqual({ usd: 5.56, codes: ["LBP"] });
  });

  it("nothing when no rate moved, or nothing is held outside dollars", () => {
    expect(rateChangeSince(account({ lbpRateLog: [{ from: "2026-11-01", value: 90_000 }] }), [{ native: 89_500_000, currency: "LBP", owed: false }], "2026-12-01")).toBeNull();
    expect(rateChangeSince(account(), [{ native: 1000, currency: "USD", owed: false }], "2026-12-01")).toBeNull();
  });

  it("says it in one line", () => {
    expect(rateChangeLine({ usd: -5.56, codes: ["LBP"] })).toBe("Since payday, rate changes took $6 off what you hold in LBP.");
    expect(rateChangeLine({ usd: 12.4, codes: ["LBP", "EUR"] })).toBe("Since payday, rate changes added $12 to what you hold in LBP and EUR.");
  });

  it("shows under the Net worth figures on Home", () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 20, 10), toFake: ["Date"] });
    const x = computeDashboard(account());
    expect(x.netWorth.rateChange).toEqual({ usd: -5.56, codes: ["LBP"] });
    render(<ThemeProvider><NetWorthHead netWorth={x.netWorth}><span /></NetWorthHead></ThemeProvider>);
    expect(screen.getByText("Since payday, rate changes took $6 off what you hold in LBP.")).toBeTruthy();
  });
});
