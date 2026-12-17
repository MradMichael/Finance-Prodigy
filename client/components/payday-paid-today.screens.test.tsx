// "I got paid today" in Setup (owner, 2026-12-17; docs/plans/payday-paid-today.md): a button under the payday field
// opens a confirm with the dates both cycles then run; saving starts today's month's cycle today. On the day a cycle
// already starts it says so instead; while the cycle before is closed the confirm says to reopen it. Wording is
// drafted for the owner's word (the PR lists it).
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

const log26 = [{ fromKey: PAYDAY_LOG_FROM_START, day: 26 }];
const base = (over: Partial<LocalFinancials> = {}) =>
  ({ ...DEFAULT_DATA, income: 3200, cycleStartDay: 26, paydayLog: log26, transactions: [], ...over }) as LocalFinancials;
function renderSetup(data: LocalFinancials) {
  const onChange = vi.fn();
  render(<SetupScreen financials={data} dashData={computeDashboard(data)} onChange={onChange} />);
  return onChange;
}

describe("Setup: I got paid today", () => {
  it("paid early: the confirm gives both cycles' dates, and saving starts a cycle today", () => {
    at(new Date(2027, 0, 24, 12));
    const onChange = renderSetup(base());
    fireEvent.click(screen.getByRole("button", { name: "I got paid today" }));
    expect(screen.getByText(/Start a new cycle today/).textContent)
      .toBe("Start a new cycle today, 24/01/2027? It runs 24 Jan – 23 Feb, and the cycle before runs 26 Dec – 23 Jan.");
    fireEvent.click(screen.getByRole("button", { name: "Start it" }));
    const saved = onChange.mock.calls.at(-1)![0] as LocalFinancials;
    expect(saved.paydayLog).toEqual([...log26, { fromKey: asCycleKey("2027-01"), day: 24 }]);
    expect(saved.cycleStartDay).toBe(24);
  });

  it("Cancel closes the confirm and saves nothing", () => {
    at(new Date(2027, 0, 24, 12));
    const onChange = renderSetup(base());
    fireEvent.click(screen.getByRole("button", { name: "I got paid today" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByText(/Start a new cycle today/)).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("on the day a cycle starts, says so and offers no button", () => {
    at(new Date(2027, 0, 26, 12));
    renderSetup(base());
    expect(screen.getByText("Your cycle already starts today.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "I got paid today" })).toBeNull();
  });

  it("calendar months (payday 1): no button and no line", () => {
    at(new Date(2027, 0, 24, 12));
    renderSetup(base({ cycleStartDay: 1, paydayLog: [{ fromKey: PAYDAY_LOG_FROM_START, day: 1 }] }));
    expect(screen.queryByRole("button", { name: "I got paid today" })).toBeNull();
    expect(screen.queryByText("Your cycle already starts today.")).toBeNull();
  });

  it("while the cycle before is closed, the confirm says to reopen it and offers no Start", () => {
    at(new Date(2027, 0, 28, 12));
    const close = { id: "c1", cycleKey: asCycleKey("2026-12"), startDayAtClose: 26, rangeStart: "2026-12-26", rangeEnd: "2027-01-25", closedAt: "2027-01-27T08:00:00.000Z", accounts: [] } as unknown as PeriodClose;
    renderSetup(base({ periodCloses: [close] }));
    fireEvent.click(screen.getByRole("button", { name: "I got paid today" }));
    expect(screen.getByText(/is closed/).textContent).toBe("26 Dec – 25 Jan is closed. Reopen it first to start a cycle today.");
    expect(screen.queryByRole("button", { name: "Start it" })).toBeNull();
  });
});
