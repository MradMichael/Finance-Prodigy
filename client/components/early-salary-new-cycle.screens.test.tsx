// Setup's early-salary line can start the new cycle on the day the salary came (docs/plans/four-from-the-list.md, 4).
// "My salary came early" keeps the cycle as it is; this is for someone who wanted a new cycle.
//
// Perturbations (each turns a test here red): saving on the first tap; leaving the early salary in place; moving later
// paydays to the day picked; dropping a payday change still waiting; saving over a closed cycle.
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import SetupScreen from "./screens/SetupScreen";
import { computeDashboard } from "../lib/computeDashboard";
import {
  DEFAULT_DATA, PAYDAY_LOG_FROM_START, earlySalaryCycle, earlySalaryCyclePatch, isoLocalDay, paydayOf, salaryDayFor,
  type LocalFinancials, type PeriodClose, type StoredTransaction, type TrackedBalance,
} from "../lib/localData";
import { asCycleKey, cycleBounds, type PaydayEntry } from "../lib/period";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn(), back: vi.fn(), forward: vi.fn() }) }));
afterEach(() => { vi.useRealTimers(); cleanup(); });
const at = (d: Date) => { vi.useFakeTimers({ now: d, toFake: ["Date"] }); return d; };

const k = asCycleKey;
const log = (day: number, ...later: PaydayEntry[]): PaydayEntry[] => [{ fromKey: PAYDAY_LOG_FROM_START, day }, ...later];
const visa: TrackedBalance = {
  id: "tb-visa", name: "Visa •••• 4821", paymentMethod: "card", cardId: "c1", startingBalance: 500,
  startingDate: "2026-11-01", startingAt: new Date(2026, 10, 1, 9).toISOString(), currency: "USD",
};
/** Payday the 26th, and December's salary came on the 18th. */
const early = (over: Partial<LocalFinancials> = {}) => ({
  ...DEFAULT_DATA, income: 3200, cycleStartDay: 26, paydayLog: log(26), transactions: [],
  trackedBalances: [visa], salaryIntoBalanceId: "tb-visa", salaryArrivals: [{ key: k("2026-12"), day: "2026-12-18" }], ...over,
}) as LocalFinancials;
function renderSetup(data: LocalFinancials) {
  const onChange = vi.fn();
  render(<SetupScreen financials={data} dashData={computeDashboard(data)} onChange={onChange} />);
  return onChange;
}
const OFFER = "Start the new cycle that day";
const button = (name: string) => screen.queryByRole("button", { name });
const range = (d: LocalFinancials, key: string) => {
  const b = cycleBounds(k(key), paydayOf(d));
  return [isoLocalDay(b.start), isoLocalDay(new Date(b.end.getTime() - 1))];
};
const patched = (d: LocalFinancials, now: Date) => ({ ...d, ...earlySalaryCyclePatch(d, now)! }) as LocalFinancials;

describe("Setup", () => {
  it("shows both cycles' dates first, and only Start it saves", () => {
    at(new Date(2026, 11, 20, 12));
    const onChange = renderSetup(early());
    fireEvent.click(button(OFFER)!);
    expect(screen.getByText("Start the new cycle on 18/12/2026?")).toBeTruthy();
    expect(screen.getByText("It then runs 18 Dec – 25 Jan, and the cycle before runs 26 Nov – 17 Dec. Later paydays stay as they are.")).toBeTruthy();
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(button("Start it")!);
    const saved = onChange.mock.calls.at(-1)![0] as LocalFinancials;
    expect(saved.paydayLog).toEqual(log(26, { fromKey: k("2026-12"), day: 18 }, { fromKey: k("2027-01"), day: 26 }));
    expect(saved.salaryArrivals).toEqual([]);
    expect(saved.cycleStartDay).toBe(26);
    expect(saved.settingsUpdatedAt?.payday).toBeTruthy();
    expect(saved.settingsUpdatedAt?.earlySalary).toBeTruthy();
  });

  it("Cancel saves nothing", () => {
    at(new Date(2026, 11, 20, 12));
    const onChange = renderSetup(early());
    fireEvent.click(button(OFFER)!);
    fireEvent.click(button("Cancel")!);
    expect(button("Start it")).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("says how many entries move into it", () => {
    at(new Date(2026, 11, 20, 12));
    const t = (id: string, date: string) => ({ id, amount: 5, currency: "USD", bucket: "WANTS", description: id, date, paymentMethod: "cash" }) as StoredTransaction;
    renderSetup(early({ transactions: [t("a", "2026-12-17"), t("b", "2026-12-18"), t("c", "2026-12-19")] }));
    fireEvent.click(button(OFFER)!);
    expect(screen.getByText("2 entries already logged move into it.")).toBeTruthy();
  });

  it("while the cycle before is closed, says to reopen it and offers no Start it", () => {
    at(new Date(2026, 11, 28, 12));
    const close = { id: "c1", cycleKey: k("2026-11"), startDayAtClose: 26, rangeStart: "2026-11-26", rangeEnd: "2026-12-25", closedAt: "2026-12-26T08:00:00.000Z", accounts: [] } as unknown as PeriodClose;
    renderSetup(early({ periodCloses: [close] }));
    fireEvent.click(button(OFFER)!);
    expect(screen.getByText("26 Nov – 25 Dec is closed. Reopen it first to start the new cycle on 18/12/2026.")).toBeTruthy();
    expect(button("Start it")).toBeNull();
  });

  it("no early salary: nothing offered", () => {
    at(new Date(2026, 11, 20, 12));
    renderSetup(early({ salaryArrivals: [] }));
    expect(button(OFFER)).toBeNull();
  });
});

describe("the cycles it leaves", () => {
  it("the salary stays in the balance from the same day, and what's expected there doesn't change", () => {
    const now = at(new Date(2026, 11, 20, 12));
    const before = early(), after = patched(before, now);
    expect(salaryDayFor(before, k("2026-12"))).toBe("2026-12-18");
    expect(salaryDayFor(after, k("2026-12"))).toBe("2026-12-18");
    expect(computeDashboard(after).balanceChecks[0].expected).toBe(computeDashboard(before).balanceChecks[0].expected);
  });

  it("still offered in the first days after payday, with the same result", () => {
    const now = at(new Date(2026, 11, 28, 12));
    const after = patched(early(), now);
    expect([range(after, "2026-11"), range(after, "2026-12"), range(after, "2027-01")]).toEqual([["2026-11-26", "2026-12-17"], ["2026-12-18", "2027-01-25"], ["2027-01-26", "2027-02-25"]]);
  });

  it("a payday change still waiting is kept: the 27th moves to the 26th from January", () => {
    const now = at(new Date(2026, 11, 20, 12));
    const after = patched(early({ paydayLog: log(27, { fromKey: k("2026-12"), day: 26 }) }), now);
    expect(after.paydayLog).toEqual(log(27, { fromKey: k("2026-12"), day: 18 }, { fromKey: k("2027-01"), day: 26 }));
  });

  it("payday the 5th, salary on 28 Dec: January's cycle starts in December", () => {
    const now = at(new Date(2026, 11, 29, 12));
    const after = patched(early({ cycleStartDay: 5, paydayLog: log(5), salaryArrivals: [{ key: k("2027-01"), day: "2026-12-28" }] }), now);
    expect([range(after, "2026-12"), range(after, "2027-01"), range(after, "2027-02")]).toEqual([["2026-12-05", "2026-12-27"], ["2026-12-28", "2027-02-04"], ["2027-02-05", "2027-03-04"]]);
  });

  it("calendar months have no payday to move", () => {
    const now = at(new Date(2026, 11, 29, 12));
    expect(earlySalaryCycle(early({ cycleStartDay: 1, paydayLog: log(1), salaryArrivals: [{ key: k("2027-01"), day: "2026-12-28" }] }), now)).toBeNull();
  });
});
