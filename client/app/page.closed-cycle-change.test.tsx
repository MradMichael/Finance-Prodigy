// A change by hand in a cycle that's closed, on the real Home (docs/plans/hand-changes-closed-cycle.md): it's saved, and a
// notice says that the closed cycle's totals changed. Which changes count is tested in lib/closedCycleNotice.test.ts.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act, cleanup } from "@testing-library/react";
import type { LocalFinancials, StoredTransaction } from "../lib/localData";

const SESSION = { userId: "u1", email: "u1@example.invalid", name: "U One" };
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock("../lib/auth", () => ({ getSession: () => SESSION, hasValidSession: () => true, signOut: () => {} }));
let account: LocalFinancials;
let storeFails = false;
vi.mock("../lib/localData", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/localData")>();
  return { ...actual, loadData: vi.fn(async () => account), saveData: vi.fn(async (d: LocalFinancials) => { if (storeFails) throw new Error("full"); account = d; }) };
});
vi.mock("../lib/clashNotice", () => ({ takeUnseenClashes: vi.fn(async () => []) }));

import Home from "./page";
import { DEFAULT_DATA, planClose, type TrackedBalance } from "../lib/localData";
import { asCycleKey } from "../lib/period";

const entry = (id: string, description: string, date: string): StoredTransaction =>
  ({ id, amount: 15, currency: "USD", bucket: "WANTS", description, date, paymentMethod: "cash", createdAt: `${date}T09:00:00.000Z` }) as StoredTransaction;
const TB: TrackedBalance = { id: "tb1", name: "Cash", paymentMethod: "cash", currency: "USD", startingBalance: 100, startingDate: "2026-11-01" };
/** November closed; one entry in it, one in December. */
function fresh() {
  const d = {
    ...DEFAULT_DATA, income: 3000, syncChoice: { enabled: false, decidedAt: "2026-01-01T12:00:00.000Z" }, recurringModelNoticeSeen: true,
    trackedBalances: [TB], transactions: [entry("dec", "Cinema", "2026-12-05"), entry("nov", "Bistro", "2026-11-05")],
  } as LocalFinancials;
  account = { ...d, ...planClose(d, asCycleKey("2026-11"), [{ tb: TB, actual: 85, actualUSD: 85, expectedAtClose: 85 }], [], new Date())! };
}

beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true }); vi.setSystemTime(new Date("2026-12-09T10:00:00")); localStorage.clear(); storeFails = false; fresh(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const SAID = "That changed the totals of Nov 2026, a cycle you've closed.";
const said = () => screen.queryByText(SAID);
const row = (id: string) => account.transactions.find((t) => t.id === id)!;
/** Opens Home, then Transactions, then Edit entry on the nth entry of all months, newest first. */
async function editNth(n: number) {
  render(<Home />);
  await screen.findByRole("button", { name: "Setup" }, { timeout: 10000 });
  await pass(500);
  fireEvent.click(screen.getAllByRole("button", { name: /Transactions/ })[0]); await pass(350);
  fireEvent.change(screen.getByLabelText("Month"), { target: { value: "all" } }); await pass(100);
  fireEvent.click(screen.getAllByRole("button", { name: "Edit transaction" })[n]); await pass(50);
}
async function save(field: "amount" | "desc", value: string) {
  fireEvent.change(document.getElementById(`edit-tx-${field}`)!, { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: /^Save/ })); await pass(300);
}

it("an amount edited in a closed cycle is saved, and a notice says its totals changed until it's dismissed", { timeout: 30000 }, async () => {
  await editNth(1);
  await save("amount", "20");
  expect(row("nov").amount).toBe(20);
  expect(said()).not.toBeNull();
  await pass(10_000);
  expect(said()).not.toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  expect(said()).toBeNull();
});

it("only its description edited: nothing is said", { timeout: 30000 }, async () => {
  await editNth(1);
  await save("desc", "Lunch");
  expect(row("nov").description).toBe("Lunch");
  expect(said()).toBeNull();
});

it("an entry in the cycle you're in: nothing is said", { timeout: 30000 }, async () => {
  await editNth(0);
  await save("amount", "20");
  expect(row("dec").amount).toBe(20);
  expect(said()).toBeNull();
});

it("a change that couldn't be stored: nothing is said to have changed", { timeout: 30000 }, async () => {
  await editNth(1);
  storeFails = true;
  await save("amount", "20");
  expect(said()).toBeNull();
});

it("a new amount on a recurring bill from before payments were confirmed says so too", { timeout: 30000 }, async () => {
  account = { ...account, recurring: [{
    id: "r1", name: "Gym", emoji: "G", amount: 30, currency: "USD", frequency: "monthly", bucket: "WANTS", category: "fitness", paymentMethod: "cash",
    startDate: "2026-06-05", endDate: null, totalAmount: null, createdAt: "2026-06-01T09:00:00.000Z", confirmCutoverDate: "2026-12-01",
  } as LocalFinancials["recurring"][number]] };
  render(<Home />);
  await screen.findByRole("button", { name: "Setup" }, { timeout: 10000 });
  await pass(500);
  fireEvent.click(screen.getAllByRole("button", { name: /Recurring/ })[0]); await pass(350);
  fireEvent.click(screen.getByRole("button", { name: "Edit recurring payment" })); await pass(50);
  fireEvent.change(document.getElementById("edit-rec-amount")!, { target: { value: "45" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" })); await pass(300);
  expect(account.recurring[0].amount).toBe(45);
  expect(said()).not.toBeNull();
});
