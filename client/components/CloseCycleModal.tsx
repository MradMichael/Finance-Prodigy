"use client";

import { useState, useRef } from "react";
import { useDialogFocus } from "./useDialogFocus";
import { toUSD, moneyMaxFor, roundMoney, takesLiraToo, type Currency, type LocalFinancials, type TrackedBalance, type PeriodCloseAcknowledgement } from "../lib/localData";
import { currencyMeta } from "../lib/currencyBook";
import { useTheme } from "../contexts/ThemeContext";
import { MoneyInput, Label, FocusInput } from "./form/Primitives";
import { fmtCur, currencySign } from "./screens/shared";
import { parseAmount, overLimit } from "../lib/amount";
import { fixFirstSentence } from "../lib/missingEntries";
import { NotCountedLine } from "./MissingLines";
import { t, tn } from "../lib/words";
import { tx } from "./words";

/**
 * Phase 5a: an adjustment-based row -- the emergency fund, or one debt.
 *
 * Rendered beside the tracked balances but behaving differently, and the
 * difference is deliberate rather than incidental:
 *
 *   * PRE-FILLED with `expected`. The app already knows the derived figure,
 *     so an unchanged account is confirmed by leaving it alone. A tracked
 *     balance cannot do this -- a reanchor always writes -- which is what
 *     keeps the close from getting longer in proportion to the accounts.
 *   * NO acknowledgement. The ack suppresses the Mismatch badge, and these
 *     accounts have no badge to suppress. A control that does nothing
 *     visible is worse than no control (2.4.134).
 *
 * `expected` is in `currency`: USD for the fund, the debt's own currency
 * for a debt. Nothing here converts.
 */
export interface AdjustmentRow {
  /** "ef", or the debt's id. */
  key: string;
  name: string;
  currency: Currency;
  expected: number;
  /** Why the figure is asked for differently -- a debt is read, not counted. */
  hint: string;
  /** PR B2 (E3): the entries whose amount is missing, left out of `expected`; a figure typed here is corrected against it. */
  leftOut?: readonly string[];
}

/** One account's state inside the dialog. */
export interface CloseRow {
  tb: TrackedBalance;
  /**
   * The `expected` figure for this account as of the close, captured before
   * it. USD -- trackedBalanceExpectedAsOf converts the starting balance and
   * every transaction. The row renders it in the its own currency,
   * because the input beside it is native.
   */
  expectedAtClose: number;
  /**
   * This account's baseline is already NEWER than the cycle being closed, so
   * the close records its figures but does not reanchor it. Acknowledgement
   * is not offered either: the ack binds to startingAt plus the frozen
   * discrepancy, and with the baseline unchanged it would clear nothing.
   */
  recordedOnly?: boolean;
  /** TODO 152, PR B3a (E3): the entries left out of `expectedAtClose`, up to the close; a figure typed here is corrected against it. */
  leftOut?: readonly string[];
}

/**
 * The period-close dialog (docs/PERIOD_CLOSE_PLAN.md Phase 2).
 *
 * ONE confirm for every account. 2.4.86 requires the owner to state each
 * account individually -- that is why there is an amount field per row and
 * no "use my last figure" shortcut: a prefilled figure invites blind
 * confirmation, which is the auto-absorb this whole design refuses.
 *
 * The acknowledgement control appears only where there is a gap to explain,
 * and its note is REQUIRED (2.4.124). There is deliberately no bulk
 * "accept all": the per-account note is what makes acknowledging on a
 * schedule structurally impossible rather than merely discouraged.
 */
export default function CloseCycleModal({
  cycleLabel, rows, adjustmentRows, daysLate, rangeEnd, reopenable, reopenUntil, lbpRateAtClose, toUSDAtClose, rates, onCancel, onConfirm,
}: {
  cycleLabel: string;
  rows: CloseRow[];
  /** Whole days between the cycle end and now. 0 on the day after it ended. */
  daysLate: number;
  /** The cycle's last day, already formatted. */
  rangeEnd: string;
  /**
   * Whether the cycle being closed is the close button's (the most recent one that ended), and so reopenable.
   * Passed in rather than inferred from daysLate: a cycle closed from the
   * unclosed list is NOT reopenable, and only the screen knows which is which.
   */
  reopenable: boolean;
  /** The last day it can be reopened, already formatted: the last day of the cycle you're in (canReopen). */
  reopenUntil?: string;
  /**
   * The LBP rate in force for the cycle being closed, chosen by the screen
   * (rateForCycle against the closing key, not the live rate -- a late
   * close states a balance as of the cycle end). One rate, passed in, used
   * for every conversion this dialog does and for the figure it hands back.
   * Choosing it is policy and lives with the screen; applying it is
   * mechanical and lives here.
   */
  lbpRateAtClose: number;
  /**
   * 9-N phase 3: an account's counted amount in USD, at the closing period's rate for its currency (localData's
   * toUSDAtClose), or null when that currency had no rate then. Absent, USD and LBP convert as before (toUSD at
   * lbpRateAtClose).
   */
  toUSDAtClose?: (amount: number, currency: string | undefined) => number | null;
  /** 9-N phase 6: the rates book, so a third currency's amount boxes take $100,000,000 in its own units (moneyMaxFor). */
  rates?: LocalFinancials["rates"];
  /** Phase 5a. Empty when the owner has neither a fund nor an open debt. */
  adjustmentRows: AdjustmentRow[];
  onCancel: () => void;
  onConfirm: (
    entries: { tb: TrackedBalance; actual: number; actualUSD: number; expectedAtClose: number; acknowledgement?: Omit<PeriodCloseAcknowledgement, "acknowledgedAt" | "startingAt"> }[],
    /** Phase 5a, in each row's own currency. The screen plans the adjustments. */
    adjustments: { key: string; counted: number }[],
  ) => void;
}) {
  const T = useTheme();
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(dialogRef, true, onCancel); // A11Y-02: a named modal dialog, focus in and back; U8 (session 32): Escape cancels it
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  // Pre-filled from the derived figure, so an unchanged row is confirmed by
  // not touching it. Seeded once at mount rather than defaulted at read
  // time, so clearing the field is an edit the user can see and correct,
  // not a silent snap back to the app's own number.
  const [adjAmounts, setAdjAmounts] = useState<Record<string, string>>(() =>
    Object.fromEntries(adjustmentRows.map((r) => [r.key, String(r.expected)])),
  );
  const [acked, setAcked] = useState<Record<string, boolean>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});

  const round2 = roundMoney;
  // Owner, session 35 (T6's close part; its note approved the same session). A dollar Cash balance also takes the lira you
  // have, added at the rate this close converts at (lbpRateAtClose, the closing period's own: 2.4.134), to the
  // cent. Either field may be empty, not both.
  const [liraAmounts, setLiraAmounts] = useState<Record<string, string>>({});
  const takesLira = (tb: TrackedBalance) => takesLiraToo(tb, rows.map((r) => r.tb));
  const amountOf = (id: string) => {
    const raw = (amounts[id] ?? "").replace(/,/g, "").trim();
    const tb = rows.find((r) => r.tb.id === id)?.tb;
    const liraRaw = tb && takesLira(tb) ? (liraAmounts[id] ?? "").replace(/,/g, "").trim() : "";
    if (liraRaw === "") return parseAmount(raw) ?? NaN; // NaN: not entered (everyAmountEntered)
    const dollars = raw === "" ? 0 : parseAmount(raw) ?? NaN;
    return round2(dollars + (parseAmount(liraRaw) ?? NaN) / lbpRateAtClose);
  };

  // THREE figures, and keeping them apart is the whole of this fix.
  //
  //   the typed amount   NATIVE  -- it becomes startingBalance
  //   expectedAtClose    USD     -- the ledger converts everything
  //   the stored gap     USD     -- comparable across accounts, and what
  //                                 acknowledgementFor matches against
  //
  // Everything the dialog COMPARES is USD and is labelled USD; the only
  // native figure is the input, and its label names the unit. Rendering the
  // expectation in the account currency instead was tried and dropped: it
  // means multiplying the rounded USD figure back up, and 111.73 x 89,500
  // is 9,999,835 rather than the 10,000,000 baseline it came from. A figure
  // visibly 165 lira off its own source invites exactly the question the
  // row exists to answer.
  // Rounded HERE, once. The threshold, the acknowledgement and the stored
  // record all read this same figure, so they cannot differ by a rounding
  // step -- and a reader can check the record arithmetic by eye, which is
  // the property a record that disagreed with the screen never had.
  const usdAtClose = toUSDAtClose ?? ((amount: number, currency: string | undefined) => toUSD(amount, currency as Currency | undefined, lbpRateAtClose));
  // 9-N phase 3: NaN when the account's currency had no rate at the period's end; such a row can't be counted.
  const actualUSDOf = (r: CloseRow) => {
    const usd = usdAtClose(amountOf(r.tb.id), r.tb.currency);
    return usd === null ? NaN : round2(usd);
  };
  const unpriced = (r: CloseRow) => usdAtClose(1, r.tb.currency) === null;
  // The expected figure in the account's own currency, beside its dollars: the box under it asks for that currency. Turned
  // back from whole cents, so it's "about", and lira goes to the nearest thousand. The comparison stays in dollars.
  const expectedOwn = (r: CloseRow): string | null => {
    const code = r.tb.currency ?? "USD";
    const dollars = code === "USD" ? null : usdAtClose(1_000_000, code);
    if (!dollars) return null;
    const own = (r.expectedAtClose / dollars) * 1_000_000;
    return fmtCur(code === "LBP" ? Math.round(own / 1000) * 1000 : own, code);
  };

  /** What the row prints, what the threshold uses, what the record stores. */
  const gapUSDOf = (r: CloseRow) => {
    const a = amountOf(r.tb.id);
    return isNaN(a) || unpriced(r) ? null : round2(actualUSDOf(r) - r.expectedAtClose);
  };
  /** The badge's own threshold: you can only explain a gap that is being flagged. */
  const hasGap = (r: CloseRow) => {
    if (r.recordedOnly) return false; // nothing to clear, so nothing to offer
    const g = gapUSDOf(r);
    return g != null && Math.abs(g) >= 1;
  };


  const adjOf = (key: string) => parseAmount(adjAmounts[key] ?? "") ?? NaN;
  const everyAmountEntered =
    rows.every((r) => !isNaN(amountOf(r.tb.id)))
    && adjustmentRows.every((r) => !isNaN(adjOf(r.key)));
  // A ticked acknowledgement with an empty or whitespace-only note blocks the
  // close. The note is the mechanism, not a label on it.
  const everyNoteFilled = rows.every((r) => !(acked[r.tb.id] && hasGap(r)) || (notes[r.tb.id] ?? "").trim().length > 0);
  // Phase 5a: a close is possible with NO tracked balances, if there is a
  // fund or a debt to state. The old `rows.length > 0` was the tracked-only
  // assumption in its last remaining place.
  // TODO 152, PR C (M9): no box past its limit, until it's left and cut.
  const anyOver = rows.some((r) => overLimit(amounts[r.tb.id] ?? "", moneyMaxFor(r.tb.currency, lbpRateAtClose, rates)) || (takesLira(r.tb) && overLimit(liraAmounts[r.tb.id] ?? "", moneyMaxFor("LBP", lbpRateAtClose))))
    || adjustmentRows.some((r) => overLimit(adjAmounts[r.key] ?? "", moneyMaxFor(r.currency, lbpRateAtClose, rates)));
  const canClose = (rows.length > 0 || adjustmentRows.length > 0) && everyAmountEntered && everyNoteFilled && !anyOver && !rows.some(unpriced);

  function confirm() {
    if (!canClose) return;
    onConfirm(rows.map((r) => {
      const actual = amountOf(r.tb.id);
      const note = (notes[r.tb.id] ?? "").trim();
      const wants = acked[r.tb.id] && hasGap(r) && note.length > 0;
      return {
        tb: r.tb, actual, actualUSD: actualUSDOf(r), expectedAtClose: r.expectedAtClose,
        // The SAME USD figure the threshold used. acknowledgementFor
        // matches this against balanceChecks[].discrepancy, which is USD;
        // a native figure here never matches, so the note is stored and the
        // badge it was written to clear stays lit. Nothing errors -- the
        // control silently does nothing.
        ...(wants ? { acknowledgement: { note, discrepancy: gapUSDOf(r)! } } : {}),
      };
    }),
    adjustmentRows.map((r) => ({ key: r.key, counted: adjOf(r.key) })),
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.6)" }}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="close-cycle-title"
        className="w-full max-w-md rounded-2xl p-6 shadow-2xl max-h-[90vh] overflow-y-auto"
        style={{ background: T.panel, border: `1px solid ${T.line}` }}
      >
        <p id="close-cycle-title" className="text-[10px] uppercase tracking-widest font-semibold" style={{ color: T.jade }}>{t("Close this cycle")}</p>
        <h2 className="text-lg mt-1 mb-1" style={{ color: T.text, fontFamily: "Spectral, Georgia, serif" }}>{cycleLabel}</h2>
        <p className="text-xs mb-5" style={{ color: T.mute }}>
          {t("State what each account actually holds. This sets its baseline to that figure, as of the cycle's last moment, so past drift stops affecting future checks.")}
          {daysLate > 0 && (
            <>
              {" "}{tx("Closing this {days} after it ended — figures are compared against what the ledger expected on {date}, not today.", {
                days: <strong style={{ color: T.text }}>{tn(daysLate, "{n} day", "{n} days")}</strong>,
                date: <strong style={{ color: T.text }}>{rangeEnd}</strong>,
              })}
            </>
          )}
          {reopenable && (
            <>
              {" "}{reopenUntil ? t("You can reopen it until {date}.", { date: reopenUntil }) : t("You can reopen it until your next payday.")}
            </>
          )}
        </p>

        <div className="space-y-4">
          {rows.map((r) => {
            const gap = gapUSDOf(r);
            const flagged = hasGap(r);
            return (
              <div key={r.tb.id} className="rounded-xl p-3.5 space-y-2" style={{ background: T.ink, border: `1px solid ${T.line}` }}>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-medium" style={{ color: T.text }}>{r.tb.name}</span>
                  <span className="text-[10px]" style={{ color: T.mute }}>{expectedOwn(r) ? t("expected about {own} ({dollars})", { own: expectedOwn(r)!, dollars: fmtCur(r.expectedAtClose, "USD") }) : t("expected {amount}", { amount: fmtCur(r.expectedAtClose, "USD") })}</span>
                </div>
                <Label htmlFor={`close-amt-${r.tb.id}`}>{t("What {name} actually holds ({currency})", { name: r.tb.name, currency: currencyMeta(r.tb.currency ?? "USD").symbol })}</Label>
                <MoneyInput
                  id={`close-amt-${r.tb.id}`}
                  value={amounts[r.tb.id] ?? ""}
                  onChange={(v) => {
                    setAmounts((p) => ({ ...p, [r.tb.id]: v }));
                    // Editing the figure invalidates an acknowledgement made
                    // against the old one -- it was an explanation of a
                    // different number.
                    setAcked((p) => ({ ...p, [r.tb.id]: false }));
                  }}
                  placeholder={t("What you actually have")}
                  max={moneyMaxFor(r.tb.currency, lbpRateAtClose, rates)}
                />
                {takesLira(r.tb) && (
                  <div>
                    <MoneyInput
                      value={liraAmounts[r.tb.id] ?? ""}
                      onChange={(v) => { setLiraAmounts((p) => ({ ...p, [r.tb.id]: v })); setAcked((p) => ({ ...p, [r.tb.id]: false })); }}
                      placeholder={t("Lira you have now (L£)")}
                      max={moneyMaxFor("LBP", lbpRateAtClose)}
                    />
                    <p className="text-[10px] mt-1" style={{ color: T.mute }}>{t("Added to the dollars at the rate for the period being closed.")}</p>
                  </div>
                )}
                {r.leftOut && r.leftOut.length > 0 && (
                  <div className="space-y-1">
                    <NotCountedLine names={r.leftOut} className="text-[10px]" />
                    <p className="text-[10px]" style={{ color: T.mute }}>{fixFirstSentence(r.leftOut)}</p>
                  </div>
                )}
                {unpriced(r) && (
                  // 9-N phase 3. Wording drafted for the owner's approval; no screen makes such an account until phase 4.
                  <p className="text-[10px]" style={{ color: T.coral }}>
                    {t("No {code} rate for the end of this period, so this account can't be counted yet. Add one on the Currency screen.", { code: r.tb.currency ?? "USD" })}
                  </p>
                )}
                {r.recordedOnly && (
                  <p className="text-[10px]" style={{ color: T.brass }}>
                    {t("Recorded only. Your baseline for this account is already later than this cycle, so closing will not move it backwards.")}
                  </p>
                )}
                {gap != null && !r.recordedOnly && (
                  <p className="text-[10px]" style={{ color: flagged ? T.coral : T.jade }}>
                    {flagged
                      ? t("Gap: {amount} unaccounted for.", { amount: fmtCur(Math.abs(gap), "USD") })
                      : t("Matches what you logged.")}
                  </p>
                )}
                {flagged && (
                  <div className="space-y-2 pt-1">
                    <label className="flex items-start gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        aria-label={t("Mark this gap as accounted for")}
                        checked={!!acked[r.tb.id]}
                        onChange={(e) => setAcked((p) => ({ ...p, [r.tb.id]: e.target.checked }))}
                      />
                      <span className="text-[11px]" style={{ color: T.mute }}>{t("Mark this gap as accounted for")}</span>
                    </label>
                    {acked[r.tb.id] && (
                      <div>
                        <Label htmlFor={`ack-note-${r.tb.id}`}>{t("What explains it? (required)")}</Label>
                        <FocusInput
                          id={`ack-note-${r.tb.id}`}
                          value={notes[r.tb.id] ?? ""}
                          onChange={(e) => setNotes((p) => ({ ...p, [r.tb.id]: e.target.value }))}
                          placeholder={t("e.g. cash withdrawal I never logged")}
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {/* Phase 5a: the fund and any open debt. Pre-filled, no
              acknowledgement, and a zero delta writes nothing -- so a row
              that is already right costs one glance, not one typed figure. */}
          {adjustmentRows.map((r) => {
            const entered = adjOf(r.key);
            const delta = isNaN(entered) ? null : Math.round((entered - r.expected) * 100) / 100;
            return (
              <div key={r.key} className="rounded-xl p-3.5 space-y-2" style={{ background: T.ink, border: `1px solid ${T.line}` }}>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-medium" style={{ color: T.text }}>{r.name}</span>
                  <span className="text-[10px]" style={{ color: T.mute }}>{t("on record {amount}", { amount: fmtCur(r.expected, r.currency) })}</span>
                </div>
                <Label htmlFor={`close-adj-${r.key}`}>
                  {r.hint} ({currencySign(r.currency)})
                </Label>
                <MoneyInput
                  id={`close-adj-${r.key}`}
                  value={adjAmounts[r.key] ?? ""}
                  onChange={(v) => setAdjAmounts((p) => ({ ...p, [r.key]: v }))}
                  placeholder={String(r.expected)}
                  max={moneyMaxFor(r.currency, lbpRateAtClose, rates)}
                />
                {r.leftOut && r.leftOut.length > 0 && (
                  <div className="space-y-1">
                    <NotCountedLine names={r.leftOut} className="text-[10px]" />
                    <p className="text-[10px]" style={{ color: T.mute }}>{fixFirstSentence(r.leftOut)}</p>
                  </div>
                )}
                <p className="text-[10px]" style={{ color: delta ? T.coral : T.mute }}>
                  {delta == null
                    ? t("Enter a figure, or leave the one on record.")
                    : delta === 0
                      ? t("Matches what is on record. Nothing will be written.")
                      : delta > 0
                        ? t("Records an adjustment of {amount} up.", { amount: fmtCur(Math.abs(delta), r.currency) })
                        : t("Records an adjustment of {amount} down.", { amount: fmtCur(Math.abs(delta), r.currency) })}
                </p>
              </div>
            );
          })}
        </div>

        {/* Session 52 (owner, R9): the button stayed greyed out with no reason given. Shown only while there is
            something to enter; with nothing to close at all, there is no balance to name. */}
        {!canClose && (rows.length > 0 || adjustmentRows.length > 0) && (
          <p className="text-[11px] mt-5" style={{ color: T.mute }}>
            {t("To close, enter what you actually have for each balance, and a note for any gap you've ticked.")}
          </p>
        )}
        <div className={`flex gap-2 ${!canClose && (rows.length > 0 || adjustmentRows.length > 0) ? "mt-2" : "mt-5"}`}>
          <button
            onClick={confirm}
            disabled={!canClose}
            className="flex-1 px-3 py-2.5 rounded-xl text-sm font-semibold transition-all hover:opacity-90 disabled:opacity-40"
            style={{ background: T.jade, color: T.ink }}
          >
            {t("Close cycle")}
          </button>
          <button onClick={onCancel} className="px-3 py-2.5 rounded-xl text-sm" style={{ color: T.mute }}>
            {t("Cancel")}
          </button>
        </div>
      </div>
    </div>
  );
}
