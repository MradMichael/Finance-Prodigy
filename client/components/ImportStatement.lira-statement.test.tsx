// DD-15, part A (docs/plans/refuse-lira-statement.md; owner's pick, 18 Dec 2026: refuse). A statement whose amounts look
// like lira stops with one sentence and imports nothing, instead of recording L£4,475,000 as $4,475,000.
import { it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import ImportStatement from "./ImportStatement";
import { ThemeProvider } from "../contexts/ThemeContext";
import { DEFAULT_DATA, type LocalFinancials } from "../lib/localData";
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

afterEach(() => { cleanup(); vi.mocked(parseNeoStatement).mockReset(); });

const SENTENCE = "These amounts look like Lebanese lira. ESSA can only import dollar statements for now, so nothing was imported.";
function statement(amounts: number[]) {
  const result: ParseResult = {
    transactions: amounts.map((amount, i) => ({ date: "2026-10-03", description: `Shop ${i}`, amount })),
    openingBalance: null, closingBalance: 4_475_000, closingBalanceDate: "2026-10-07",
    unmatchedRefunds: [], skippedTransferCount: 0, unparsedAmountCount: 0, noRowsFound: false,
  };
  vi.mocked(parseNeoStatement).mockReturnValue(result);
}
function open() {
  const onImport = vi.fn();
  const d = { ...DEFAULT_DATA, income: 3000, transactions: [] } as LocalFinancials;
  const { container } = render(<ThemeProvider><ImportStatement financials={d} onImport={onImport} onClose={vi.fn()} /></ThemeProvider>);
  fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [new File(["%PDF"], "s.pdf", { type: "application/pdf" })] } });
  return onImport;
}

it("a lira-sized statement stops with the sentence, and nothing is imported", async () => {
  statement([532_525, 1_363_085, 4_188_600]);
  const onImport = open();
  expect(await screen.findByText(SENTENCE)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
  expect(onImport).not.toHaveBeenCalled();
});

it("a dollar statement still goes on to choosing the card", async () => {
  statement([5.95, 15.23, 46.8]);
  open();
  expect(await screen.findByRole("button", { name: "Continue" })).toBeTruthy();
  expect(screen.queryByText(SENTENCE)).toBeNull();
});
