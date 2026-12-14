// TODO 171, A, PR 3 (A2; built on the reading approved 2026-12-12): where the early salary is said and undone.
// - The entry form: an Income entry that looks like the salary, dated 1 to 14 days before payday, with "Salary paid
//   into" set, offers "My salary came early": it records the day for the period the salary starts and saves no entry
//   (the salary is never an entry: saving it as Income counts it twice).
// - Setup, under "Salary paid into": the early salary that's counted, with "Not early" to take it off.
// Wording is drafted for the owner's word (the PR lists it).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import InputPanel from "./InputPanel";
import SetupScreen from "./screens/SetupScreen";
import { computeDashboard } from "../lib/computeDashboard";
import { DEFAULT_DATA, PAYDAY_LOG_FROM_START, type LocalFinancials, type TrackedBalance } from "../lib/localData";
import { asCycleKey } from "../lib/period";

vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
const ROUTER = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn(), back: vi.fn(), forward: vi.fn() };

beforeEach(() => { vi.useFakeTimers({ now: new Date(2026, 11, 24, 12, 0), toFake: ["Date"] }); });
afterEach(() => { vi.useRealTimers(); cleanup(); });

const visa: TrackedBalance = {
  id: "tb-visa", name: "Visa •••• 4821", paymentMethod: "card", cardId: "c1", startingBalance: 500,
  startingDate: "2026-11-01", startingAt: new Date(2026, 10, 1, 9).toISOString(), currency: "USD",
};
const base = (over: Partial<LocalFinancials> = {}) => ({
  ...DEFAULT_DATA, income: 3200, cycleStartDay: 27, paydayLog: [{ fromKey: PAYDAY_LOG_FROM_START, day: 27 }],
  trackedBalances: [visa], salaryIntoBalanceId: "tb-visa", ...over,
}) as LocalFinancials;
const DEC = asCycleKey("2026-12");
const EARLY = "My salary came early";

function panel(d: LocalFinancials) {
  const onChange = vi.fn();
  render(<InputPanel financials={d} dashData={computeDashboard(d)} onChange={onChange} onEdit={vi.fn()} onPay={vi.fn()} />);
  const tile = (name: string) => screen.getAllByRole("button").find((b) => b.textContent?.trim().endsWith(name) && b.textContent.length < 20)!;
  fireEvent.click(tile("Income"));
  return { onChange };
}
const typeAmount = (v: string) => fireEvent.change(document.getElementById("tx-amount") as HTMLInputElement, { target: { value: v } });

describe("A2: the entry form", () => {
  it("offers it for a salary-like Income entry 1 to 14 days before payday, and saves the day, not an entry", () => {
    const { onChange } = panel(base());
    typeAmount("3200");
    fireEvent.click(screen.getByRole("button", { name: EARLY }));
    const saved = onChange.mock.calls.at(-1)![0] as LocalFinancials;
    expect(saved.salaryArrivals).toEqual([{ key: DEC, day: "2026-12-24" }]);
    expect(saved.transactions ?? []).toHaveLength(0);
    expect(saved.settingsUpdatedAt?.earlySalary).toBeTruthy();
  });

  it("isn't offered for a small Income entry", () => {
    panel(base());
    typeAmount("500");
    expect(screen.queryByRole("button", { name: EARLY })).toBeNull();
  });

  it("is offered 11 days before payday (the owner's case, 2026-12-14)", () => {
    vi.setSystemTime(new Date(2026, 11, 16, 12, 0));
    panel(base());
    typeAmount("3200");
    expect(screen.getByRole("button", { name: EARLY })).toBeTruthy();
  });

  it("isn't offered more than 14 days before payday", () => {
    vi.setSystemTime(new Date(2026, 11, 12, 12, 0));
    panel(base());
    typeAmount("3200");
    expect(screen.queryByRole("button", { name: EARLY })).toBeNull();
  });

  it("isn't offered without a balance the salary is paid into", () => {
    panel(base({ salaryIntoBalanceId: undefined }));
    typeAmount("3200");
    expect(screen.queryByRole("button", { name: EARLY })).toBeNull();
  });
});

describe("A2: Setup", () => {
  it("says the early salary that's counted, and Not early takes it off", () => {
    const onChange = vi.fn();
    const d = base({ salaryArrivals: [{ key: DEC, day: "2026-12-22" }] });
    render(<SetupScreen financials={d} dashData={computeDashboard(d)} onChange={onChange} />);
    expect(screen.getByText(/Your salary came early, on 22\/12\/2026/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Not early" }));
    expect((onChange.mock.calls.at(-1)![0] as LocalFinancials).salaryArrivals).toEqual([]);
  });

  it("says nothing without one", () => {
    const d = base();
    render(<SetupScreen financials={d} dashData={computeDashboard(d)} onChange={vi.fn()} />);
    expect(screen.queryByText(/Your salary came early/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Not early" })).toBeNull();
  });
});
