// The other screens in French and Arabic (docs/plans/arabic.md, part 4): as daily-screens.languages.test.tsx, no English is
// left and no place in a sentence is left unfilled.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, fireEvent, waitFor } from "@testing-library/react";
import { speak, t } from "../lib/words";
import { ACCOUNTS, AT } from "../lib/everyWord.fixture";
import { checkEach, checkEachAfter, everyText, pressWord } from "./everyWord.fixture";
import { computeDashboard } from "../lib/computeDashboard";
import type { LocalFinancials, StoredTransaction } from "../lib/localData";
import GoalsScreen from "./screens/GoalsScreen";
import DebtsScreen from "./screens/DebtsScreen";
import RecurringScreen from "./screens/RecurringScreen";
import LentScreen from "./screens/LentScreen";

beforeEach(() => { localStorage.clear(); vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(AT); });
afterEach(() => { speak("en", {}); cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

const FULL = ACCOUNTS[1][1];
const row = (id: string, amount: number, date: string, rest: Partial<StoredTransaction> = {}): StoredTransaction =>
  ({ id, amount, currency: "USD", bucket: "NEEDS", description: `#${id}`, date, paymentMethod: "cash", ...rest });
const change = (box: string, value: string) => fireEvent.change(document.querySelector(box)!, { target: { value } });

it.each(ACCOUNTS)("Goals: %s", (_, data) => {
  const draw = () => <GoalsScreen dashData={computeDashboard(data)} financials={data} onChange={vi.fn()} onEdit={vi.fn()} />;
  checkEach(draw);
});
it("Goals: paid this cycle, one payment being typed, and one just added", () => {
  const data = { ...FULL, transactions: [...FULL.transactions, row("20", 30, "2026-10-08", { bucket: "SAVINGS", goalId: "g1" }), row("21", 20, "2026-10-09", { bucket: "SAVINGS", goalId: "g1" })] } as LocalFinancials;
  const draw = () => <GoalsScreen dashData={computeDashboard(data)} financials={data} onChange={vi.fn()} onEdit={vi.fn()} />;
  checkEach(draw, () => { expect(document.body.textContent).toContain("🔥"); pressWord("Add payment"); });
  checkEach(draw, () => { pressWord("Add payment"); change("input[inputmode=decimal]", "50"); pressWord("Pay"); expect(everyText()).toContain(t("Payment added, great work!")); });
});

it.each([
  ...ACCOUNTS,
  ["one debt paid off, one with its terms missing", { ...FULL, debts: [
    { ...FULL.debts[0], apr: null, minPayment: null }, { ...FULL.debts[1], openingBalance: 100, balance: 0 },
  ], transactions: [...FULL.transactions, row("22", 100, "2026-10-04", { debtId: "d2" })] }],
  ["every debt paid off", { ...FULL, debts: [{ ...FULL.debts[1], openingBalance: 100, balance: 0 }], transactions: [row("23", 100, "2026-10-04", { debtId: "d2" })] }],
] as [string, LocalFinancials][])("Debts: %s", (_, data) => {
  checkEach(() => <DebtsScreen financials={data} dashData={computeDashboard(data)} onEdit={vi.fn()} onPay={vi.fn()} />);
});

const BILLS = { ...FULL,
  recurring: [
    ...FULL.recurring.map((r, i) => ({ ...r, ...[{ category: "dining" }, { amount: null }, { totalAmount: 400 }, { endDate: "2027-02-25" }, {}][i] })),
  ],
  transactions: [
    ...FULL.transactions,
    row("30", 30, "2026-08-10", { recurringId: "1", cycleDate: "2026-08-10" }), row("31", 45, "2026-09-10", { recurringId: "1", cycleDate: "2026-09-10" }), row("32", 50, "2026-10-10", { recurringId: "1", cycleDate: "2026-10-10" }),
    ...["2026-08-12", "2026-09-12", "2026-10-12"].flatMap((d, i) => [row(`4${i}`, 25, d, { description: "@1" }), row(`5${i}`, 35, d, { description: "@2" })]),
  ],
} as unknown as LocalFinancials;
const recurring = (data: LocalFinancials, more: Partial<Parameters<typeof RecurringScreen>[0]> = {}) => (
  <RecurringScreen financials={data} onEdit={vi.fn()} renewals={computeDashboard(data).upcomingRenewals} onConfirm={vi.fn()} onChange={vi.fn()}
    onLink={async () => true} onUnlink={async () => true} {...more} />
);
it.each([...ACCOUNTS, ["bills of each kind", BILLS] as [string, LocalFinancials]])("Recurring: %s", (_, data) => { checkEach(() => recurring(data)); });
it("Recurring: a bill added and one set aside, a payment being confirmed, and one found already logged", async () => {
  checkEach(() => recurring(BILLS), () => { pressWord("Add as recurring"); pressWord("Not a bill"); });
  const due = computeDashboard(FULL).upcomingRenewals.map((r) => r.id);
  expect(due.length).toBeGreaterThan(1);
  checkEach(() => recurring(FULL, { loggingIds: new Set([due[0]]), justConfirmedIds: new Set([due[1]]) }));
  const found = { [due[0]]: { txId: "t1", description: "#9", date: "2026-10-18", amount: 40, currency: "USD" as const } };
  await checkEachAfter(() => recurring(FULL, { found }), async () => {
    pressWord("Already logged");
    await waitFor(() => expect(document.querySelector("p[role=status]")?.textContent).not.toBe(""));
  });
});

const LOANS = { ...FULL, moneyLent: [
  { id: "l1", person: "*1", amount: 100, currency: "USD", date: "2026-10-20", note: "!", repayments: [], createdAt: "2026-10-20T08:00:00.000Z" },
  { id: "l2", person: "*2", amount: 100, currency: "USD", date: "2026-10-19", repayments: [{ id: "r1", amount: 40, date: "2026-10-19" }], createdAt: "2026-10-19T08:00:00.000Z" },
  { id: "l3", person: "*3", amount: 100, currency: "USD", date: "2026-09-19", repayments: [{ id: "r2", amount: 100, date: "2026-10-19" }], createdAt: "2026-09-19T08:00:00.000Z" },
  { id: "l4", person: "*4", amount: 90_000, currency: "LBP", date: "2026-09-01", repayments: [], closedAt: "2026-10-01T08:00:00.000Z", createdAt: "2026-09-01T08:00:00.000Z" },
  { id: "l5", person: "*5", amount: null, currency: "USD", date: "2026-09-02", repayments: [], createdAt: "2026-09-02T08:00:00.000Z" },
] } as unknown as LocalFinancials;
it("Money you lent: nothing yet, loans of each kind, and a payment that's refused", () => {
  const asked: string[] = [];
  vi.stubGlobal("confirm", (words: string) => { asked.push(words); return false; });
  const draw = (data: LocalFinancials) => <LentScreen financials={data} onChange={vi.fn()} />;
  checkEach(() => draw(FULL));
  checkEach(() => draw(LOANS));
  checkEach(() => draw({ ...LOANS, currencies: [{ code: "EUR", role: "ledger" }] } as unknown as LocalFinancials));
  checkEach(() => draw(LOANS), () => {
    pressWord("Close it"); pressWord("Delete");
    pressWord("Paid back", 1);
    const box = [...document.querySelectorAll<HTMLInputElement>("input[id^=pay-]")][0];
    fireEvent.change(box, { target: { value: "500" } });
    pressWord("Save repayment");
  });
  expect(asked).toHaveLength(6);
  for (const words of asked.slice(2)) expect(words).not.toMatch(/loan|owed|days/);
  vi.unstubAllGlobals();
});
