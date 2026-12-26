// Every balance reads in its own currency, with its cents (docs/plans/audit-small-problems.md, 1): the close dialog and the
// reconciliation for lira and euros, "Last checked", a statement's closing balance, an asset, and a balance correction's row.
import { it, expect, vi, beforeEach, afterEach, describe } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import BalanceCheckScreen from "./screens/BalanceCheckScreen";
import TransactionsScreen from "./screens/TransactionsScreen";
import InputPanel from "./InputPanel";
import ImportStatement from "./ImportStatement";
import { entryFigure } from "./screens/shared";
import { computeDashboard } from "../lib/computeDashboard";
import {
  DEFAULT_DATA, addCurrency, buildDebtAdjustmentTx, buildEfAdjustmentTx, buildGoalCorrectionTx, migrateFinancials,
  type Currency, type LocalFinancials, type StoredCard, type StoredDebt, type StoredGoal, type StoredTransaction, type TrackedBalance,
} from "../lib/localData";
import { parseNeoStatement, type ParseResult } from "../lib/statementImport/neoBankAudiParser";

vi.mock("../lib/statementImport/pdfText", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/statementImport/pdfText")>()),
  extractPositionedText: vi.fn(async () => []),
}));
vi.mock("../lib/statementImport/neoBankAudiParser", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/statementImport/neoBankAudiParser")>()),
  parseNeoStatement: vi.fn(),
  guessAccountLast4: vi.fn(() => "4242"),
}));

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 11, 26, 12, 0)); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const pool = (id: string, name: string, currency: string, startingBalance: number, over: Partial<TrackedBalance> = {}): TrackedBalance =>
  ({ id, name, paymentMethod: "cash", currency: currency as Currency, startingBalance, startingDate: "2026-11-01", ...over });
const withEuros = (over: Partial<LocalFinancials>): LocalFinancials =>
  addCurrency(migrateFinancials({ ...JSON.parse(JSON.stringify(DEFAULT_DATA)), income: 3000, lbpRate: 89_500, ...over }), "EUR", 0.92, new Date(2026, 9, 5, 10));
const balances = (d: LocalFinancials) => render(<BalanceCheckScreen financials={d} dashData={computeDashboard(d)} onChange={vi.fn()} />);

describe("the close dialog", () => {
  const openClose = (tbs: TrackedBalance[]) => {
    balances(withEuros({ trackedBalances: tbs }));
    fireEvent.click(screen.getByRole("button", { name: /^Close Nov 2026$/ }));
    return within(screen.getByRole("dialog"));
  };

  it("a lira or euro account's expected amount comes in its own currency first, with its dollars", () => {
    const d = openClose([pool("l", "Lira jar", "LBP", 10_000_000), pool("e", "Euro box", "EUR", 460)]);
    expect(d.getByText("expected about L£10,000,000 ($111.73)")).toBeTruthy();
    expect(d.getByText("expected about €460.00 ($500.00)")).toBeTruthy();
  });

  it("a dollar account's reads as before", () => {
    expect(openClose([pool("c", "Drawer", "USD", 380)]).getByText("expected $380.00")).toBeTruthy();
  });
});

describe("the reconciliation", () => {
  const checked = (tb: TrackedBalance, actualBalance: number, expectedAtCheckUSD: number): TrackedBalance =>
    ({ ...tb, startingBalance: actualBalance, startingDate: "2026-12-10", startingAt: "2026-12-10T09:00:00.000Z", actualBalance, actualBalanceDate: "2026-12-10T09:00:00.000Z", expectedAtCheckUSD });
  const row = (label: string) => screen.getAllByText(label)[0].nextElementSibling?.textContent;

  it("a euro balance reads in euros, as a lira one reads in lira", () => {
    balances(withEuros({ trackedBalances: [checked(pool("e", "Euro box", "EUR", 0), 437, 500)] }));
    expect(row("Expected at check-in")).toBe("€460.00");
    expect(row("You said you had")).toBe("€437.00");
    expect(row("Difference")).toBe("-€23.00");
  });

  it("what's still unexplained is said in the balance's own currency", () => {
    const spent = { id: "t", amount: 9.2, currency: "EUR", bucket: "WANTS", description: "Espresso", date: "2026-12-12", paymentMethod: "cash", createdAt: "2026-12-12T09:00:00.000Z" } as StoredTransaction;
    balances(withEuros({ trackedBalances: [checked(pool("e", "Euro box", "EUR", 0), 437, 500)], transactions: [spent] }));
    expect(screen.getByText(/about €\d+\.\d\d is still unaccounted for/)).toBeTruthy();
  });
});

it("Last checked keeps both decimals", () => {
  balances(withEuros({ trackedBalances: [pool("v", "Visa", "USD", 454.5, { actualBalance: 454.5, actualBalanceDate: "2026-12-10T09:00:00.000Z" })] }));
  expect(screen.getByText(/^Last checked:/).textContent).toContain("Last checked: $454.50 on 10/12/2026");
});

it("a statement's closing balance is written like every other amount", async () => {
  const visa: StoredCard = { id: "c-visa", type: "Visa", last4: "4242", label: "Visa •••• 4242" };
  const result: ParseResult = { transactions: [{ date: "2026-12-16", description: "Bistro", amount: 40 }], openingBalance: null, closingBalance: 1107.86, closingBalanceDate: "2026-12-20", unmatchedRefunds: [], skippedTransferCount: 0, unparsedAmountCount: 0, noRowsFound: false };
  vi.mocked(parseNeoStatement).mockReturnValue(result);
  const { container } = render(<ImportStatement financials={{ ...DEFAULT_DATA, income: 3000, cards: [visa] } as LocalFinancials} onImport={vi.fn()} onDone={vi.fn()} onClose={vi.fn()} />);
  fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [new File(["%PDF"], "s.pdf", { type: "application/pdf" })] } });
  fireEvent.click(await screen.findByRole("button", { name: "Continue" }));
  expect(await screen.findByText(/with the statement's closing balance \(\$1,107\.86\)\./)).toBeTruthy();
});

describe("a balance correction's row", () => {
  const debt = { id: "d1", name: "Car loan", currency: "LBP" } as StoredDebt;
  const goal = { id: "g1", name: "Laptop", currency: "USD" } as StoredGoal;

  it("shows how far it moved the balance, with its sign, not $0.00", () => {
    expect(entryFigure(buildEfAdjustmentTx(1200))).toBe("+$1,200.00");
    expect(entryFigure(buildEfAdjustmentTx(-35.5))).toBe("-$35.50");
    expect(entryFigure(buildGoalCorrectionTx(goal, 80))).toBe("+$80.00");
    // Taken off what's owed, so a positive adjustment lowers the debt.
    expect(entryFigure(buildDebtAdjustmentTx(debt, 500_000))).toBe("-L£500,000");
  });

  it("an ordinary entry, one that draws on the safety net included, shows its own amount", () => {
    const coffee = { id: "t", amount: 4.5, currency: "USD", bucket: "WANTS", description: "Flat white", date: "2026-12-20" } as StoredTransaction;
    expect(entryFigure(coffee)).toBe("$4.50");
    expect(entryFigure({ ...coffee, efAmount: -2 })).toBe("$4.50");
  });

  it("in My Finances and in Transactions", () => {
    const d = { ...DEFAULT_DATA, income: 3000, transactions: [buildEfAdjustmentTx(1200)] } as LocalFinancials;
    render(<InputPanel financials={d} dashData={computeDashboard(d)} onChange={vi.fn()} onEdit={vi.fn()} onPay={vi.fn()} />);
    expect(screen.getByText("Emergency fund balance correction").closest("[data-entry-row]")!.textContent).toContain("+$1,200.00");
    cleanup();
    render(<TransactionsScreen financials={d} onChange={vi.fn()} onEdit={vi.fn()} />);
    expect(screen.getByText("+$1,200.00")).toBeTruthy();
    expect(screen.queryByText("$0.00")).toBeNull();
  });
});
