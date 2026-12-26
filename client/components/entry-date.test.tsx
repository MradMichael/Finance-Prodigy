// Log an entry says when it isn't dated today (docs/plans/audit-small-problems.md, 3). The date is kept after "+ Add entry",
// for several entries from one day, so the next entry could land on that day, or in an earlier cycle, with nothing said.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import InputPanel from "./InputPanel";
import { computeDashboard } from "../lib/computeDashboard";
import { DEFAULT_DATA, type LocalFinancials } from "../lib/localData";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 11, 26, 12, 0)); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

function panel(over: Partial<LocalFinancials> = {}) {
  const d = { ...DEFAULT_DATA, income: 3000, cycleStartDay: 26, ...over } as LocalFinancials;
  const onChange = vi.fn();
  render(<InputPanel financials={d} dashData={computeDashboard(d)} onChange={onChange} onEdit={vi.fn()} onPay={vi.fn()} />);
  return onChange;
}
/** The date typed as a person types it: over the day, then over the month. */
function date(day: string, month = "12") {
  const [d, m] = [...document.getElementById("tx-date")!.parentElement!.querySelectorAll<HTMLInputElement>('input[inputmode="numeric"]')];
  fireEvent.change(d, { target: { value: day } });
  fireEvent.change(m, { target: { value: month } });
}
const note = () => document.getElementById("tx-date-note");
function log(amount = "5") {
  fireEvent.change(document.getElementById("tx-amount")!, { target: { value: amount } });
  fireEvent.change(document.getElementById("tx-desc")!, { target: { value: "Bakery" } });
  fireEvent.click(screen.getByRole("button", { name: "+ Add entry" }));
}
const savedDate = (onChange: ReturnType<typeof vi.fn>) => (onChange.mock.calls.at(-1)![0] as LocalFinancials).transactions[0].date;

it("an entry dated today says nothing", () => {
  panel();
  expect(note()).toBeNull();
  log();
  expect(screen.getByText(/Logged Bakery, \$5\.00\.$/)).toBeTruthy();
});

it("a kept date in an earlier cycle is said, before and after saving, and Use today puts it back", () => {
  const onChange = panel();
  date("22");
  expect(note()!.textContent).toContain("This entry is dated 22/12/2026, in an earlier cycle.");
  log();
  expect(savedDate(onChange)).toBe("2026-12-22");
  expect(screen.getByText(/Logged Bakery, \$5\.00, on 22\/12\/2026\./)).toBeTruthy();
  expect(note()!.textContent).toContain("This entry is dated 22/12/2026"); // still there for the next one
  fireEvent.click(screen.getByRole("button", { name: "Use today" }));
  expect(note()).toBeNull();
  log("7");
  expect(savedDate(onChange)).toBe("2026-12-26");
});

it("another day of this cycle is said without naming a cycle", () => {
  panel({ cycleStartDay: 1 });
  date("22");
  expect(note()!.textContent).toContain("This entry is dated 22/12/2026, not today.");
});

it("with the payday on the 1st, an earlier one is a month", () => {
  panel({ cycleStartDay: 1 });
  date("22", "11");
  expect(note()!.textContent).toContain("This entry is dated 22/11/2026, in an earlier month.");
});

it("a payment split across two currencies says it too", () => {
  panel();
  fireEvent.click(screen.getByRole("button", { name: "Split across USD and LBP?" }));
  date("22");
  expect(note()!.textContent).toContain("22/12/2026");
});
