// Home names a currency with no rate that leaves an entry out of this period's totals; with none, nothing shows.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import FinancialDashboard from "./FinancialDashboard";
import { computeDashboard } from "../lib/computeDashboard";
import { DEFAULT_DATA, type LocalFinancials, type StoredTransaction } from "../lib/localData";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn(), back: vi.fn(), forward: vi.fn() }) }));

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-15T12:00:00")); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const tx = (id: string, amount: number, currency: string, date: string): StoredTransaction => ({ id, amount, currency, bucket: "WANTS", description: id, date, paymentMethod: "cash" } as StoredTransaction);
const acct = (transactions: StoredTransaction[]) =>
  ({ ...DEFAULT_DATA, userName: "Quartz Nine", income: 3000, cycleStartDay: 1, rates: { EUR: { live: 0.95, log: [{ from: "2026-12-10", value: 0.9 }] } }, transactions }) as unknown as LocalFinancials;
const show = (d: LocalFinancials) => render(<FinancialDashboard data={computeDashboard(d)} financials={d} />);

it("an entry in a currency with no rate on its day: Home says which currency", () => {
  show(acct([tx("a", 100, "EUR", "2026-12-05"), tx("b", 20, "USD", "2026-12-06")]));
  expect(screen.getByTestId("rates-left-out").textContent).toBe("Some EUR amounts aren't counted this period, because EUR had no rate on their day. You can set one on the Currency screen.");
});

it("every entry has a rate: no line", () => {
  show(acct([tx("a", 100, "EUR", "2026-12-12"), tx("b", 20, "USD", "2026-12-06")]));
  expect(screen.queryByTestId("rates-left-out")).toBeNull();
});
