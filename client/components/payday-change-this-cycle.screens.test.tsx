// Payday change in the cycle you're in (owner, 2026-12-14; docs/plans/payday-change-this-cycle.md): Setup's confirm
// also offers "From this cycle" when the new day can start the cycle in force, with the dates both cycles then run.
// While the cycle before is closed it says to reopen it instead. "Move payday" keeps today's rule. Wording is drafted
// for the owner's word (the PR lists it).
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import SetupScreen from "./screens/SetupScreen";
import { computeDashboard } from "../lib/computeDashboard";
import { DEFAULT_DATA, PAYDAY_LOG_FROM_START, type LocalFinancials, type PeriodClose } from "../lib/localData";
import { asCycleKey } from "../lib/period";

vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
const ROUTER = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn(), back: vi.fn(), forward: vi.fn() };

afterEach(() => { vi.useRealTimers(); cleanup(); });
const at = (d: Date) => vi.useFakeTimers({ now: d, toFake: ["Date"] });

const log27 = [{ fromKey: PAYDAY_LOG_FROM_START, day: 27 }];
const base = (over: Partial<LocalFinancials> = {}) =>
  ({ ...DEFAULT_DATA, income: 3200, cycleStartDay: 27, paydayLog: log27, transactions: [], ...over }) as LocalFinancials;
function renderSetup(data: LocalFinancials) {
  const onChange = vi.fn();
  render(<SetupScreen financials={data} dashData={computeDashboard(data)} onChange={onChange} />);
  return onChange;
}
const field = () => screen.getByLabelText(/Payday \(day of month\)/i) as HTMLInputElement;
const box = () => screen.getByText(/Move payday to the 26th\?/).parentElement!;

describe("Setup: a payday change from this cycle", () => {
  it("offers it with both cycles' dates, and saving starts this cycle on 26 Nov", () => {
    at(new Date(2026, 11, 15, 12));
    const onChange = renderSetup(base());
    fireEvent.change(field(), { target: { value: "26" } });
    expect(box().textContent).toMatch(/from 26\/12\/2026/);
    expect(box().textContent).toMatch(/Or start this cycle on 26\/11\/2026: it then runs 26 Nov – 25 Dec, and the cycle before runs 27 Oct – 25 Nov\./);
    fireEvent.click(screen.getByRole("button", { name: "From this cycle" }));
    const saved = onChange.mock.calls.at(-1)![0] as LocalFinancials;
    expect(saved.paydayLog).toEqual([...log27, { fromKey: asCycleKey("2026-11"), day: 26 }]);
    expect(saved.cycleStartDay).toBe(26);
  });

  it("'Move payday' still applies from the next cycle", () => {
    at(new Date(2026, 11, 15, 12));
    const onChange = renderSetup(base());
    fireEvent.change(field(), { target: { value: "26" } });
    fireEvent.click(screen.getByRole("button", { name: "Move payday" }));
    const saved = onChange.mock.calls.at(-1)![0] as LocalFinancials;
    expect(saved.paydayLog).toEqual([...log27, { fromKey: asCycleKey("2026-12"), day: 26 }]);
  });

  it("not offered when the new day would move today into the next cycle", () => {
    at(new Date(2026, 11, 15, 12));
    renderSetup(base());
    fireEvent.change(field(), { target: { value: "10" } });
    expect(screen.queryByRole("button", { name: "From this cycle" })).toBeNull();
    expect(screen.queryByText(/Or start this cycle/)).toBeNull();
  });

  it("while the cycle before is closed, says to reopen it and offers no button", () => {
    at(new Date(2026, 11, 15, 12));
    const close = { id: "c1", cycleKey: asCycleKey("2026-10"), startDayAtClose: 27, rangeStart: "2026-10-27", rangeEnd: "2026-11-26", closedAt: "2026-11-27T08:00:00.000Z", accounts: [] } as unknown as PeriodClose;
    renderSetup(base({ periodCloses: [close] }));
    fireEvent.change(field(), { target: { value: "26" } });
    expect(box().textContent).toMatch(/27 Oct – 26 Nov is closed\. Reopen it first to start this cycle on 26\/11\/2026\./);
    expect(screen.queryByRole("button", { name: "From this cycle" })).toBeNull();
  });
});
