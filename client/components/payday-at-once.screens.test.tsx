// A new account's first payday (owner, 2026-12-19: "Apply at once"): with nothing logged before the period in force,
// Setup's confirm says the new payday applies at once and names the dates the period then runs.
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import SetupScreen from "./screens/SetupScreen";
import { computeDashboard } from "../lib/computeDashboard";
import { DEFAULT_DATA, PAYDAY_LOG_FROM_START, type LocalFinancials, type StoredTransaction } from "../lib/localData";
import { asCycleKey } from "../lib/period";

vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
const ROUTER = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn(), back: vi.fn(), forward: vi.fn() };

afterEach(() => { vi.useRealTimers(); cleanup(); });
const at = (d: Date) => vi.useFakeTimers({ now: d, toFake: ["Date"] });

const row = (id: string, date: string): StoredTransaction => ({ id, amount: 10, currency: "USD", bucket: "WANTS", description: id, date, paymentMethod: "cash" } as StoredTransaction);
const fresh = (transactions: StoredTransaction[]) => ({ ...DEFAULT_DATA, income: 3200, transactions }) as LocalFinancials;
function renderSetup(data: LocalFinancials) {
  const onChange = vi.fn();
  render(<SetupScreen financials={data} dashData={computeDashboard(data)} onChange={onChange} />);
  return onChange;
}
const field = () => screen.getByLabelText(/Payday \(day of month\)/i) as HTMLInputElement;
const box = () => screen.getByText(/Move payday to the 26th\?/).parentElement!;

describe("Setup: a new account's first payday", () => {
  it("nothing logged before this month: the confirm says it applies at once, and saving starts this cycle on 26 Nov", () => {
    at(new Date(2026, 11, 14, 12));
    const onChange = renderSetup(fresh([row("a", "2026-12-03")]));
    fireEvent.change(field(), { target: { value: "26" } });
    expect(box().textContent).toMatch(/It applies at once: this cycle runs 26 Nov – 25 Dec\. Nothing is logged before it, so no entry moves\./);
    fireEvent.click(screen.getByRole("button", { name: "Move payday" }));
    const saved = onChange.mock.calls.at(-1)![0] as LocalFinancials;
    expect(saved.paydayLog).toEqual([{ fromKey: PAYDAY_LOG_FROM_START, day: 1 }, { fromKey: asCycleKey("2026-11"), day: 26 }]);
    expect(saved.cycleStartDay).toBe(26);
  });

  it("an entry before this month: the change waits for the next period, as before", () => {
    at(new Date(2026, 11, 14, 12));
    renderSetup(fresh([row("old", "2026-11-20"), row("a", "2026-12-03")]));
    fireEvent.change(field(), { target: { value: "26" } });
    expect(box().textContent).not.toMatch(/applies at once/);
    expect(box().textContent).toMatch(/It applies from/);
  });
});
