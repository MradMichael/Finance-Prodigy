// A payday change still waiting can start the cycle you're in instead (docs/plans/four-from-the-list.md, 3). Its day is
// already in the payday field, so typing it opened no confirm and "From this cycle" couldn't be reached.
//
// Perturbations (each turns a test here red): saving on the first tap; leaving the waiting entry in the log; offering it
// after "I got paid today, back to the 26th"; offering the button while the cycle before is closed.
import { it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import SetupScreen from "./screens/SetupScreen";
import { computeDashboard } from "../lib/computeDashboard";
import { DEFAULT_DATA, PAYDAY_LOG_FROM_START, changePaydayPatch, paidTodayPatch, waitingPaydayHere, type LocalFinancials, type PeriodClose, type StoredTransaction } from "../lib/localData";
import { asCycleKey } from "../lib/period";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn(), back: vi.fn(), forward: vi.fn() }) }));
afterEach(() => { vi.useRealTimers(); cleanup(); });
const at = (d: Date) => { vi.useFakeTimers({ now: d, toFake: ["Date"] }); return d; };

const log27 = [{ fromKey: PAYDAY_LOG_FROM_START, day: 27 }];
const base = (over: Partial<LocalFinancials> = {}) =>
  ({ ...DEFAULT_DATA, income: 3200, cycleStartDay: 27, paydayLog: log27, transactions: [], ...over }) as LocalFinancials;
/** The 27th moved to the 26th on 15 Dec, waiting for 26 Dec. */
const waiting = (over: Partial<LocalFinancials> = {}) => base({ cycleStartDay: 26, paydayLog: [...log27, { fromKey: asCycleKey("2026-12"), day: 26 }], ...over });
function renderSetup(data: LocalFinancials) {
  const onChange = vi.fn();
  render(<SetupScreen financials={data} dashData={computeDashboard(data)} onChange={onChange} />);
  return onChange;
}
const OFFER = "Start it from this cycle instead";
const DATES = "Start this cycle on 26/11/2026: it then runs 26 Nov – 25 Dec, and the cycle before runs 27 Oct – 25 Nov.";

it("shows both cycles' dates first, and only From this cycle saves", () => {
  const now = at(new Date(2026, 11, 15, 12));
  const data = waiting();
  expect({ ...base(), ...changePaydayPatch(base(), 26, now) }.paydayLog).toEqual(data.paydayLog); // premise: what Move payday saves
  const onChange = renderSetup(data);
  expect(screen.getByText(/Your payday moves to the 26th on 26\/12\/2026/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: OFFER }));
  expect(screen.getByText(DATES)).toBeTruthy();
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "From this cycle" }));
  const saved = onChange.mock.calls.at(-1)![0] as LocalFinancials;
  expect(saved.paydayLog).toEqual([...log27, { fromKey: asCycleKey("2026-11"), day: 26 }]);
  expect(saved.cycleStartDay).toBe(26);
});

it("Cancel closes it and saves nothing", () => {
  at(new Date(2026, 11, 15, 12));
  const onChange = renderSetup(waiting());
  fireEvent.click(screen.getByRole("button", { name: OFFER }));
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByText(DATES)).toBeNull();
  expect(screen.getByRole("button", { name: OFFER })).toBeTruthy();
  expect(onChange).not.toHaveBeenCalled();
});

it("says how many entries move into this cycle", () => {
  at(new Date(2026, 11, 15, 12));
  const t = { id: "t1", amount: 5, currency: "USD", bucket: "WANTS", description: "Bakery", date: "2026-11-26", paymentMethod: "cash" } as StoredTransaction;
  renderSetup(waiting({ transactions: [t] }));
  fireEvent.click(screen.getByRole("button", { name: OFFER }));
  expect(screen.getByText("1 entry already logged moves into this cycle.")).toBeTruthy();
});

it("while the cycle before is closed, says to reopen it and offers no button", () => {
  at(new Date(2026, 11, 15, 12));
  const close = { id: "c1", cycleKey: asCycleKey("2026-10"), startDayAtClose: 27, rangeStart: "2026-10-27", rangeEnd: "2026-11-26", closedAt: "2026-11-27T08:00:00.000Z", accounts: [] } as unknown as PeriodClose;
  renderSetup(waiting({ periodCloses: [close] }));
  fireEvent.click(screen.getByRole("button", { name: OFFER }));
  expect(screen.getByText(/27 Oct – 26 Nov is closed\. Reopen it first to start this cycle on 26\/11\/2026\./)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "From this cycle" })).toBeNull();
});

it("not offered with nothing waiting, or when the new day would move today into the next cycle", () => {
  const now = at(new Date(2026, 11, 15, 12));
  renderSetup(base());
  expect(screen.queryByRole("button", { name: OFFER })).toBeNull();
  expect(waitingPaydayHere({ ...base(), ...changePaydayPatch(base(), 10, now) }, now)).toBeNull();
});

it.each([
  ["the usual payday coming back", [{ fromKey: PAYDAY_LOG_FROM_START, day: 26 }]],
  ["a payday moved the month before", [...log27, { fromKey: asCycleKey("2026-11"), day: 26 }]],
])("not offered after I got paid today, back to the 26th, which would undo the day just picked: %s", (_name, paydayLog) => {
  const paid = at(new Date(2026, 11, 18, 12));
  const before = base({ cycleStartDay: 26, paydayLog });
  const data = { ...before, ...paidTodayPatch(before, paid, { oneOff: true })! } as LocalFinancials;
  at(new Date(2026, 11, 26, 12));
  renderSetup(data);
  expect(screen.getByText(/Your payday moves to the 26th on 26\/01\/2027/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: OFFER })).toBeNull();
});
