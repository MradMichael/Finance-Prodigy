// The other screens in French and Arabic (docs/plans/arabic.md, part 4): as daily-screens.languages.test.tsx, no English is
// left and no place in a sentence is left unfilled.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, fireEvent, waitFor } from "@testing-library/react";
import { speak, t } from "../lib/words";
import { ACCOUNTS, AT, leftInEnglish, leftUnfilled } from "../lib/everyWord.fixture";
import { checkEach, checkEachAfter, everyText, openAll, press, pressWord } from "./everyWord.fixture";
import { computeDashboard } from "../lib/computeDashboard";
import { forgetCities } from "../lib/places";
import { forgetWorld } from "../lib/worldMap";
import { asCycleKey } from "../lib/period";
import { categoryLabel, planClose, type LocalFinancials, type StoredTransaction, type TrackedBalance } from "../lib/localData";
import GoalsScreen from "./screens/GoalsScreen";
import DebtsScreen from "./screens/DebtsScreen";
import RecurringScreen from "./screens/RecurringScreen";
import LentScreen from "./screens/LentScreen";
import BalanceCheckScreen from "./screens/BalanceCheckScreen";
import CloseCycleModal from "./CloseCycleModal";
import StatisticsScreen from "./screens/StatisticsScreen";
import DailySpendScreen from "./screens/DailySpendScreen";
import YearlyCostsScreen from "./screens/YearlyCostsScreen";
import AffordScreen from "./screens/AffordScreen";
import YearPlanScreen from "./screens/YearPlanScreen";
import WishlistScreen from "./screens/WishlistScreen";
import ProjectionsScreen from "./screens/ProjectionsScreen";
import MonthlyReportScreen from "./screens/MonthlyReportScreen";
import TripsScreen from "./screens/TripsScreen";
import JourneyScreen from "./screens/JourneyScreen";
import CategoriesScreen from "./screens/CategoriesScreen";
import CurrencyScreen from "./screens/CurrencyScreen";

beforeEach(() => { localStorage.clear(); vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(AT); });
afterEach(() => { speak("en", {}); cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

const FULL = ACCOUNTS[1][1];
const row = (id: string, amount: number, date: string, rest: Partial<StoredTransaction> = {}): StoredTransaction =>
  ({ id, amount, currency: "USD", bucket: "NEEDS", description: `#${id}`, date, paymentMethod: "cash", ...rest });
/** The questions a browser asks in its own window while `ask` runs, each answered no: in every language, none in English. */
function questions(ask: (asked: string[]) => void): string[] {
  const asked: string[] = [];
  vi.stubGlobal("confirm", (words: string) => { asked.push(words); return false; });
  ask(asked);
  vi.unstubAllGlobals();
  const each = asked.length / 3, [en, fr, ar] = [asked.slice(0, each), asked.slice(each, 2 * each), asked.slice(2 * each)];
  expect(each).toBeGreaterThan(0);
  expect([leftInEnglish("fr", fr, en), leftInEnglish("ar", ar, en), leftUnfilled(asked)]).toEqual([[], [], []]);
  return en;
}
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
  const draw = (data: LocalFinancials) => <LentScreen financials={data} onChange={vi.fn()} />;
  checkEach(() => draw(FULL));
  checkEach(() => draw(LOANS));
  checkEach(() => draw({ ...LOANS, currencies: [{ code: "EUR", role: "ledger" }] } as unknown as LocalFinancials));
  expect(questions(() => checkEach(() => draw(LOANS), () => {
    pressWord("Close it"); pressWord("Delete");
    pressWord("Paid back", 1);
    change("input[id^=pay-]", "500");
    pressWord("Save repayment");
  }))).toHaveLength(2);
});

const TB = (id: string, rest: Partial<TrackedBalance> = {}): TrackedBalance => ({
  id, name: `*${id}`, paymentMethod: "cash", startingBalance: 400, startingDate: "2026-08-01", startingAt: "2026-08-01T09:00:00.000Z",
  actualBalance: 400, actualBalanceDate: "2026-08-01T09:00:00.000Z", expectedAtCheckUSD: 400, currency: "USD", ...rest,
});
const HELD = { ...FULL, trackedBalances: [
  TB("1"), TB("2", { paymentMethod: "card", cardId: "c1" }), TB("3", { paymentMethod: "other", actualBalance: undefined, actualBalanceDate: undefined }),
  TB("4", { paymentMethod: "card", cardId: "gone", startingBalance: null as never }),
] } as LocalFinancials;
const closedOn = (data: LocalFinancials, key: string, on: string) => ({ ...data, ...planClose(data, asCycleKey(key),
  data.trackedBalances.slice(0, 2).map((tb, i) => ({ tb, actual: 300, actualUSD: 300, expectedAtClose: 400, ...(i === 0 ? { acknowledgement: { note: "!", discrepancy: -100 } } : {}) })), [], new Date(on))! }) as LocalFinancials;
const AUGUST = closedOn(HELD, "2026-08", "2026-09-02T12:00:00"), CLOSED = closedOn(AUGUST, "2026-09", "2026-10-02T12:00:00");
const withCloses = (change: (c: NonNullable<LocalFinancials["periodCloses"]>[number], i: number) => object) => ({ ...CLOSED, periodCloses: CLOSED.periodCloses!.map((c, i) => ({ ...c, ...change(c, i) })) }) as LocalFinancials;
const balances = (data: LocalFinancials, checks: Partial<ReturnType<typeof computeDashboard>["balanceChecks"][number]> = {}) => {
  const dash = computeDashboard(data);
  return <BalanceCheckScreen financials={data} dashData={{ ...dash, balanceChecks: dash.balanceChecks.map((b) => ({ ...b, ...checks })) }} onChange={vi.fn()} />;
};
it.each([
  ...ACCOUNTS, ["balances of each kind", HELD], ["one cycle closed", AUGUST], ["two cycles closed", CLOSED],
  ["closes reopened and undone", withCloses((_, i) => (i === 0 ? { supersededAt: "2026-09-05T09:00:00.000Z" } : { reopenedAt: "2026-10-05T09:00:00.000Z" }))],
  ["a close from before it could be reopened", withCloses((c) => ({ accounts: c.accounts.map((a) => ({ ...a, priorStateComplete: undefined })) }))],
  ["closed under another payday", { ...CLOSED, cycleStartDay: 15 }],
] as [string, LocalFinancials][])("Balance Check: %s", (_, data) => { checkEach(() => balances(data)); });
it("Balance Check: each thing it says about a gap, and a card picked for a new balance", () => {
  for (const changeSinceCheck of [-50, -20, 0, 10]) checkEach(() => balances(HELD, { actual: 350, discrepancy: -50, changeSinceCheck, acknowledged: null }));
  checkEach(() => balances(HELD, { actual: 350, discrepancy: -50, acknowledged: { note: "!", discrepancy: -50, acknowledgedAt: "2026-10-05T09:00:00.000Z", startingAt: "x" } as never }));
  checkEach(() => balances(HELD), () => fireEvent.click([...document.querySelectorAll("button[aria-pressed]")].find((b) => b.textContent!.startsWith("💳"))!));
});
it("Balance Check: its questions", () => {
  const later = { ...CLOSED, trackedBalances: CLOSED.trackedBalances.map((tb) => ({ ...tb, startingAt: "2026-10-10T09:00:00.000Z" })) } as LocalFinancials;
  const oneLater = { ...CLOSED, trackedBalances: later.trackedBalances.map((tb, i) => (i === 0 ? tb : CLOSED.trackedBalances[i])) } as LocalFinancials;
  for (const data of [CLOSED, later, oneLater]) questions(() => checkEach(() => balances(data), () => {
    pressWord("Reopen"); pressWord("Remove");
    fireEvent.change(document.querySelectorAll("input[inputmode=decimal]")[0], { target: { value: "20" } });
    pressWord("Update");
  }));
});

const closing = (rest: Partial<Parameters<typeof CloseCycleModal>[0]> = {}) => (
  <CloseCycleModal cycleLabel="1" rows={[
    { tb: TB("1"), expectedAtClose: 400, leftOut: ["*8"] }, { tb: TB("2", { paymentMethod: "card", currency: "LBP" }), expectedAtClose: 10 },
    { tb: TB("3", { paymentMethod: "card" }), expectedAtClose: 20, recordedOnly: true }, { tb: TB("4", { paymentMethod: "card", currency: "EUR" }), expectedAtClose: 20 },
  ]} adjustmentRows={[{ key: "ef", name: "*6", currency: "USD", expected: 50, hint: "*", leftOut: ["*7", "*9"] }, { key: "d1", name: "*5", currency: "USD", expected: 50, hint: "*" }, { key: "d2", name: "*4", currency: "USD", expected: 50, hint: "*" }, { key: "d3", name: "*3", currency: "USD", expected: 50, hint: "*" }]}
    daysLate={3} rangeEnd="2" reopenable reopenUntil="3" lbpRateAtClose={89_500} toUSDAtClose={(n, code) => (code === "EUR" ? null : code === "LBP" ? n / 89_500 : n)} onCancel={vi.fn()} onConfirm={vi.fn()} {...rest} />
);
it("Closing a cycle: as it opens, and filled in", () => {
  checkEach(() => closing());
  checkEach(() => closing({ daysLate: 1, reopenUntil: undefined }));
  checkEach(() => closing(), () => {
    const box = (id: string, value: string) => change(`[id="close-${id}"]`, value);
    box("amt-1", "390"); box("amt-2", "895000"); box("adj-ef", "60"); box("adj-d1", "40"); box("adj-d2", "");
    fireEvent.click(document.querySelector("input[type=checkbox]")!);
  });
});

const MONEY = { ...FULL,
  lbpRateUpdatedAt: "2026-10-01T09:00:00.000Z",
  lbpRateHistory: Array.from({ length: 14 }, (_, i) => ({ ym: `${2025 + Math.floor((8 + i) / 12)}-${String(((8 + i) % 12) + 1).padStart(2, "0")}`, value: 89_500 + (i % 3) * 400 })),
  currencies: [{ code: "EUR", kind: "iso", role: "ledger", name: "Euro", symbol: "€", decimals: 2, addedAt: "2026-07-01" }],
  rates: { EUR: { live: 0.92, updatedAt: "2026-10-10T09:00:00.000Z", log: [{ from: "2026-07-01", value: 0.9 }, { from: "2026-09-01", value: 0.95 }, { from: "2026-10-01", value: 0.92 }] } },
  assets: [...FULL.assets, { id: "a2", name: "*8", amount: 9_000_000, currency: "LBP", createdAt: "2026-08-01T09:00:00.000Z" }, { id: "a3", name: "*9", amount: 90, currency: "EUR", createdAt: "2026-08-01T09:00:00.000Z" }],
  transactions: [...FULL.transactions, row("60", 20, "2026-10-08", { currency: "EUR" }), row("61", 100, "2026-10-08", { bucket: "WANTS", fx: { kind: "exchange", amount: 90, code: "GBP" } as never })],
  foreignEntries: [
    { id: "f1", kind: "spend", code: "GBP", amount: 10, date: "2026-10-09", description: "*1", createdAt: "2026-10-09T09:00:00.000Z", updatedAt: "2026-10-09T09:00:00.000Z" },
    { id: "f2", kind: "in", code: "GBP", amount: null, date: "2026-10-10", description: "*2", createdAt: "2026-10-10T09:00:00.000Z", updatedAt: "2026-10-10T09:00:00.000Z" },
  ],
} as unknown as LocalFinancials;
const currency = (data: LocalFinancials) => <CurrencyScreen financials={data} onChange={vi.fn()} />;
it.each([...ACCOUNTS, ["money in four currencies", MONEY], ["a lira rate a few days old", { ...MONEY, lbpRateUpdatedAt: "2026-10-16T09:00:00.000Z" }]] as [string, LocalFinancials][])(
  "Currency: %s", (_, data) => { checkEach(() => currency(data)); });
it("Currency: a worse rate tried, a rate confirmed and one changed, and a currency added", () => {
  checkEach(() => currency(MONEY), () => { for (const slider of document.querySelectorAll<HTMLInputElement>("input[type=range]")) fireEvent.change(slider, { target: { value: slider.max } }); });
  checkEach(() => currency(MONEY), () => { pressWord("Change rate"); change("#rate-EUR", "99999999"); pressWord("+ Add a currency"); change("#add-currency-code", "EUR"); });
  for (const [code, rate] of [["XQQ", ""], ["GBP", "0"], ["GBP", "0.8"]])
    checkEach(() => currency(MONEY), () => { pressWord("+ Add a currency"); change("#add-currency-code", code); change("#add-currency-rate", rate); });
});
it("Currency: foreign cash, each form of it, and what each says when it's wrong", () => {
  const send = () => fireEvent.submit(document.querySelector("form")!);
  for (const form of ["Record an exchange", "Spend from foreign cash", "Change back", "Cash received"]) checkEach(() => currency(MONEY), () => { pressWord(form); send(); });
  for (const [code, pounds] of [["EUR", false], ["LBP", false], ["GBP", true], ["US", false]] as const)
    checkEach(() => currency(MONEY), () => {
      pressWord("Record an exchange"); change("#fx-ex-paid", "100");
      if (pounds) fireEvent.click([...document.querySelectorAll("form button")].find((b) => b.textContent!.endsWith(" LBP"))!);
      change("#fx-ex-code", code); change("#fx-ex-received", "90");
      if (code === "US") send();
    });
  checkEach(() => currency(MONEY), () => { pressWord("Spend from foreign cash"); change("#fx-sp-amount", "900"); });
  checkEach(() => currency(MONEY), () => { pressWord("Cash received"); change("#fx-in-code", "US"); send(); });
  questions(() => checkEach(() => currency(MONEY), () => { pressWord("Edit entry"); change("#fx-ed-amount", ""); send(); pressWord("Delete"); }));
});

/** A year of entries, one of them in a currency with no rate. */
const YEAR = { ...FULL, transactions: [
  ...FULL.transactions, row("70", 20, "2026-10-12", { currency: "EUR" }), row("71", 400, "2026-10-13", { category: "dining" }), row("72", 400, "2026-10-14", { category: "groceries" }),
  ...["2025-11", "2025-12", "2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09"].flatMap((ym, i) => [
    row(`8${i}`, 1500, `${ym}-02`, { bucket: "INCOME" }), row(`9${i}`, 100 + 20 * i, `${ym}-05`, { category: "groceries" }), row(`10${i}`, 200, `${ym}-06`, { category: "utilities" }),
    row(`11${i}`, 300 - 20 * i, `${ym}-07`, { category: "dining", bucket: "WANTS" }),
  ]),
] } as LocalFinancials;
const inCycles = (data: LocalFinancials) => ({ ...data, cycleStartDay: 15 }) as LocalFinancials;
const MORE: [string, LocalFinancials][] = [...ACCOUNTS, ["a year of entries", YEAR], ["a year of entries, in pay cycles", inCycles(YEAR)]];

it.each(MORE)("Statistics: %s", (_, data) => { checkEach(() => <StatisticsScreen financials={data} dashData={computeDashboard(data)} />); });

it.each(MORE)("Day by day: %s", (_, data) => {
  const draw = () => <DailySpendScreen financials={data} onChange={vi.fn()} />;
  const day = (iso: string) => fireEvent.click(document.querySelector(`[data-iso="${iso}"] button`)!);
  checkEach(draw, () => { day("2026-10-20"); fireEvent.click(document.querySelector("button[aria-expanded=false]")!); });
  checkEach(draw, () => day("2026-10-17"));
  checkEach(draw, () => press("‹"));
});

it("Yearly costs: none, each of them, and one saved for", () => {
  const each = (frequency: string, i: number) => ({ ...FULL.recurring[0], id: `y${i}`, name: `*${i}`, frequency, startDate: `2026-0${i + 4}-22`, currency: i === 1 ? "LBP" : "USD", amount: i === 1 ? 9_000_000 : 120 });
  const recurring = ["every2months", "quarterly", "biannually", "yearly"].map(each);
  const draw = (more: object) => <YearlyCostsScreen financials={{ ...FULL, ...more } as LocalFinancials} onChange={vi.fn()} />;
  checkEach(() => draw({}));
  checkEach(() => draw({ recurring: [...recurring, { ...recurring[3], id: "y9", name: "*9", amount: null }] }));
  checkEach(() => draw({ recurring, goals: [{ ...FULL.goals[0], name: "*3", targetAmount: 120, currentAmount: 30, openingAmount: 30 }] }));
});

it.each(MORE)("Can I afford it: %s", (_, data) => {
  const draw = () => <AffordScreen financials={data} dashData={computeDashboard(data)} />;
  checkEach(draw);
  for (const price of ["5", "300", "1200", "90000"]) for (const kind of ["One payment", "Every month"]) checkEach(draw, () => { change("#afford-price", price); pressWord(kind); });
});

/** As each account, with a year plan for the other screens to follow. */
const PLANNED = MORE.map(([name, data]): [string, LocalFinancials] => [name, { ...data, yearPlan: { living: 400, order: [] } }]);
it.each(PLANNED)("with a year plan, Projections: %s", (_, data) => { checkEach(() => <ProjectionsScreen financials={data} dashData={computeDashboard(data)} onChange={vi.fn()} />); });
it.each(PLANNED)("with a year plan, Day by day, Can I afford it and Year plan: %s", (_, data) => {
  const dash = computeDashboard(data);
  checkEach(() => <DailySpendScreen financials={data} dashData={dash} onChange={vi.fn()} />);
  for (const kind of ["One payment", "Every month"]) checkEach(() => <AffordScreen financials={data} dashData={dash} />, () => { change("#afford-price", "300"); pressWord(kind); });
  checkEach(() => <YearPlanScreen financials={data} dashData={dash} onChange={vi.fn()} />);
});

const ENDING = { ...FULL, recurring: [...FULL.recurring, { ...FULL.recurring[0], id: "e1", name: "*e1", endDate: "2026-12-20" }, { ...FULL.recurring[0], id: "e2", name: "*e2", currency: "XQQ" }, { ...FULL.recurring[0], id: "e3", name: "*e3", frequency: "yearly", startDate: "2026-11-05", endDate: "2026-12-01" }] } as unknown as LocalFinancials;
it.each([...MORE, ["bills that end, and one in a currency with no rate", ENDING] as [string, LocalFinancials]])("Year plan: %s", (_, data) => {
  const draw = () => <YearPlanScreen financials={data} dashData={computeDashboard(data)} onChange={vi.fn()} />;
  checkEach(draw);
  for (const then of ["2026-11", "2027-02", null]) {
    const yearPlan = { living: 700, order: [], kept: { on: "2026-09-20", until: asCycleKey("2027-09"), months: Object.fromEntries(["safety-net", "debt:d1", "debt:d2", "goal:g1"].map((k) => [k, then === null ? null : asCycleKey(then)])) } };
    checkEach(() => <YearPlanScreen financials={{ ...data, yearPlan }} dashData={computeDashboard(data)} onChange={vi.fn()} />);
  }
  checkEach(draw, () => { pressWord("Change the plan"); change("#year-amount", "50"); pressWord("Add the amount"); change("#year-amount", "70"); change("#year-from", asCycleKey("2026-12")); pressWord("That cycle only"); pressWord("Add the amount"); });
  const tryAmount = (box: string, amount: string) => { if (document.querySelector(box)) change(box, amount); };
  checkEach(draw, () => tryAmount("#if-living", "1"));
  checkEach(draw, () => { tryAmount("#if-living", "300"); tryAmount("#if-more", "90000"); });
  for (let month = 0; month < 12; month++) checkEach(draw, () => { const b = document.querySelectorAll<HTMLElement>("button[aria-expanded='false']")[month]; if (b) fireEvent.click(b); });
});

it("Wishlist: empty, each kind of wish, and whether one can be afforded", () => {
  const wish = (id: string, more: object) => ({ id, name: `*${id}`, emoji: "•", price: 50, currency: "USD", priority: "high", createdAt: `2026-10-0${id}T09:00:00.000Z`, ...more });
  const wishes = [wish("1", {}), wish("2", { priority: "medium", price: 900 }), wish("3", { priority: "low", price: 9_000, currency: "LBP" }), wish("4", { price: null }), wish("5", { currency: "EUR" }), wish("6", { boughtAt: "2026-10-10T09:00:00.000Z" })];
  const draw = (data: LocalFinancials, list: object[]) => <WishlistScreen financials={{ ...data, wishlist: list } as unknown as LocalFinancials} dashData={computeDashboard(data)} onChange={vi.fn()} />;
  checkEach(() => draw(FULL, []));
  checkEach(() => draw(FULL, [wish("4", { price: null }), wish("5", { currency: "EUR" })]));
  checkEach(() => draw({ ...FULL, currencies: [{ code: "EUR", role: "ledger" }] } as unknown as LocalFinancials, wishes), () => pressWord("Save toward this"));
  for (const [, data] of [ACCOUNTS[1], ACCOUNTS[3]]) checkEach(() => draw(data, wishes), openAll);
  questions(() => checkEach(() => draw(FULL, wishes), () => press("✕")));
});

const bounded = (id: string, endDate: string) => ({ ...FULL.recurring[0], id, name: `*${id}`, endDate });
const GOAL = { ...FULL.goals[0], targetAmount: 90_000 };
it.each([
  ...MORE,
  ["bills that end, one of them years from now", { ...FULL, recurring: [bounded("e1", "2026-12-10"), bounded("e2", "2027-03-10"), bounded("e3", "2031-03-10")] }],
  ["bills that end, kept out of the plan", { ...inCycles(FULL), freedMoneyTo: "none", recurring: [bounded("e1", "2026-12-10"), bounded("e2", "2031-03-10"), bounded("e3", "2031-04-10")] }],
  ["everything reached", { ...FULL, debts: [], goals: [FULL.goals[1]], emergencyFundBalance: 90_000, emergencyFundOpeningBalance: 90_000 }],
  ["one goal paused, none open", { ...FULL, debts: [], goals: [FULL.goals[2]] }],
  ["goals that need more than there is", { ...FULL, debts: [], emergencyFundBalance: 90_000, emergencyFundOpeningBalance: 90_000, goals: [GOAL, { ...GOAL, id: "g9", name: "*9" }] }],
  ["goals whose day passes first", { ...FULL, goals: [{ ...GOAL, targetAmount: 300, targetDate: "2026-11-01" }, { ...GOAL, id: "g9", name: "*9", targetAmount: 300, targetDate: "2026-11-02" }] }],
] as [string, LocalFinancials][])("Projections: %s", (_, data) => {
  const draw = () => <ProjectionsScreen financials={data} dashData={computeDashboard(data)} onChange={vi.fn()} />;
  const amount = (value: string) => fireEvent.change(document.querySelector("input[type=range]")!, { target: { value } });
  const fastest = () => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent === t("Show fastest possible")); if (b) fireEvent.click(b); };
  checkEach(draw);
  for (const value of ["0", "50", "400", "2000"]) checkEach(draw, () => { amount(value); fastest(); });
});

it.each([...MORE, ["paid back and borrowed", { ...YEAR, transactions: [...YEAR.transactions,
  row("90", -30, "2026-10-09", { bucket: "TRANSFER", reimbursement: true } as never), row("91", 500, "2026-10-10", { bucket: "TRANSFER", borrowedForDebtId: "d1" }), row("92", 60, "2026-10-11", { bucket: "INCOME" }),
  row("93", 80, "2026-10-12", { bucket: "SAVINGS", goalId: "g1" }), row("94", 90, "2026-10-13", { debtId: "d1" }),
] }]] as [string, LocalFinancials][])("Monthly report: %s", (_, data) => {
  const draw = () => <MonthlyReportScreen financials={data} />;
  checkEach(draw);
  checkEach(draw, () => { const list = document.querySelector("select")!; fireEvent.change(list, { target: { value: list.options[list.options.length > 1 ? 1 : 0].value } }); });
  checkEach(draw, () => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent === t("Share this report")); if (b) fireEvent.click(b); });
});

const TRIP = { ...MONEY.trips![0], startDate: "2026-10-05", endDate: "2026-10-18" };
const TRIPS = { ...MONEY, transactions: [...MONEY.transactions, row("97", 45, "2026-10-08", { category: "dining", tripId: TRIP.id }), row("98", 12, "2026-10-09", { category: "groceries" }),
  row("99", -30, "2026-10-10", { bucket: "TRANSFER", reimbursement: true, tripId: TRIP.id } as never), row("96", 1, "2026-10-11", { amount: null, tripId: TRIP.id } as never)],
  trips: [
    { ...TRIP, budgetUSD: 2000, categoryBudgetsUSD: { dining: 100 }, notes: "*", stops: [{ id: "s1", countryCode: "DE", city: "*1" }, { id: "s2", countryCode: "LB" }] },
    { ...TRIP, id: "t2", name: "*t2", budgetUSD: null }, { ...TRIP, id: "t3", name: "*t3", budgetUSD: 0 }, { ...TRIP, id: "t4", name: "*t4", startDate: "2027-05-01", endDate: "2027-05-09", stops: [{ id: "s3", countryCode: "IT" }] },
  ] } as LocalFinancials;
const trips = (data: LocalFinancials) => <TripsScreen financials={data} onChange={vi.fn()} />;
const inList = (then?: () => void) => () => { pressWord("List"); then?.(); };

it.each([["no trip", { ...FULL, trips: [] }], ["trips", TRIPS], ["a small budget", { ...TRIPS, trips: [{ ...TRIPS.trips![0], budgetUSD: 5 }] }]] as [string, LocalFinancials][])("Trips, the list: %s", (_, data) => {
  checkEach(() => trips(data), inList());
  if (data.trips!.length > 0) questions(() => checkEach(() => trips(data), inList(() => { pressWord("Edit trip"); pressWord("Record an exchange"); pressWord("Delete trip"); })));
});

it("Trips: what the form says when it can't be saved", () => {
  const save = () => fireEvent.submit([...document.querySelectorAll("form")].at(-1)!);
  const named = (...days: string[]) => { change("#trip-name", "*"); ["start", "end"].forEach((side, i) => change(`[data-testid=trip-${side}] input[type=date]`, days[i])); };
  checkEach(() => trips(TRIPS), save);
  checkEach(() => trips(TRIPS), () => { named("2027-05-10", "2027-05-09"); save(); });
  checkEach(() => trips(TRIPS), () => { named("2027-05-10", "2027-05-11"); pressWord("Add a category budget"); pressWord("Add a country"); change("input[id^=trip-country-]", "*"); save(); });
});

describe("Trips, the map", () => {
  const geo = (file: string) => readFileSync(join(__dirname, "..", "public", "geo", file), "utf8");
  const served = (url: string) => new Response(url.endsWith("countries-110m.json") ? geo("countries-110m.json") : url.endsWith("countries.json") ? geo("countries.json") : JSON.stringify({ rows: [["Paris", "FR", 48.85, 2.35]] }));
  afterEach(() => { vi.unstubAllGlobals(); forgetWorld(); forgetCities(); });
  const drawn = (answer: (url: string) => Response) => { forgetWorld(); forgetCities(); vi.stubGlobal("fetch", vi.fn(async (url: string) => answer(String(url)))); };
  const wait = (found: () => unknown) => waitFor(() => { if (!found()) throw new Error("not yet"); });

  it("nothing on it yet", () => checkEachAfter(() => trips({ ...FULL, trips: [] } as LocalFinancials), async () => { pressWord("Map"); await wait(() => document.body.textContent!.includes(t("Add a trip"))); }));
  it("the countries, and one of them open", () => checkEachAfter(() => trips(TRIPS), async () => {
    drawn(served);
    await wait(() => document.querySelectorAll("li button[aria-pressed]").length === 3);
    for (const b of document.querySelectorAll("li button[aria-pressed]")) fireEvent.click(b);
  }));
  it("it can't be loaded", () => checkEachAfter(() => trips(TRIPS), async () => { drawn(() => new Response("", { status: 500 })); await wait(() => document.body.textContent!.includes(t("Try again"))); }));
  it("a city that isn't in the list, placed by hand", () => checkEachAfter(() => trips(TRIPS), async () => {
    drawn(served);
    pressWord("List"); pressWord("Edit trip", 1); pressWord("Add a city");
    await wait(() => document.body.textContent!.includes(t("Not in the list. It'll be saved as you typed it. Use Place on map to show it on the map.")));
    pressWord("Place on map");
    await wait(() => document.querySelector("[data-testid=place-map] svg"));
  }));
});

it.each([
  ...MORE,
  ["it went down", { ...YEAR, netWorthHistory: [{ ym: "2026-08", value: 900_000 }, { ym: "2026-09", value: 800_000 }] }],
  ["the first month left something out", { ...YEAR, netWorthHistory: [{ ym: "2026-07", value: null }, { ym: "2026-08", value: 100 }, { ym: "2026-09", value: 200 }] }],
  ["it's all done", { ...FULL, emergencyFundBalance: 90_000, emergencyFundOpeningBalance: 90_000, goals: [FULL.goals[1]], debts: [{ ...FULL.debts[0], balance: 0 }] }],
] as [string, LocalFinancials][])("Your story: %s", (_, data) => { checkEach(() => <JourneyScreen financials={data} dashData={computeDashboard(data)} onNavigate={vi.fn()} />); });

const OWN = { ...YEAR, customCategories: [{ value: "pets", label: "*1", icon: "🐾", usualBucket: "WANTS" }], categoryRules: [{ id: "r1", keyword: "#70", category: "groceries" }, { id: "r2", keyword: "*9", category: "pets" }] } as LocalFinancials;
it.each([...ACCOUNTS, ["one of your own, and rules", OWN], ["one of your own, in pay cycles", inCycles(OWN)]])("Categories: %s", (_, data) => {
  const draw = () => <CategoriesScreen financials={data} onChange={vi.fn()} />;
  checkEach(draw);
  checkEach(draw, () => pressWord((data.cycleStartDay ?? 1) > 1 ? "This cycle" : "This month"));
});
it("Categories: changing one, a name that's taken, and what's asked and told", () => {
  const draw = () => <CategoriesScreen financials={OWN} onChange={vi.fn()} />;
  checkEach(draw, () => { change("#new-cat-name", "*1"); pressWord("Add category"); });
  checkEach(draw, () => { press("✎"); change("#edit-cat-name", categoryLabel("groceries")); pressWord("Save"); });
  questions((said) => {
    vi.stubGlobal("alert", (words: string) => { said.push(words); });
    checkEach(draw, () => { press("✕"); pressWord("Apply to past"); pressWord("Apply to past", 1); });
  });
});
