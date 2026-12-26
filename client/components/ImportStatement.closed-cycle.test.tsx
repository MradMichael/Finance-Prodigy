// A statement's rows dated in a cycle the person has closed (docs/plans/import-names-closed-cycle.md): the review says how
// many and which cycle, before anything is imported. The rows still import.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import ImportStatement from "./ImportStatement";
import { ThemeProvider } from "../contexts/ThemeContext";
import { periodTotals } from "../lib/computeDashboard";
import { DEFAULT_DATA, planClose, reopenCycle, type LocalFinancials, type StoredCard, type TrackedBalance } from "../lib/localData";
import { asCycleKey, type CycleKey } from "../lib/period";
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
afterEach(() => { cleanup(); vi.useRealTimers(); vi.mocked(parseNeoStatement).mockReset(); });

const VISA: StoredCard = { id: "c-visa", type: "Visa", last4: "4242", label: "Visa •••• 4242" };
const TB: TrackedBalance = { id: "tb1", name: "Visa", paymentMethod: "card", cardId: "c-visa", currency: "USD", startingBalance: 1500, startingDate: "2026-10-26" };
const PAYDAY = 26;
const OCT = asCycleKey("2026-10"); // 26 October to 25 November
const NOV = asCycleKey("2026-11"); // 26 November to 25 December
const open = { ...DEFAULT_DATA, income: 3000, cycleStartDay: PAYDAY, cards: [VISA], transactions: [], trackedBalances: [TB] } as LocalFinancials;
const close = (d: LocalFinancials, key: CycleKey): LocalFinancials =>
  ({ ...d, ...planClose(d, key, [{ tb: d.trackedBalances[0], actual: 1500, actualUSD: 1500, expectedAtClose: 1500 }], [], new Date())! });

const row = (date: string, description: string, amount: number) => ({ date, description, amount });
const ROWS = [row("2026-12-03", "Bistro Margaux", 40), row("2026-12-25", "Spinneys Achrafieh", 60), row("2026-12-26", "Cinema", 15)];
async function review(d: LocalFinancials, transactions = ROWS) {
  const result: ParseResult = { transactions, openingBalance: null, closingBalance: 1385, closingBalanceDate: "2026-12-26", unmatchedRefunds: [], skippedTransferCount: 0, unparsedAmountCount: 0, noRowsFound: false };
  vi.mocked(parseNeoStatement).mockReturnValue(result);
  const onImport = vi.fn<(p: Partial<LocalFinancials>) => void>();
  const { container } = render(<ThemeProvider><ImportStatement financials={d} onImport={onImport} onClose={vi.fn()} /></ThemeProvider>);
  fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [new File(["%PDF"], "s.pdf", { type: "application/pdf" })] } });
  fireEvent.click(await screen.findByRole("button", { name: "Continue" }));
  await screen.findByRole("button", { name: /^Import \d+ transactions?$/ });
  return {
    async commit() {
      fireEvent.click(screen.getByRole("button", { name: /^Import \d+ transactions?$/ }));
      await waitFor(() => expect(onImport).toHaveBeenCalled());
      return { ...d, ...onImport.mock.calls[0][0] } as LocalFinancials;
    },
  };
}
const said = () => screen.queryByRole("status", { name: "Closed cycles" })?.textContent ?? "";
/** The tick boxes of the rows, in the statement's order. */
const ticks = () => screen.getAllByRole("checkbox").slice(0, ROWS.length);

describe("a statement with rows dated in a closed cycle", () => {
  it("says before importing how many, which cycle, and that its totals change; and they still import", async () => {
    const d = close(open, NOV);
    const r = await review(d);
    expect(said()).toBe("2 of these are dated in 26 Nov – 25 Dec 2026, a cycle you've closed. Importing them changes that cycle's totals. Untick any you don't want.");
    const after = await r.commit();
    expect(after.transactions).toHaveLength(3);
    expect(after.periodCloses).toEqual(d.periodCloses);
    // What the sentence says is what happens.
    expect(periodTotals(d, NOV, new Date()).needs + periodTotals(d, NOV, new Date()).wants).toBe(0);
    expect(periodTotals(after, NOV, new Date()).needs + periodTotals(after, NOV, new Date()).wants).toBe(100);
  });

  it("counts only the rows that will be imported", async () => {
    await review(close(open, NOV));
    fireEvent.click(ticks()[0]);
    expect(said()).toBe("1 of these is dated in 26 Nov – 25 Dec 2026, a cycle you've closed. Importing it changes that cycle's totals. Untick any you don't want.");
    fireEvent.click(ticks()[1]);
    expect(said()).toBe("");
  });

  it("names each closed cycle, the earlier first", async () => {
    await review(close(close(open, OCT), NOV), [row("2026-12-25", "Spinneys Achrafieh", 60), row("2026-11-20", "Pharmacy", 12), row("2026-12-26", "Cinema", 15)]);
    expect(said()).toBe(
      "1 of these is dated in 26 Oct – 25 Nov 2026, a cycle you've closed. Importing it changes that cycle's totals. "
      + "1 of these is dated in 26 Nov – 25 Dec 2026, a cycle you've closed. Importing it changes that cycle's totals. Untick any you don't want.",
    );
  });
});

describe("nothing to say", () => {
  it("no cycle closed", async () => {
    await review(open);
    expect(said()).toBe("");
  });

  it("the close was reopened", async () => {
    const closed = close(open, NOV);
    await review({ ...closed, ...reopenCycle(closed, NOV, new Date())! });
    expect(said()).toBe("");
  });

  it("every row is after the closed cycle", async () => {
    await review(close(open, NOV), [row("2026-12-26", "Cinema", 15)]);
    expect(said()).toBe("");
  });
});
