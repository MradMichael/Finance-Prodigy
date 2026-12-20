// "My salary came early" in Setup (owner, 2026-12-20: "Fix 4, then storage"; docs/plans/payday-gaps.md, fix 4): under the
// payday field, while the next payday is 1 to 14 days away. It saves the same early salary as Add entry; the cycle stays.
import { it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import SetupScreen from "./screens/SetupScreen";
import { computeDashboard } from "../lib/computeDashboard";
import { DEFAULT_DATA, PAYDAY_LOG_FROM_START, type LocalFinancials } from "../lib/localData";
import { asCycleKey } from "../lib/period";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn(), back: vi.fn(), forward: vi.fn() }) }));
afterEach(() => { vi.useRealTimers(); cleanup(); });
const at = (d: Date) => vi.useFakeTimers({ now: d, toFake: ["Date"] });
const log26 = [{ fromKey: PAYDAY_LOG_FROM_START, day: 26 }];
const base = (over: Partial<LocalFinancials> = {}) =>
  ({ ...DEFAULT_DATA, income: 2000, cycleStartDay: 26, paydayLog: log26, transactions: [],
     trackedBalances: [{ id: "b1", name: "Bank", balance: 500 }], salaryIntoBalanceId: "b1", ...over }) as LocalFinancials;
function renderSetup(data: LocalFinancials) {
  const onChange = vi.fn();
  render(<SetupScreen financials={data} dashData={computeDashboard(data)} onChange={onChange} />);
  return onChange;
}

it("15 Dec: the button and its line; the day picker saves the early salary and leaves the payday as it is", () => {
  at(new Date(2026, 11, 15, 12));
  const onChange = renderSetup(base());
  expect(screen.getByText("Your cycle stays as it is; the money shows from that day.")).toBeTruthy();
  expect(screen.getByText("Your new cycle starts that day.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "My salary came early" }));
  const picker = screen.getByLabelText("Came on") as HTMLInputElement;
  expect([picker.value, picker.min, picker.max]).toEqual(["2026-12-15", "2026-12-12", "2026-12-15"]);
  fireEvent.change(picker, { target: { value: "2026-12-13" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  const saved = onChange.mock.calls.at(-1)![0] as LocalFinancials;
  expect(saved.salaryArrivals).toEqual([{ key: asCycleKey("2026-12"), day: "2026-12-13" }]);
  expect(saved.paydayLog).toEqual(log26);
  expect(saved.cycleStartDay).toBe(26);
});

it("without Salary paid into: a line saying to set it, and no button", () => {
  at(new Date(2026, 11, 15, 12));
  renderSetup(base({ salaryIntoBalanceId: undefined }));
  expect(screen.queryByRole("button", { name: "My salary came early" })).toBeNull();
  expect(screen.getByText('Set "Salary paid into" above to log a salary that came early.')).toBeTruthy();
});

it("not offered 15 days before payday", () => {
  at(new Date(2026, 11, 11, 12));
  renderSetup(base());
  expect(screen.queryByRole("button", { name: "My salary came early" })).toBeNull();
});

it("once this payday's early salary is saved, the button gives way to the Not early line", () => {
  at(new Date(2026, 11, 15, 12));
  renderSetup(base({ salaryArrivals: [{ key: asCycleKey("2026-12"), day: "2026-12-14" }] }));
  expect(screen.queryByRole("button", { name: "My salary came early" })).toBeNull();
  expect(screen.getByRole("button", { name: "Not early" })).toBeTruthy();
});
