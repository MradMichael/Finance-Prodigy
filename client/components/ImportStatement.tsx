"use client";

import { useState, useRef, useEffect } from "react";
import { useDialogFocus } from "./useDialogFocus";
import { useDismiss } from "./useDismiss";
import { useScrollFocus } from "./useScrollFocus";
import type { LocalFinancials, PeriodClose, StoredCard, StoredTransaction, TrackedBalance } from "../lib/localData";
import { uid, todayISO, matchCategoryRule, activeTransactions, reanchorTrackedBalance, MONEY_MAX_USD, saveCard as storeCard, rateOn, moneyEquals, statementBalanceIn, statementAgainst, localDayEndInstant, fmtDate, closeInForceOn } from "../lib/localData";
import { trackedBalanceExpectedAsOf } from "../lib/computeDashboard";
import { closeLabelLong } from "../lib/period";
import { useTheme } from "../contexts/ThemeContext";
import { Label, FocusInput, MoneyInput, PrimaryBtn, DateFieldDMY } from "./form/Primitives";
import { plainDigits, typedPlain } from "../lib/digits";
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
import { fmtCur } from "./screens/shared";
import { t, tn } from "../lib/words";

/** PWA P3, owner-approved wording (2026-11-05): a statement can't be read for want of a connection. */
export const importNeedsNetwork = () => t("Reading a statement needs an internet connection right now. Connect, then try again. Nothing was imported.");

/** What the import says about the card's Balance Check (docs/plans/import-keeps-newer-balance.md; drafts for the owner's word). */
const BALANCE_TEXT = {
  newer: (name: string, setOn: string, statementDay: string) =>
    t("{name}'s Balance Check stays as it is: it was set on {date}, after this statement's closing date, {closing}.", { name, date: fmtDate(setOn), closing: fmtDate(statementDay) }),
  closed: (name: string, setOn: string) =>
    t("{name}'s Balance Check stays as it is: it was set when you closed the cycle that ended on {date}, this statement's closing date.", { name, date: fmtDate(setOn) }),
  updated: (name: string, amount: number, statementDay: string) => " " + t("{name}'s Balance Check is now {amount}, as of {date}.", { name, amount: fmtCur(amount, "USD"), date: fmtDate(statementDay) }),
  unchanged: (name: string) => " " + t("{name}'s Balance Check wasn't changed.", { name }),
} as const;

/** What the review says about rows dated in a closed cycle (docs/plans/import-names-closed-cycle.md; a draft for the owner's word). */
const CLOSED_CYCLE_SENTENCE = (rows: number, cycle: string) =>
  tn(rows, "{n} of these is dated in {cycle}, a cycle you've closed. Importing it changes that cycle's totals.",
    "{n} of these are dated in {cycle}, a cycle you've closed. Importing them changes that cycle's totals.", { cycle });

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
  { value: "NEEDS", get label() { return t("Needs"); } },
  { value: "WANTS", get label() { return t("Wants"); } },
  { value: "SAVINGS", get label() { return t("Savings"); } },
];

export default function ImportStatement({
  financials, onImport, onDone, onClose,
}: {
  financials: LocalFinancials;
  onImport: (patch: Partial<LocalFinancials>) => void;
  /** What was imported, and what became of the card's Balance Check, in words. */
  onDone?: (message: string) => void;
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
      setError(importNeedsNetwork());
      setStep("error");
      return;
    }
    try {
      const items = await extractPositionedText(file, () => cancelledRef.current);
      if (cancelledRef.current) return;
      const result = parseNeoStatement(items);

      if (result.noRowsFound) {
        setError(t("Couldn't find any purchases in this file. Is it a Neo by Bank Audi statement?"));
        setStep("error");
        return;
      }
      if (result.transactions.length === 0) {
        setError(t("This statement parsed fine, but it has no purchases to import for this period. Nothing to do here."));
        setStep("error");
        return;
      }
      // DD-15, part A (owner's pick, 18 Dec 2026: refuse): every row is written in dollars, so a lira statement would
      // record L£4,475,000 as $4,475,000. Refused until lira statements can be imported properly.
      if (looksLikeLiraStatement(result.transactions)) {
        setError(t("These amounts look like Lebanese lira. ESSA can only import dollar statements for now, so nothing was imported."));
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
        setError(t("This PDF is too long to be a bank statement. Double-check it's the right file."));
      } else if (e instanceof LoadTimeoutError) {
        setError(t("This file took too long to open. It may be corrupted. Try re-exporting the statement PDF and uploading it again."));
      } else if (await readerNeedsNetwork()) {
        // PWA P3: the connection went while reading; the file isn't the problem.
        if (cancelledRef.current) return;
        setError(importNeedsNetwork());
      } else {
        setError(t("Couldn't read this PDF. Make sure it's a real statement file, not a scanned image."));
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

  /** The card picked; a new card whose four digits a held card has is that card (saveCard's rule). */
  const chosenCardId = () => (cardChoice === "new"
    ? storeCard(financials.cards, "Other", newCardLast4, new Date(), newCardLabel)?.card.id
    : cardChoice);

  // DI-04: a row is held already when the chosen card has an active transaction on its date for its
  // amount (dollars: statement import is dollars only). The same description too (normalized):
  // "Possible duplicate". A different one: "possibly the same", since the person may have renamed it.
  // Either starts unticked. A new card whose four digits a held card has is that card (saveCard's rule).
  // A deleted entry doesn't match: a re-import of a line deliberately deleted comes back in.
  function matchToCard() {
    const cardId = chosenCardId();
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

  // The statement's own closing day: that's when its closing balance was true, not whenever the file is imported.
  const balanceDay = closingBalanceDate ?? todayISO();
  /** The card's balance, and whether the statement's may replace it; null when the card has none yet. */
  function heldBalance(cardId: string | undefined) {
    const tb = financials.trackedBalances.find((b) => b.cardId === cardId);
    return tb ? { tb, against: statementAgainst(tb, balanceDay, financials.periodCloses) } : null;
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

    const held = heldBalance(card.id);
    let balanceSaid = held && closingBalance !== null ? BALANCE_TEXT.unchanged(held.tb.name) : "";
    const replace = (tb: TrackedBalance) => financials.trackedBalances.map((b) => (b.id === tb.id ? tb : b));

    if (closingBalance !== null && held?.against.balance === "closed") {
      // The balance was counted at the end of this same day, so the day's rows are inside it (isAfterBalanceBaseline).
      patch.trackedBalances = replace({ ...held.tb, startingImportId: importId });
    } else if (addBalanceCheck && closingBalance !== null && held?.against.balance !== "newer") {
      // AUD-02 (external audit, 2026-08-28): expectedAtCheckUSD comes from what was ACTUALLY imported, against a view
      // of the account that includes the new rows. A row left unticked shows as a real gap; the bank's figure taken as
      // expected would always match. It's the figure as of the statement's day: entries after it aren't in the
      // closing balance, so counting them would read as a gap that isn't there.
      const patchedFinancials: LocalFinancials = { ...financials, transactions: patch.transactions! };
      const expectedThen = (tb: TrackedBalance) => trackedBalanceExpectedAsOf(tb, patchedFinancials, localDayEndInstant(balanceDay));
      if (held) {
        // 2.4.53 -- the same "confirm what you actually have" moment as Balance Check's Update, from a statement;
        // asOf pins it to the statement's own closing day.
        // Session 24, item 3 (CUR-02): the statement is in dollars; a balance in another currency takes it in its own, at
        // that day's rate (statementBalanceIn). One with no rate that day isn't re-anchored, rather than storing the
        // dollar figure as its own.
        const native = statementBalanceIn(patchedFinancials, closingBalance, held.tb.currency, balanceDay);
        if (native !== null) {
          patch.trackedBalances = replace(reanchorTrackedBalance(held.tb, native, expectedThen(held.tb), rateOn(patchedFinancials, balanceDay), balanceDay, importId));
          balanceSaid = BALANCE_TEXT.updated(held.tb.name, closingBalance, balanceDay);
        }
      } else {
        const fresh: TrackedBalance = {
          id: uid(), name: card.label, paymentMethod: "card", cardId: card.id,
          startingBalance: closingBalance, startingDate: balanceDay, currency: "USD",
          actualBalance: closingBalance, actualBalanceDate: balanceDay, startingImportId: importId,
        };
        patch.trackedBalances = [...financials.trackedBalances, { ...fresh, expectedAtCheckUSD: expectedThen(fresh) }];
        balanceSaid = BALANCE_TEXT.updated(fresh.name, closingBalance, balanceDay);
      }
    }

    onImport(patch);
    onDone?.(tn(newTransactions.length, "Imported {n} transaction.", "Imported {n} transactions.") + balanceSaid);
    onClose();
  }

  const included = rows.filter((r) => r.include && isRowValid(r));
  const includedCount = included.length;
  /** The rows to import that change a closed cycle, by close, the earliest first. */
  const inClosed = new Map<PeriodClose, number>();
  for (const r of [...included].sort((a, b) => a.date.localeCompare(b.date))) {
    const c = closeInForceOn(financials.periodCloses, r.date);
    if (c) inClosed.set(c, (inClosed.get(c) ?? 0) + 1);
  }
  const closedText = inClosed.size === 0 ? ""
    : [...[...inClosed].map(([c, n]) => CLOSED_CYCLE_SENTENCE(n, closeLabelLong(c))), t("Untick any you don't want.")].join(" ");
  const reviewed = step === "review" && closingBalance !== null ? heldBalance(chosenCardId()) : null;
  const keptText = !reviewed || reviewed.against.balance === "older" ? null
    : reviewed.against.balance === "closed" ? BALANCE_TEXT.closed(reviewed.tb.name, reviewed.against.setOn)
      : BALANCE_TEXT.newer(reviewed.tb.name, reviewed.against.setOn, balanceDay);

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
        aria-label={t("Import statement")}
        className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl p-6 shadow-2xl"
        style={{ background: T.panel, border: `1px solid ${T.line}` }}
      >
        <div className="flex items-center justify-between mb-4">
          <div>
            <p className="text-[10px] uppercase tracking-widest font-semibold" style={{ color: T.brass }}>{t("Import statement")}</p>
            <h2 className="text-lg mt-1" style={{ color: T.text, fontFamily: "Spectral, Georgia, serif" }}>
              {step === "review" ? t("Review before importing") : t("Neo by Bank Audi")}
            </h2>
          </div>
          <button onClick={onClose} aria-label={t("Close import dialog")} className="text-sm px-2" style={{ color: T.mute }}>✕</button>
        </div>

        {step === "pick" && (
          <div className="text-center py-10">
            <p className="text-xs mb-4" style={{ color: T.mute }}>
              {t("Upload a PDF statement. Everything is parsed in your browser, the file never leaves your device.")}
            </p>
            <label
              className="inline-block px-5 py-3 rounded-xl text-sm font-semibold cursor-pointer transition-all hover:opacity-90"
              style={{ background: T.jade, color: T.ink }}
            >
              {t("Choose PDF file")}
              <input
                type="file" accept="application/pdf" className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); }}
              />
            </label>
          </div>
        )}

        {step === "parsing" && (
          <div className="text-center py-10">
            <p className="text-sm" style={{ color: T.mute }}>{t("Reading statement…")}</p>
          </div>
        )}

        {step === "error" && (
          <div className="text-center py-10">
            <p className="text-sm mb-4" style={{ color: T.coral }}>{error}</p>
            <button onClick={() => setStep("pick")} className="text-xs underline" style={{ color: T.mute }}>{t("Try another file")}</button>
          </div>
        )}

        {step === "card" && (
          <div className="space-y-4">
            <p className="text-xs" style={{ color: T.mute }}>
              {t("Which card/account should these {n} purchases be logged against?", { n: rows.length })}
              {skippedTransferCount > 0 && ` (${tn(skippedTransferCount, "{n} account top-up transfer skipped, not spending.", "{n} account top-up transfers skipped, not spending.")})`}
            </p>
            {financials.cards.length > 0 && (
              <div>
                <Label>{t("Existing card")}</Label>
                <select
                  value={cardChoice} onChange={(e) => setCardChoice(e.target.value)}
                  className="w-full rounded-xl px-3 py-2.5 text-sm"
                  style={{ background: T.panelSoft, border: `1px solid ${T.line}`, color: T.text }}
                >
                  {financials.cards.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                  <option value="new">{t("+ New card")}</option>
                </select>
              </div>
            )}
            {cardChoice === "new" && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>{t("Label")}</Label>
                  <FocusInput value={newCardLabel} onChange={(e) => setNewCardLabel(e.target.value)} placeholder="NEO USD" />
                </div>
                <div>
                  <Label>{t("Last 4 digits")}</Label>
                  <FocusInput
                    value={newCardLast4} maxLength={4} inputMode="numeric"
                    onChange={(e) => setNewCardLast4(typedPlain(e.target, plainDigits).replace(/\D/g, "").slice(0, 4))}
                    placeholder="0005"
                  />
                </div>
              </div>
            )}
            <PrimaryBtn
              onClick={() => { matchToCard(); setStep("review"); }}
              disabled={cardChoice === "new" && !/^\d{4}$/.test(newCardLast4)}
            >
              {t("Continue")}
            </PrimaryBtn>
          </div>
        )}

        {step === "review" && (
          <div className="space-y-4">
            <p className="text-xs" style={{ color: T.mute }}>
              {t("{n} of {total} selected.", { n: includedCount, total: rows.length })}
              {unmatchedRefundCount > 0 && " " + tn(unmatchedRefundCount, "{n} refund in this statement had no matching purchase to net against, so it wasn't imported.",
                "{n} refunds in this statement had no matching purchase to net against, so they weren't imported.")}
              {unparsedAmountCount > 0 && " " + tn(unparsedAmountCount, "{n} row had an amount in an unexpected format and couldn't be read. Check the statement for anything missing.",
                "{n} rows had an amount in an unexpected format and couldn't be read. Check the statement for anything missing.")}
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
                      {!r.include && <p><span className="flex-shrink-0 text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded-full inline-block" style={{ background: T.mute + "18", color: T.mute }}>{t("Not imported")}</span></p>}
                      {r.isDuplicate && (
                        <p className="text-[10px] font-semibold" style={{ color: T.coral }}>
                          {t("Possible duplicate: same date, amount, and description as a transaction you already have. Left unchecked; check the box above if it's actually a separate purchase.")}
                        </p>
                      )}
                      {r.possiblySame && (
                        // DI-04 (session 30): wording approved by the owner, merged in session 31.
                        <p className="text-[10px] font-semibold" style={{ color: T.coral }}>
                          {t("Possibly the same: a transaction on this card has the same date and amount, with a different description. Left unchecked; check the box above if it's a separate purchase.")}
                        </p>
                      )}
                      {r.include && !isRowValid(r) && (
                        <p className="text-[10px] font-semibold" style={{ color: T.coral }}>{t("Enter a valid amount. This row won't be imported as-is.")}</p>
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
                          aria-label={t("Category")}
                          className="w-full rounded-xl px-3 py-2 text-sm"
                          style={{ background: T.panel, border: `1px solid ${T.line}`, color: T.text }}
                        >
                          <option value="">{t("No category")}</option>
                          <CategoryOptions customCategories={financials.customCategories} />
                        </select>
                      </div>
                      {(financials.trips ?? []).length > 0 && (
                        <select value={tripOf(r)} onChange={(e) => updateRow(r.key, { tripPick: e.target.value })} aria-label={t("Trip")}
                          className="w-full rounded-xl px-3 py-2 text-sm" style={{ background: T.panel, border: `1px solid ${T.line}`, color: T.text }}>
                          <option value="">{t("No trip")}</option>
                          {[...(financials.trips ?? [])].sort((a, b) => b.startDate.localeCompare(a.startDate)).map((trip) => <option key={trip.id} value={trip.id}>{trip.name}</option>)}
                        </select>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Always in place, empty with nothing to say, so a screen reader hears it change. */}
            <p role="status" aria-label={t("Closed cycles")} className={closedText ? "text-xs font-semibold" : "sr-only"} style={{ color: T.brass }}>{closedText}</p>
            {keptText && <p className="text-xs" style={{ color: T.mute }}>{keptText}</p>}
            {closingBalance !== null && !keptText && (
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input type="checkbox" checked={addBalanceCheck} onChange={(e) => setAddBalanceCheck(e.target.checked)} className="mt-0.5" />
                <span className="text-xs" style={{ color: T.mute }}>
                  {t("Also update this card's Balance Check with the statement's closing balance ({amount}).", { amount: fmtCur(closingBalance, "USD") })}
                </span>
              </label>
            )}

            <PrimaryBtn onClick={commit} disabled={includedCount === 0 || rows.some((r) => r.include && overLimit(r.amount, MONEY_MAX_USD)) /* TODO 152, PR C (M9) */}>{tn(includedCount, "Import {n} transaction", "Import {n} transactions")}</PrimaryBtn>
          </div>
        )}
      </div>
    </div>
  );
}
