// Deleted goals, debts, bills, trips and the rest are listed in Transactions' Recently deleted for 30 days
// (docs/plans/four-from-the-audit.md, 4), with the same two buttons a deleted entry has.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { useState } from "react";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import InputPanel from "../InputPanel";
import TransactionsScreen from "./TransactionsScreen";
import { computeDashboard } from "../../lib/computeDashboard";
import { deleteItem } from "../../lib/recentlyDeleted";
import { DEFAULT_DATA, type LocalFinancials } from "../../lib/localData";

beforeEach(() => { vi.useFakeTimers({ now: new Date(2026, 11, 10, 12, 0), toFake: ["Date"] }); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

const DATA = {
  ...DEFAULT_DATA, income: 3000,
  goals: [{ id: "g1", name: "Laptop", emoji: "💻", targetAmount: 1200, currentAmount: 300, openingAmount: 300, currency: "USD", targetDate: "2027-06-01", createdAt: "2026-10-01T09:00:00.000Z" }],
  moneyLent: [{ id: "l1", person: "Rami", amount: 200, currency: "USD", date: "2026-10-01", repayments: [] }],
} as unknown as LocalFinancials;
const KEPT = "You can put it back for 30 days: Transactions, Recently deleted.";

let latest: LocalFinancials;
function Transactions({ initial }: { initial: LocalFinancials }) {
  const [d, setD] = useState(initial);
  latest = d;
  return <TransactionsScreen financials={d} onChange={setD} onEdit={vi.fn()} />;
}
const open = () => fireEvent.click(screen.getByRole("button", { name: /Recently deleted/ }));
const list = () => screen.queryByRole("list", { name: "Deleted goals, debts, bills and more" });

it("a goal deleted in My Finances says it can be put back, and is", () => {
  const ask = vi.spyOn(window, "confirm").mockReturnValue(true);
  const onChange = vi.fn();
  render(<InputPanel financials={DATA} dashData={computeDashboard(DATA)} onChange={onChange} onEdit={vi.fn()} onPay={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: /Manage/ }));
  fireEvent.click(screen.getByRole("button", { name: /Goals/ }));
  fireEvent.click(screen.getByRole("button", { name: "Delete goal" }));
  expect(ask).toHaveBeenCalledWith(`Delete this goal? ${KEPT}`);
  const gone = onChange.mock.calls.at(-1)![0] as LocalFinancials;
  expect(gone.goals).toEqual([]);
  cleanup();

  render(<Transactions initial={gone} />);
  open();
  expect(within(list()!).getByText("Goal · deleted 10/12/2026")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Restore Laptop" }));
  expect(latest.goals.map((g) => [g.id, g.name, g.currentAmount])).toEqual([["g1", "Laptop", 300]]);
  expect(list()).toBeNull();
});

it("a loan goes by the person's name; Delete permanently asks first, then removes its details", () => {
  const ask = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValue(true);
  render(<Transactions initial={deleteItem(DATA, "moneyLent", "l1")} />);
  open();
  expect(within(list()!).getByText("Money you lent · deleted 10/12/2026")).toBeTruthy();
  const forget = () => fireEvent.click(screen.getByRole("button", { name: "Delete Rami permanently" }));
  forget();
  expect(ask).toHaveBeenCalledWith("Permanently delete Rami? Its details can't be recovered after this.");
  expect(list()).not.toBeNull();
  forget();
  expect(list()).toBeNull();
  expect(JSON.stringify(latest)).not.toContain("Rami");
});

it("none is listed after 30 days", () => {
  render(<Transactions initial={deleteItem(DATA, "goals", "g1", new Date(2026, 10, 9, 12, 0))} />);
  open();
  expect(list()).toBeNull();
});
