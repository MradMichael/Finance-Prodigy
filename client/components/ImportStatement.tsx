"use client";

import { useState, useRef, useEffect } from "react";
import { useDialogFocus } from "./useDialogFocus";
import { useDismiss } from "./useDismiss";
import { useScrollFocus } from "./useScrollFocus";
import type { LocalFinancials, StoredCard, StoredTransaction, TrackedBalance } from "../lib/localData";
import { uid, todayISO, matchCategoryRule, activeTransactions, reanchorTrackedBalance, MONEY_MAX_USD, saveCard as storeCard, rateOn, moneyEquals, statementBalanceIn } from "../lib/localData";
import { trackedBalanceExpected } from "../lib/computeDashboard";
import { useTheme } from "../contexts/ThemeContext";
import { Label, FocusInput, MoneyInput, PrimaryBtn, DateFieldDMY } from "./form/Primitives";
import { extractPositionedText, readerNeedsNetwork, TooManyPagesError, CancelledError, LoadTimeoutError } from "../lib/statementImport/pdfText";
import {
  parseNeoStatement, normalizeDescription, guessAccountLast4,
  type ParsedTransaction, type Bucket,
} from "../lib/statementImport/neoBankAudiParser";
import { looksLikeLiraStatement } from "../lib/statementImport/currencyGuess";
import { guessBucket } from "../lib/statementImport/categorize";
import CategoryOptions from "./form/CategoryOptions";
import { suggestedTripId } from "../lib/trips";
import { parseAmount, overLimit } from "../lib/amount";

/** PWA P3, owner-approved wording (2026-11-05): a statement can't be read for want of a connection. */
export const IMPORT_NEEDS_NETWORK = "Reading a statement needs an internet connection right now. Connect, then try again. Nothing was imported.";

type Step = "pick" | "parsing" | "error" | "card" | "review";

interface ReviewRow {
  key: string;
  include: boolean;
  date: string;
  description: string;
  amount: string;
  bucket: Bucket;
  category: string;
  isDuplicate: boolean;
  /** DI-04 (owner, session 30): the same date and amount on this card, with a different description. */
  possiblySame: boolean;
  /** Session 22, item 1b: the row's Trip as picked; null follows its date (a trip holding it, else none). */
  tripPick: string | null;
}

const BUCKET_OPTIONS: { value: Bucket; label: string }[] = [
  { value: "NEEDS", label: "Needs" },
  { value: "WANTS", label: "Wants" },
  { value: "SAVINGS", label: "Savings" },
];

export default function ImportStatement({
  financials, onImport, onClose,
}: {
  financials: LocalFinancials;
  onImport: (patch: Partial<LocalFinancials>) => void;
  onClose: () => void;
}) {
  const T = useTheme();
  const dialogRef = useRef<HTMLDivElement>(null);
  const rowsScrollRef = useScrollFocus(); // A11Y-05
  useDialogFocus(dialogRef, true, onClose); // A11Y-02: focus in, Tab kept inside; Escape closes it wherever the focus is (TODO 146)
  const dismiss = useDismiss(dialogRef, onClose); // TODO 146: a tap outside, and Back
  const [step, setStep] = useState<Step>("pick");
  const [error, setError] = useState<string | null>(null);
  const [closingBalance, setClosingBalance] = useState<number | null>(null);
  const [closingBalanceDate, setClosingBalanceDate] = useState<string | null>(null);
  const [unmatchedRefundCount, setUnmatchedRefundCount] = useState(0);
  const [skippedTransferCount, setSkippedTransferCount] = useState(0);
  const [unparsedAmountCount, setUnparsedAmountCount] = useState(0);
  const cancelledRef = useRef(false);

  // Card step
  const [cardChoice, setCardChoice] = useState<string>(financials.cards[0]?.id ?? "new");
  const [newCardLabel, setNewCardLabel] = useState("NEO USD");
  const [newCardLast4, setNewCardLast4] = useState("");

  // Review step
  const [rows, setRows] = useState<ReviewRow[]>([]);
  const [addBalanceCheck, setAddBalanceCheck] = useState(true);

  // Stops an in-flight parse from doing (or reporting) further work once the
  // modal's gone — otherwise closing mid-parse either wastes CPU on a result
  // nobody will see, or worse, calls setState on an unmounted component.
  // Resetting to false on the setup side (not just true on cleanup) matters:
  // React 18 StrictMode (on by default in Next dev) mounts, runs this
  // effect's cleanup, then re-runs setup once as a one-time dev-only check —
  // a cleanup-only effect would leave cancelledRef permanently true after
  // that simulated cycle, marking every real parse "cancelled" before it
  // even starts. Re-arming on setup undoes that.
  useEffect(() => {
    cancelledRef.current = false;
    return () => { cancelledRef.current = true; };
  }, []);

  async function handleFile(file: File) {
    setStep("parsing");
    setError(null);
    // PWA P3: offline without the saved reader, say so before reading anything (it would fail, blaming the file).
    if (await readerNeedsNetwork()) {
      if (cancelledRef.current) return;
      setError(IMPORT_NEEDS_NETWORK);
      setStep("error");
      return;
    }
    try {
      const items = await extractPositionedText(file, () => cancelledRef.current);
      if (cancelledRef.current) return;
      const result = parseNeoStatement(items);

      if (result.noRowsFound) {
        setError("Couldn't find any purchases in this file. Is it a Neo by Bank Audi statement?");
        setStep("error");
        return;
      }
      if (result.transactions.length === 0) {
        setError("This statement parsed fine, but it has no purchases to import for this period. Nothing to do here.");
        setStep("error");
        return;
      }
      // DD-15, part A (owner's pick, 18 Dec 2026: refuse): every row is written in dollars, so a lira statement would
      // record L£4,475,000 as $4,475,000. Refused until lira statements can be imported properly.
      if (looksLikeLiraStatement(result.transactions)) {
        setError("These amounts look like Lebanese lira. ESSA can only import dollar statements for now, so nothing was imported.");
        setStep("error");
        return;
      }

      const guessedLast4 = guessAccountLast4(items);
      if (guessedLast4) setNewCardLast4(guessedLast4);

      setClosingBalance(result.closingBalance);
      setClosingBalanceDate(result.closingBalanceDate);
      setUnmatchedRefundCount(result.unmatchedRefunds.length);
      setSkippedTransferCount(result.skippedTransferCount);
      setUnparsedAmountCount(result.unparsedAmountCount);
      // Phase 2.6.3b: dedup against active transactions only -- a
      // deliberately-deleted entry shouldn't silently suppress a legitimate
      // re-import of the same real bank line.
      setRows(buildReviewRows(result.transactions));
      setStep("card");
    } catch (e) {
      if (cancelledRef.current || e instanceof CancelledError) return;
      if (e instanceof TooManyPagesError) {
        setError("This PDF is too long to be a bank statement. Double-check it's the right file.");
      } else if (e instanceof LoadTimeoutError) {
        setError("This file took too long to open. It may be corrupted. Try re-exporting the statement PDF and uploading it again.");
      } else if (await readerNeedsNetwork()) {
        // PWA P3: the connection went while reading; the file isn't the problem.
        if (cancelledRef.current) return;
        setError(IMPORT_NEEDS_NETWORK);
      } else {
        setError("Couldn't read this PDF. Make sure it's a real statement file, not a scanned image.");
      }
      setStep("error");
    }
  }

  // DI-04 (owner, session 30, DECISIONS_PENDING entry 7 (a)): rows are matched against what's held
  // on the card they're imported to (matchToCard, when the card is chosen), not here: the card isn't
  // known yet when the statement is read.
  function buildReviewRows(parsed: ParsedTransaction[]): ReviewRow[] {
    return parsed.map((t) => {
      return {
        key: uid(),
        include: true,
        date: t.date,
        description: t.description,
        amount: String(t.amount),
        bucket: guessBucket(t.description),
        // "If null only" doesn't really apply here -- an imported row has no
        // prior category to protect, so a rule match always fills it in as
        // the starting point (still editable per row before committing).
        category: matchCategoryRule(t.description, financials.categoryRules) ?? "",
        isDuplicate: false,
        possiblySame: false,
        tripPick: null,
      };
    });
  }

  // DI-04: a row is held already when the chosen card has an active transaction on its date for its
  // amount (dollars: statement import is dollars only). The same description too (normalized):
  // "Possible duplicate". A different one: "possibly the same", since the person may have renamed it.
  // Either starts unticked. A new card whose four digits a held card has is that card (saveCard's rule).
  // A deleted entry doesn't match: a re-import of a line deliberately deleted comes back in.
  function matchToCard() {
    const cardId = cardChoice === "new"
      ? storeCard(financials.cards, "Other", newCardLast4, new Date(), newCardLabel)?.card.id
      : cardChoice;
    const onCard = activeTransactions(financials.transactions)
      .filter((e) => e.paymentMethod === "card" && e.cardId === cardId && (e.currency ?? "USD") === "USD");
    setRows((rs) => rs.map((r) => {
      const amount = parseAmount(r.amount);
      const same = amount === null ? [] : onCard.filter((e) => e.date === r.date && e.amount !== null && moneyEquals(e.amount, amount)); // TODO 152, PR B: a missing amount matches nothing
      const isDuplicate = same.some((e) => normalizeDescription(e.description) === normalizeDescription(r.description));
      const possiblySame = !isDuplicate && same.length > 0;
      return { ...r, isDuplicate, possiblySame, include: !isDuplicate && !possiblySame };
    }));
  }

  function updateRow(key: string, patch: Partial<ReviewRow>) {
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }

  // The single source of truth for "will this row actually be imported" —
  // used for both the displayed count and commit()'s own filter, so the
  // button's promised count and what actually gets saved can never diverge.
  const tripOf = (r: ReviewRow) => r.tripPick ?? suggestedTripId(financials.trips ?? [], r.date) ?? "";

  function isRowValid(r: ReviewRow): boolean {
    return (parseAmount(r.amount) ?? 0) > 0;
  }

  function commit() {
    let card: StoredCard;
    let cards = financials.cards;
    if (cardChoice === "new") {
      // Plan H 5c: the shared saveCard. A card already held with these four digits is reused, its own label kept.
      const saved = storeCard(financials.cards, "Other", newCardLast4, new Date(), newCardLabel);
      if (!saved) return;
      ({ card, cards } = saved);
    } else {
      const existing = financials.cards.find((c) => c.id === cardChoice);
      if (!existing) return;
      card = existing;
    }

    // Hardcoded USD, no rate needed -- statement import doesn't support an
    // LBP source today, so there's no currency to capture a rate against.
    const importedAt = new Date().toISOString();
    // DI-20 (session 30): this import's id, on each row it brings and on the balance it sets.
    const importId = uid();
    const newTransactions: StoredTransaction[] = rows
      .filter((r) => r.include && isRowValid(r))
      .map((r) => ({
        id: uid(),
        amount: parseAmount(r.amount)!, // isRowValid
        currency: "USD" as const,
        bucket: r.bucket,
        description: r.description,
        date: r.date,
        paymentMethod: "card" as const,
        cardId: card.id,
        cardLabel: card.label,
        createdAt: importedAt, updatedAt: importedAt, statementImportId: importId,
        ...(r.category ? { category: r.category } : {}),
        ...(tripOf(r) ? { tripId: tripOf(r) } : {}),
      }));

    if (newTransactions.length === 0) return;

    const patch: Partial<LocalFinancials> = {
      transactions: [...newTransactions, ...financials.transactions],
      cards,
    };

    if (addBalanceCheck && closingBalance !== null) {
      // The statement's own closing-balance date -- that's when this figure
      // was actually true, not whenever the user happens to get around to
      // importing the file (which could be days or weeks later, and would
      // otherwise make computeDashboard.ts's balance check treat every
      // transaction logged in between as "already reflected," producing a
      // false mismatch or masking a real one).
      const balanceDate = closingBalanceDate ?? todayISO();
      const existingTB = financials.trackedBalances.find((tb) => tb.cardId === card.id);
      // AUD-02 (external audit, 2026-08-28): expectedAtCheckUSD used to be
      // set to the bank's raw closing balance unconditionally -- correct
      // ONLY if every statement row actually got imported. A row left
      // unchecked (e.g. trusting the "possible duplicate" auto-detection,
      // which can be wrong) is silently excluded from newTransactions
      // while expectedAtCheckUSD kept claiming the full closing balance
      // was already accounted for -- Balance Check, the one feature built
      // to catch exactly this kind of gap, would report a guaranteed clean
      // match regardless of whether one actually existed. Computed instead
      // from what was ACTUALLY imported (trackedBalanceExpected, the same
      // formula computeDashboard.ts's own balanceChecks uses), against a
      // patched view of financials that includes the new transactions --
      // an excluded row now correctly produces a real, visible discrepancy.
      const patchedFinancials: LocalFinancials = { ...financials, transactions: patch.transactions! };
      // 2.4.53 -- re-anchoring an EXISTING tracked card's baseline is the
      // exact same "confirm what you actually have" moment InputPanel's
      // "Update" button handles, just sourced from a bank statement instead
      // of a typed figure; asOf pins both dates to the statement's own
      // closing date, not import time (see the comment this replaced,
      // still true here). A brand-new tracked balance (no existingTB) has
      // nothing to re-anchor from -- it's already correctly seeded fresh.
      let tbPatch: TrackedBalance;
      if (existingTB) {
        // Session 24, item 3 (CUR-02): the statement is in dollars; a lira Balance Check takes it in lira, at the
        // statement's closing day's rate (plan J). The re-anchor stores its figure as the balance's own currency.
        // 9-N phase 3: any currency, through USD at that day's rate (statementBalanceIn); one with no rate that day
        // isn't re-anchored, rather than storing the dollar figure as its own.
        const dayRate = rateOn(patchedFinancials, balanceDate);
        const native = statementBalanceIn(patchedFinancials, closingBalance, existingTB.currency, balanceDate);
        tbPatch = native === null ? existingTB : reanchorTrackedBalance(
          existingTB, native,
          trackedBalanceExpected(existingTB, patchedFinancials),
          dayRate, balanceDate, importId,
        );
      } else {
        const freshTB: TrackedBalance = {
          id: uid(), name: card.label, paymentMethod: "card", cardId: card.id,
          startingBalance: closingBalance, startingDate: balanceDate, currency: "USD",
          actualBalance: closingBalance, actualBalanceDate: balanceDate, startingImportId: importId,
        };
        // AUD-02's fix still applies here too -- compute against what was
        // ACTUALLY imported, not assume the raw closing balance.
        tbPatch = { ...freshTB, expectedAtCheckUSD: trackedBalanceExpected(freshTB, patchedFinancials) };
      }
      patch.trackedBalances = existingTB
        ? financials.trackedBalances.map((tb) => (tb.id === existingTB.id ? tbPatch : tb))
        : [...financials.trackedBalances, tbPatch];
    }

    onImport(patch);
    onClose();
  }

  const includedCount = rows.filter((r) => r.include && isRowValid(r)).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "rgba(0,0,0,0.6)" }}
      {...dismiss}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Import statement"
        className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl p-6 shadow-2xl"
        style={{ background: T.panel, border: `1px solid ${T.line}` }}
      >
        <div className="flex items-center justify-between mb-4">
          <div>
            <p className="text-[10px] uppercase tracking-widest font-semibold" style={{ color: T.brass }}>Import statement</p>
            <h2 className="text-lg mt-1" style={{ color: T.text, fontFamily: "Spectral, Georgia, serif" }}>
              {step === "review" ? "Review before importing" : "Neo by Bank Audi"}
            </h2>
          </div>
          <button onClick={onClose} aria-label="Close import dialog" className="text-sm px-2" style={{ color: T.mute }}>✕</button>
        </div>

        {step === "pick" && (
          <div className="text-center py-10">
            <p className="text-xs mb-4" style={{ color: T.mute }}>
              Upload a PDF statement. Everything is parsed in your browser, the file never leaves your device.
            </p>
            <label
              className="inline-block px-5 py-3 rounded-xl text-sm font-semibold cursor-pointer transition-all hover:opacity-90"
              style={{ background: T.jade, color: T.ink }}
            >
              Choose PDF file
              <input
                type="file" accept="application/pdf" className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); }}
              />
            </label>
          </div>
        )}

        {step === "parsing" && (
          <div className="text-center py-10">
            <p className="text-sm" style={{ color: T.mute }}>Reading statement…</p>
          </div>
        )}

        {step === "error" && (
          <div className="text-center py-10">
            <p className="text-sm mb-4" style={{ color: T.coral }}>{error}</p>
            <button onClick={() => setStep("pick")} className="text-xs underline" style={{ color: T.mute }}>Try another file</button>
          </div>
        )}

        {step === "card" && (
          <div className="space-y-4">
            <p className="text-xs" style={{ color: T.mute }}>
              Which card/account should these {rows.length} purchases be logged against?
              {skippedTransferCount > 0 && ` (${skippedTransferCount} account top-up transfer${skippedTransferCount === 1 ? "" : "s"} skipped, not spending.)`}
            </p>
            {financials.cards.length > 0 && (
              <div>
                <Label>Existing card</Label>
                <select
                  value={cardChoice} onChange={(e) => setCardChoice(e.target.value)}
                  className="w-full rounded-xl px-3 py-2.5 text-sm"
                  style={{ background: T.panelSoft, border: `1px solid ${T.line}`, color: T.text }}
                >
                  {financials.cards.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                  <option value="new">+ New card</option>
                </select>
              </div>
            )}
            {cardChoice === "new" && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>Label</Label>
                  <FocusInput value={newCardLabel} onChange={(e) => setNewCardLabel(e.target.value)} placeholder="NEO USD" />
                </div>
                <div>
                  <Label>Last 4 digits</Label>
                  <FocusInput
                    value={newCardLast4} maxLength={4} inputMode="numeric"
                    onChange={(e) => setNewCardLast4(e.target.value.replace(/\D/g, "").slice(0, 4))}
                    placeholder="0005"
                  />
                </div>
              </div>
            )}
            <PrimaryBtn
              onClick={() => { matchToCard(); setStep("review"); }}
              disabled={cardChoice === "new" && !/^\d{4}$/.test(newCardLast4)}
            >
              Continue
            </PrimaryBtn>
          </div>
        )}

        {step === "review" && (
          <div className="space-y-4">
            <p className="text-xs" style={{ color: T.mute }}>
              {includedCount} of {rows.length} selected.
              {unmatchedRefundCount > 0 && ` ${unmatchedRefundCount} refund${unmatchedRefundCount === 1 ? "" : "s"} in this statement had no matching purchase to net against, so ${unmatchedRefundCount === 1 ? "it wasn't" : "they weren't"} imported.`}
              {unparsedAmountCount > 0 && ` ${unparsedAmountCount} row${unparsedAmountCount === 1 ? "" : "s"} had an amount in an unexpected format and couldn't be read. Check the statement for anything missing.`}
            </p>

            <div ref={rowsScrollRef} className="space-y-2 max-h-96 overflow-y-auto">
              {rows.map((r) => (
                <div
                  key={r.key}
                  className="rounded-xl p-3"
                  style={{ background: T.panelSoft, border: `1px solid ${r.isDuplicate || r.possiblySame ? T.coral : T.line}` }}
                >
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox" checked={r.include} className="mt-1"
                      onChange={(e) => updateRow(r.key, { include: e.target.checked })}
                    />
                    <div className="flex-1 space-y-2">
                      {/* TODO 162 (owner, 2026-12-07): a "Not imported" chip, not 50% opacity (under 4.5:1). */}
                      {!r.include && <p><span className="flex-shrink-0 text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded-full inline-block" style={{ background: T.mute + "18", color: T.mute }}>Not imported</span></p>}
                      {r.isDuplicate && (
                        <p className="text-[10px] font-semibold" style={{ color: T.coral }}>
                          Possible duplicate: same date, amount, and description as a transaction you already have. Left unchecked; check the box above if it&apos;s actually a separate purchase.
                        </p>
                      )}
                      {r.possiblySame && (
                        // DI-04 (session 30): wording approved by the owner, merged in session 31.
                        <p className="text-[10px] font-semibold" style={{ color: T.coral }}>
                          Possibly the same: a transaction on this card has the same date and amount, with a different description. Left unchecked; check the box above if it&apos;s a separate purchase.
                        </p>
                      )}
                      {r.include && !isRowValid(r) && (
                        <p className="text-[10px] font-semibold" style={{ color: T.coral }}>Enter a valid amount. This row won&apos;t be imported as-is.</p>
                      )}
                      <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2 items-center">
                        <FocusInput value={r.description} onChange={(e) => updateRow(r.key, { description: e.target.value })} />
                        <DateFieldDMY value={r.date} onChange={(iso) => updateRow(r.key, { date: iso })} />
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <MoneyInput value={r.amount} onChange={(v) => updateRow(r.key, { amount: v })} placeholder="0.00" max={MONEY_MAX_USD} />
                        <select
                          value={r.bucket} onChange={(e) => updateRow(r.key, { bucket: e.target.value as Bucket })}
                          className="w-full rounded-xl px-3 py-2 text-sm"
                          style={{ background: T.panel, border: `1px solid ${T.line}`, color: T.text }}
                        >
                          {BUCKET_OPTIONS.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
                        </select>
                        <select
                          value={r.category} onChange={(e) => updateRow(r.key, { category: e.target.value })}
                          aria-label="Category"
                          className="w-full rounded-xl px-3 py-2 text-sm"
                          style={{ background: T.panel, border: `1px solid ${T.line}`, color: T.text }}
                        >
                          <option value="">No category</option>
                          <CategoryOptions customCategories={financials.customCategories} />
                        </select>
                      </div>
                      {(financials.trips ?? []).length > 0 && (
                        <select value={tripOf(r)} onChange={(e) => updateRow(r.key, { tripPick: e.target.value })} aria-label="Trip"
                          className="w-full rounded-xl px-3 py-2 text-sm" style={{ background: T.panel, border: `1px solid ${T.line}`, color: T.text }}>
                          <option value="">No trip</option>
                          {[...(financials.trips ?? [])].sort((a, b) => b.startDate.localeCompare(a.startDate)).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                        </select>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {closingBalance !== null && (
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input type="checkbox" checked={addBalanceCheck} onChange={(e) => setAddBalanceCheck(e.target.checked)} className="mt-0.5" />
                <span className="text-xs" style={{ color: T.mute }}>
                  Also update this card&apos;s Balance Check with the statement&apos;s closing balance (${closingBalance.toFixed(2)}).
                </span>
              </label>
            )}

            <PrimaryBtn onClick={commit} disabled={includedCount === 0 || rows.some((r) => r.include && overLimit(r.amount, MONEY_MAX_USD)) /* TODO 152, PR C (M9) */}>Import {includedCount} transaction{includedCount === 1 ? "" : "s"}</PrimaryBtn>
          </div>
        )}
      </div>
    </div>
  );
}
