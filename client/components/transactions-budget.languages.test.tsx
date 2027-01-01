// Transactions, Budget and importing a statement in French and Arabic (docs/plans/arabic.md, part 3): as
// daily-screens.languages.test.tsx, no English is left and no place in a sentence is left unfilled.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { ThemeProvider } from "../contexts/ThemeContext";
import { speak } from "../lib/words";
import { AR } from "../lib/words/ar";
import { FR } from "../lib/words/fr";
import { ACCOUNTS, AT, leftInEnglish, leftUnfilled } from "../lib/everyWord.fixture";
import { checkEach, checkEachAfter, press } from "./everyWord.fixture";
import { computeDashboard } from "../lib/computeDashboard";
import { asCycleKey } from "../lib/period";
import { planClose, type LocalFinancials, type StoredTransaction, type TrackedBalance } from "../lib/localData";
import { parseNeoStatement, type ParseResult } from "../lib/statementImport/neoBankAudiParser";
import TransactionsScreen from "./screens/TransactionsScreen";
import BudgetScreen from "./screens/BudgetScreen";
import ImportStatement from "./ImportStatement";

vi.mock("../lib/statementImport/pdfText", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/statementImport/pdfText")>()),
  extractPositionedText: vi.fn(async () => []),
}));
vi.mock("../lib/statementImport/neoBankAudiParser", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/statementImport/neoBankAudiParser")>()),
  parseNeoStatement: vi.fn(),
  guessAccountLast4: vi.fn(() => "4821"),
}));

beforeEach(() => { localStorage.clear(); vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(AT); });
afterEach(() => { speak("en", {}); cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

const FULL = ACCOUNTS[1][1];
const more = (id: string, rest: Partial<StoredTransaction>): StoredTransaction => ({ id, amount: 20, currency: "USD", bucket: "WANTS", description: `#${id}`, date: "2026-10-10", paymentMethod: "cash", ...rest });
const GONE = "2026-10-15T09:00:00.000Z";
/** Every kind of row the list can hold, and everything that can be deleted. */
const ROWS = {
  ...FULL,
  transactions: [
    ...FULL.transactions,
    more("1", { bucket: "TRANSFER", amount: -20, linkedPaymentId: "x" }), more("2", { bucket: "TRANSFER", linkedPaymentId: "x" }),
    more("3", { linkedPaymentId: "y", category: "dining" }), more("4", { linkedPaymentId: "y", currency: "LBP", amount: 90_000 }),
    more("5", { bucket: "TRANSFER", fx: { kind: "exchange", amount: 50, code: "EUR" } as never }), more("6", { bucket: "TRANSFER", fx: { kind: "back", amount: 5, code: "EUR" } as never }),
    more("7", { paymentMethod: "other" }), more("8", { paymentMethod: "other", paymentNote: "!" }), more("9", { paymentMethod: "card", cardId: "c1", cardLabel: "Visa •••• 4821" }),
    more("10", { recurringId: "1", cycleDate: "2026-09-10" }), more("11", { bucket: "INCOME" }),
    more("12", { deletedAt: GONE }), more("13", { deletedAt: GONE, purgedAt: "2026-10-18T09:00:00.000Z" }), more("14", { deletedAt: GONE, amount: null as never }),
  ],
  recentlyDeleted: (["goals", "debts", "recurring", "trips", "assets", "moneyLent"] as const).map((collection, i) => ({ collection, key: `k${i}`, deletedAt: GONE, item: i % 2 ? {} : { name: `*${i}`, person: `*${i}` } })),
} as unknown as LocalFinancials;
const entries = (data: LocalFinancials) => <TransactionsScreen financials={data} onChange={vi.fn()} onEdit={vi.fn()} />;
const words = { en: {}, fr: FR, ar: AR };

it.each([...ACCOUNTS, ["every kind of row", ROWS] as [string, LocalFinancials]])("Transactions: %s", (_, data) => {
  checkEach(() => entries(data));
  checkEach(() => entries(data), () => press("🗑"));
});

it("Transactions: by category, one month alone, each kind of trend, and a search that finds nothing", () => {
  const buttons = () => [...document.querySelectorAll<HTMLElement>("button")];
  const named = (...names: string[]) => buttons().find((b) => names.includes(b.textContent!.trim()))!;
  const search = (value: string) => fireEvent.change(document.querySelector("input[type=text]")!, { target: { value } });
  checkEach(() => entries(ROWS), () => {
    fireEvent.click(named("By category", FR["By category"] as string, AR["By category"] as string));
    fireEvent.change(document.querySelector("select")!, { target: { value: "2026-10" } });
  });
  for (const each of ["Quarterly", "Yearly"]) checkEach(() => entries(ROWS), () => fireEvent.click(named(each, FR[each] as string, AR[each] as string)));
  checkEach(() => entries(ROWS), () => search("zzz"));
});

it("the questions before something is deleted for good", () => {
  const asked: Record<string, string[]> = {};
  for (const language of ["en", "fr", "ar"] as const) {
    const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
    ask.mockClear();
    speak(language, words[language]);
    render(<ThemeProvider>{entries(ROWS)}</ThemeProvider>);
    press("🗑");
    const last = language === "en" ? "Delete permanently" : words[language]["Delete permanently"];
    for (const b of document.querySelectorAll("button")) if (b.textContent!.trim() === last) fireEvent.click(b);
    asked[language] = ask.mock.calls.map((c) => String(c[0]));
    cleanup();
  }
  expect(asked.en).toContain("Permanently delete *0? Its details can't be recovered after this.");
  expect(asked.en).toContain("Permanently delete this transaction? Its details can't be recovered after this.");
  for (const language of ["fr", "ar"] as const) {
    expect(asked[language]).toHaveLength(asked.en.length);
    expect(leftInEnglish(language, asked[language], asked.en)).toEqual([]);
    expect(leftUnfilled(asked[language])).toEqual([]);
  }
});

const SPLITS: [string, Partial<LocalFinancials>][] = [
  ["as it is", {}],
  ["its own percentages", { budgetRule: "custom", budgetCustomNeeds: 90, budgetCustomWants: 5 }],
  ["percentages that were corrected, with the day", { budgetRule: "custom", budgetCustomNeeds: 90, budgetCustomWants: 5, budgetSplitHealedAt: "2026-08-29T09:00:00.000Z", budgetSplitHealedFrom: { needs: 90, wants: 10 } } as Partial<LocalFinancials>],
  ["nothing for needs", { budgetRule: "custom", budgetCustomNeeds: 5, budgetCustomWants: 90 }],
  ["a tight split", { budgetRule: "80-15-5" }],
  ["a saving split", { budgetRule: "40-30-30" }],
];
it.each(ACCOUNTS)("Budget, with each split: %s", (_, data) => {
  for (const [, split] of SPLITS) {
    const d = { ...data, ...split } as LocalFinancials;
    checkEach(() => <BudgetScreen financials={d} dashData={computeDashboard(d)} onChange={vi.fn()} />);
  }
});

const TB = { id: "b9", name: "*2", paymentMethod: "card", cardId: "c1", currency: "USD", startingBalance: 100, startingDate: "2026-08-01" } as TrackedBalance;
const HELD = { ...FULL, trackedBalances: [TB] } as LocalFinancials;
const CLOSED = { ...HELD, ...planClose(HELD, asCycleKey("2026-09"), [{ tb: TB, actual: 100, actualUSD: 100, expectedAtClose: 100 }], [], new Date("2026-10-02T12:00:00"))! } as LocalFinancials;
const READ: ParseResult = {
  transactions: [{ date: "2026-10-05", description: "#2", amount: 500 }, { date: "2026-09-12", description: "#97", amount: 15 }, { date: "2026-09-13", description: "#98", amount: 16 }, { date: "2026-10-12", description: "#99", amount: 17 }],
  openingBalance: null, closingBalance: 1385, closingBalanceDate: "2026-10-12", unmatchedRefunds: [{}, {}] as never, skippedTransferCount: 3, unparsedAmountCount: 1, noRowsFound: false,
};
const statement = (data: LocalFinancials) => <ImportStatement financials={data} onImport={vi.fn()} onClose={vi.fn()} />;
const choose = () => fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(["%PDF"], "s.pdf", { type: "application/pdf" })] } });
const last = () => [...document.querySelectorAll("button")].at(-1)!;

it("importing a statement: choosing it, its card, and the review", async () => {
  vi.mocked(parseNeoStatement).mockReturnValue(READ);
  const toCard = async () => { choose(); await waitFor(() => expect(document.querySelector("select,#x,input[inputmode]")).toBeTruthy()); };
  checkEach(() => statement(HELD));
  await checkEachAfter(() => statement(HELD), toCard);
  await checkEachAfter(() => statement({ ...HELD, cards: [] } as LocalFinancials), toCard);
  const later = { ...HELD, trackedBalances: [{ ...TB, actualBalance: 90, actualBalanceDate: "2026-10-18" }] } as LocalFinancials;
  for (const data of [HELD, CLOSED, later])
    await checkEachAfter(() => statement(data), async () => {
      await toCard();
      fireEvent.click(last());
      await waitFor(() => expect(document.querySelector("input[type=checkbox]")).toBeTruthy());
      fireEvent.click(document.querySelectorAll("input[type=checkbox]")[3]);
    });
});

it("importing a statement: what it says when there's nothing to import, and when it's done", async () => {
  for (const result of [{ ...READ, transactions: [], noRowsFound: true }, { ...READ, transactions: [] }]) {
    vi.mocked(parseNeoStatement).mockReturnValue(result);
    await checkEachAfter(() => statement(HELD), async () => { choose(); await waitFor(() => expect(document.querySelector("button.underline")).toBeTruthy()); });
  }
  vi.mocked(parseNeoStatement).mockReturnValue(READ);
  const said: Record<string, string[]> = {};
  for (const language of ["en", "fr", "ar"] as const) {
    speak(language, words[language]);
    const onDone = vi.fn();
    render(<ThemeProvider><ImportStatement financials={HELD} onImport={vi.fn()} onDone={onDone} onClose={vi.fn()} /></ThemeProvider>);
    choose();
    await waitFor(() => expect(document.querySelector("select")).toBeTruthy());
    fireEvent.click(last());
    await waitFor(() => expect(document.querySelector("input[type=checkbox]")).toBeTruthy());
    fireEvent.click(last());
    said[language] = onDone.mock.calls.map((c) => String(c[0]));
    cleanup();
  }
  expect(said.en).toEqual([expect.stringMatching(/^Imported \d transactions\. \*2's Balance Check is now \$1,385\.00, as of 12\/10\/2026\.$/)]);
  for (const language of ["fr", "ar"] as const) expect({ left: leftInEnglish(language, said[language], said.en), unfilled: leftUnfilled(said[language]) }).toEqual({ left: [], unfilled: [] });
});
