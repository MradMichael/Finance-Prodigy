// A statement import never puts an older balance over a newer one (docs/plans/import-keeps-newer-balance.md): a balance set
// after the statement's closing date, or by closing the cycle that ends that day, stays as it is, and the import says so.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import ImportStatement from "./ImportStatement";
import { ThemeProvider } from "../contexts/ThemeContext";
import { computeDashboard } from "../lib/computeDashboard";
import {
  DEFAULT_DATA, DEFAULT_LBP_RATE, planClose, reanchorTrackedBalance, reopenCycle,
  type LocalFinancials, type StoredCard, type StoredTransaction, type TrackedBalance,
} from "../lib/localData";
import { asCycleKey } from "../lib/period";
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
const TB: TrackedBalance = { id: "tb1", name: "Visa", paymentMethod: "card", cardId: "c-visa", currency: "USD", startingBalance: 1500, startingDate: "2026-11-26" };
const PAYDAY = 26;
const ENDED = asCycleKey("2026-11"); // 26 November to 25 December
const base = (o: Partial<LocalFinancials> = {}) =>
  ({ ...DEFAULT_DATA, income: 3000, cycleStartDay: PAYDAY, cards: [VISA], transactions: [], trackedBalances: [TB], ...o }) as LocalFinancials;
const spent = (id: string, amount: number, date: string) =>
  ({ id, amount, currency: "USD", bucket: "WANTS", description: id, date, paymentMethod: "card", cardId: "c-visa", createdAt: `${date}T10:00:00.000Z` }) as StoredTransaction;
const closedAt = (d: LocalFinancials, actual: number, expectedAtClose: number): LocalFinancials =>
  ({ ...d, ...planClose(d, ENDED, [{ tb: d.trackedBalances[0], actual, actualUSD: actual, expectedAtClose }], [], new Date())! });

function statement(closingBalance: number, closingBalanceDate: string, rows = [
  { date: "2026-12-03", description: "Bistro Margaux", amount: 40 },
  { date: "2026-12-16", description: "Spinneys Achrafieh", amount: 60 },
]) {
  const result: ParseResult = { transactions: rows, openingBalance: null, closingBalance, closingBalanceDate, unmatchedRefunds: [], skippedTransferCount: 0, unparsedAmountCount: 0, noRowsFound: false };
  vi.mocked(parseNeoStatement).mockReturnValue(result);
}
async function review(d: LocalFinancials) {
  const onImport = vi.fn<(p: Partial<LocalFinancials>) => void>();
  const onDone = vi.fn<(message: string) => void>();
  const { container } = render(<ThemeProvider><ImportStatement financials={d} onImport={onImport} onDone={onDone} onClose={vi.fn()} /></ThemeProvider>);
  fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [new File(["%PDF"], "s.pdf", { type: "application/pdf" })] } });
  fireEvent.click(await screen.findByRole("button", { name: "Continue" }));
  const button = await screen.findByRole("button", { name: /^Import \d+ transactions?$/ });
  return {
    text: () => document.body.textContent ?? "",
    async commit() {
      fireEvent.click(button);
      await waitFor(() => expect(onImport).toHaveBeenCalled());
      return { after: { ...d, ...onImport.mock.calls[0][0] } as LocalFinancials, said: onDone.mock.calls[0]?.[0] };
    },
  };
}
const TICK = /Also update this card's Balance Check/;
const check = (d: LocalFinancials) => computeDashboard(d).balanceChecks[0];

describe("a statement older than the balance", () => {
  it("leaves a balance set by closing the cycle, and the closed cycle's check still matches", async () => {
    const d = closedAt(base(), 454.5, 454.5);
    expect(check(d).discrepancy).toBe(0); // the premise: it matched when it was closed
    statement(1107.86, "2026-12-20");
    const r = await review(d);
    expect(r.text()).not.toMatch(TICK);
    expect(r.text()).toContain("Visa's Balance Check stays as it is: it was set on 25/12/2026, after this statement's closing date, 20/12/2026.");
    const { after, said } = await r.commit();
    expect(after.trackedBalances[0]).toEqual(d.trackedBalances[0]);
    expect(after.periodCloses).toEqual(d.periodCloses);
    expect(check(after).discrepancy).toBe(0);
    expect(check(after).nowNative).toBe(454.5);
    expect(after.transactions).toHaveLength(2);
    expect(said).toBe("Imported 2 transactions. Visa's Balance Check wasn't changed.");
  });

  it("leaves a balance the person checked since", async () => {
    const checked = reanchorTrackedBalance(TB, 900, 900, DEFAULT_LBP_RATE, new Date(2026, 11, 22, 9, 0).toISOString());
    statement(1107.86, "2026-12-20");
    const r = await review(base({ trackedBalances: [checked] }));
    expect(r.text()).toContain("it was set on 22/12/2026, after this statement's closing date, 20/12/2026.");
    expect((await r.commit()).after.trackedBalances[0]).toEqual(checked);
  });

  it("leaves a starting balance dated after it, one with no clock time on it", async () => {
    const tb = { ...TB, startingBalance: 700, startingDate: "2026-12-21" };
    statement(1107.86, "2026-12-20");
    expect((await (await review(base({ trackedBalances: [tb] }))).commit()).after.trackedBalances[0]).toEqual(tb);
  });
});

describe("a statement that closes on the day the closed cycle ended", () => {
  const rows = [{ date: "2026-12-16", description: "Spinneys Achrafieh", amount: 60 }, { date: "2026-12-25", description: "Bistro Margaux", amount: 40 }];

  it("leaves the balance counted at the close, and doesn't take that day's rows off it again", async () => {
    const d = closedAt(base(), 454.5, 454.5);
    statement(460, "2026-12-25", rows);
    const r = await review(d);
    expect(r.text()).not.toMatch(TICK);
    expect(r.text()).toContain("Visa's Balance Check stays as it is: it was set when you closed the cycle that ended on 25/12/2026, this statement's closing date.");
    const { after } = await r.commit();
    expect(after.trackedBalances[0]).toMatchObject({ actualBalance: 454.5, startingBalance: 454.5, expectedAtCheckUSD: 454.5 });
    expect(check(after).discrepancy).toBe(0);
    expect(check(after).nowNative).toBe(454.5);
  });

  it("reopening the cycle then puts the earlier balance back exactly", async () => {
    const d = closedAt(base(), 454.5, 454.5);
    statement(460, "2026-12-25", rows);
    const { after } = await (await review(d)).commit();
    expect(reopenCycle(after, ENDED, new Date())!.trackedBalances[0]).toStrictEqual(TB);
  });

  it("with that close reopened, the statement updates the balance", async () => {
    const d = { ...base(), ...reopenCycle(closedAt(base(), 454.5, 454.5), ENDED, new Date())! };
    statement(460, "2026-12-25", rows);
    const r = await review(d);
    expect(r.text()).toMatch(TICK);
    expect((await r.commit()).after.trackedBalances[0]).toMatchObject({ actualBalance: 460, startingDate: "2026-12-25" });
  });
});

describe("a statement newer than the balance", () => {
  it("updates it, says so, and compares it with what was expected on the statement's date, not today", async () => {
    // $1,500, less the statement's $100, is $1,400 on the 20th. The $25 on the 24th came after it.
    statement(1400, "2026-12-20");
    const r = await review(base({ transactions: [spent("Later", 25, "2026-12-24")] }));
    expect(r.text()).toMatch(TICK);
    const { after, said } = await r.commit();
    expect(after.trackedBalances[0]).toMatchObject({ actualBalance: 1400, startingDate: "2026-12-20", expectedAtCheckUSD: 1400 });
    expect(check(after).discrepancy).toBe(0);
    expect(check(after).nowNative).toBe(1375);
    expect(said).toBe("Imported 2 transactions. Visa's Balance Check is now $1,400.00, as of 20/12/2026.");
  });

  it("a card's first balance is compared the same way", async () => {
    statement(1400, "2026-12-20");
    const { after } = await (await review(base({ trackedBalances: [], transactions: [spent("Later", 25, "2026-12-24")] }))).commit();
    expect(check(after).discrepancy).toBe(0);
    expect(check(after).nowNative).toBe(1375);
  });

  it("left unticked, nothing changes and the import says that", async () => {
    statement(1400, "2026-12-20");
    const r = await review(base());
    fireEvent.click(screen.getByRole("checkbox", { name: TICK }));
    const { after, said } = await r.commit();
    expect(after.trackedBalances).toEqual([TB]);
    expect(said).toBe("Imported 2 transactions. Visa's Balance Check wasn't changed.");
  });
});
