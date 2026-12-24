// Cash below zero is worth a recount (owner, 24 Dec 2026: "Continue the improvement"; the net worth thread's cash idea;
// plan docs/plans/cash-recount.md). Cash in hand can't be below zero, so a cash balance that comes out below zero is a
// sign an entry is missing or doubled, not money owed. It leaves the totals and the "What you owe" list, and the card
// says it's worth a recount. A card or bank balance below zero is still owed, as before.
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { DEFAULT_DATA, migrateFinancials, type LocalFinancials } from "./localData";
import { computeDashboard } from "./computeDashboard";
import NetWorthHead from "../components/overview/NetWorthHead";
import { ThemeProvider } from "../contexts/ThemeContext";

afterEach(() => { cleanup(); vi.useRealTimers(); });
const now = () => vi.useFakeTimers({ now: new Date("2026-12-20T10:00:00.000Z"), toFake: ["Date"] });

const account = (balances: { id: string; name: string; paymentMethod: string; currency: string; startingBalance: number; cardId?: string }[]) =>
  migrateFinancials({
    ...JSON.parse(JSON.stringify(DEFAULT_DATA)), lbpRate: 89_500, lbpRateLog: [{ from: "2026-01-01", value: 89_500 }],
    assets: [{ id: "a1", name: "Car", value: 1000, currency: "USD", createdAt: "2026-12-01T09:00:00.000Z", updatedAt: "2026-12-01T09:00:00.000Z" }],
    trackedBalances: balances.map((b) => ({ ...b, startingDate: "2026-12-01" })),
  }) as LocalFinancials;

describe("a cash balance below zero", () => {
  it("isn't counted as owed: it leaves the liabilities and the totals, and is listed for a recount", () => {
    now();
    const x = computeDashboard(account([{ id: "b1", name: "Cash", paymentMethod: "cash", currency: "USD", startingBalance: -200 }]));
    expect(x.netWorth.breakdown.liabilities).toEqual([]);
    expect(x.netWorth.liabilities).toBe(0);
    expect(x.netWorth.total).toBe(1000);
    expect(x.netWorth.breakdown.recount.map((i) => [i.name, i.native, i.currency])).toEqual([["Cash", -200, "USD"]]);
  });

  it("a card balance below zero is still owed", () => {
    now();
    const x = computeDashboard(account([{ id: "b2", name: "Visa", paymentMethod: "card", cardId: "c1", currency: "USD", startingBalance: -300 }]));
    expect(x.netWorth.liabilities).toBe(300);
    expect(x.netWorth.breakdown.recount).toEqual([]);
  });

  it("cash above zero is an asset, as before", () => {
    now();
    const x = computeDashboard(account([{ id: "b1", name: "Cash", paymentMethod: "cash", currency: "USD", startingBalance: 50 }]));
    expect(x.netWorth.assets).toBe(1050);
    expect(x.netWorth.breakdown.recount).toEqual([]);
  });

  it("the card says it's worth a recount, in the balance's own currency", () => {
    now();
    const x = computeDashboard(account([{ id: "b1", name: "Cash LBP", paymentMethod: "cash", currency: "LBP", startingBalance: -1_790_000 }]));
    render(<ThemeProvider><NetWorthHead netWorth={x.netWorth}><span /></NetWorthHead></ThemeProvider>);
    expect(screen.getByText("Cash LBP is below zero (-L£1,790,000), which cash can't be, so net worth leaves it out. Worth a recount in Balance Check.")).toBeTruthy();
  });
});
