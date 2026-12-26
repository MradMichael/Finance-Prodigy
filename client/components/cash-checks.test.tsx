// Cash counted once, and cash below zero said (docs/plans/audit-small-problems.md, 2).
import { it, expect, vi, beforeEach, afterEach, describe } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import BalanceCheckScreen from "./screens/BalanceCheckScreen";
import { computeDashboard } from "../lib/computeDashboard";
import { DEFAULT_DATA, type LocalFinancials, type StoredTransaction, type TrackedBalance } from "../lib/localData";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 11, 26, 12, 0)); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const LIRA = "Lira you have now (L£)";
const pool = (id: string, name: string, over: Partial<TrackedBalance> = {}): TrackedBalance =>
  ({ id, name, paymentMethod: "cash", currency: "USD", startingBalance: 388, startingDate: "2026-11-01", ...over });
const liraCash = pool("l", "Cash LBP", { currency: "LBP", startingBalance: 8_950_000 });
const base = (trackedBalances: TrackedBalance[], transactions: StoredTransaction[] = []) =>
  ({ ...DEFAULT_DATA, income: 3000, lbpRate: 89_500, trackedBalances, transactions }) as LocalFinancials;
const show = (d: LocalFinancials) => render(<BalanceCheckScreen financials={d} dashData={computeDashboard(d)} onChange={vi.fn()} />);
const openClose = () => { fireEvent.click(screen.getByRole("button", { name: /^Close Nov 2026$/ })); return within(screen.getByRole("dialog")); };

describe("the lira box on a dollar cash balance", () => {
  it("isn't offered when lira cash has a balance of its own, which already counts it", () => {
    show(base([pool("c", "Cash"), liraCash]));
    expect(screen.queryByPlaceholderText(LIRA)).toBeNull();
    expect(openClose().queryByPlaceholderText(LIRA)).toBeNull();
  });

  it("is still offered when the lira balance is a card's", () => {
    show(base([pool("c", "Cash"), { ...liraCash, name: "Lira card", paymentMethod: "card", cardId: "x" }]));
    expect(screen.getAllByPlaceholderText(LIRA)).toHaveLength(1);
    expect(openClose().getAllByPlaceholderText(LIRA)).toHaveLength(1);
  });
});

describe("cash below zero in Needs attention", () => {
  const rent = { id: "r", amount: 500, currency: "USD", bucket: "NEEDS", description: "Rent", date: "2026-12-01", paymentMethod: "cash", createdAt: "2026-12-01T09:00:00.000Z" } as StoredTransaction;
  const about = (d: LocalFinancials) => computeDashboard(d).alerts.filter((a) => a.screen === "balancecheck");

  it("says so once, and opens Balance Check", () => {
    expect(about(base([pool("c", "Cash")], [rent]))).toEqual([
      { id: "below-zero-c", severity: "warning", message: "Cash is below zero, so it's worth a recount", screen: "balancecheck" },
    ]);
  });

  it("takes the place of the same balance's \"doesn't match\" line", () => {
    const checked = pool("c", "Cash", { startingAt: "2026-11-01T09:00:00.000Z", actualBalance: 388, actualBalanceDate: "2026-11-01T09:00:00.000Z", expectedAtCheckUSD: 420 });
    expect(about(base([checked])).map((a) => a.id)).toEqual(["balance-c"]); // the premise
    expect(about(base([checked], [rent])).map((a) => a.id)).toEqual(["below-zero-c"]);
  });

  it("cash above zero, and a card below zero, raise nothing", () => {
    expect(about(base([pool("c", "Cash")]))).toEqual([]);
    expect(about(base([pool("v", "Visa", { paymentMethod: "card", cardId: "v", startingBalance: -50 })]))).toEqual([]);
  });
});
