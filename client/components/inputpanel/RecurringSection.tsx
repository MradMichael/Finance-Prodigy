"use client";

// InputPanel split, S10 (session 55): My Finances' Recurring Payments section, moved here line for line. The
// section's header (title and count) stays in InputPanel; a closed section doesn't build this at all.
import type { Payday } from "../../lib/period";
import { useMemo, useState } from "react";
import type { LocalFinancials, Currency, PaymentMethod, StoredCard, StoredRecurring, RecurringFrequency, makeToUSDLive } from "../../lib/localData";
import { uid, todayISO, fmtDate, lbpRateOf, edited, recordDeletion, moneyMaxFor, FREQ_LABELS, FREQ_MONTHLY, nominalMonthlyEquivalent, isRecurringActive, nextConfirmTarget, isCycleConfirmed, recurringPaidSoFar, remainingInstallments, buildExtraPaymentTx, ledgerCodes, cardUnpicked } from "../../lib/localData";
import { cycleKeyForISO, cycleLabel, type periodNoun } from "../../lib/period";
import type { calendarDayOf } from "../../lib/calendarDay";
import { useTheme } from "../../contexts/ThemeContext";
import { fmtCur } from "../screens/shared";
import { LOGGED_TEXT, loggedEntries } from "../../lib/alreadyLogged";
import { useLoggedLink, LinkedNotice, FoundLine, foundLineId, choiceStyles, type LinkLogged } from "../LoggedLink";
import CategoryOptions from "../form/CategoryOptions";
import { Label, FocusInput, MoneyInput, PrimaryBtn, CurrencyToggle, DateFieldDMY, PaymentMethodPicker } from "../form/Primitives";
import PaidWithDialog from "../PaidWithDialog";
import { PAID_WITH, mustAskPaidWith, paidWithName, pickedPaidWith, savedPaidWith, rememberPaidWith, withPaidWith, type PaidWith } from "../../lib/paidWith";
import { parseAmount, AMOUNT_MISSING, isMissing, overLimit } from "../../lib/amount";
import { MISSING_EDIT } from "../../lib/missing";
import { MissingRowLine, NotCountedLine } from "../MissingLines";

/** Recurring Payments: its form's state. InputPanel calls this, so the state lives there and what is typed survives closing the section, as before the move. */
export function useRecurringForm() {
  // Recurring form
  const [rName,        setRName]        = useState("");
  const [rEmoji,       setREmoji]       = useState("🔁");
  const [rAmount,      setRAmount]      = useState("");
  const [rCurrency,    setRCurrency]    = useState<Currency>("USD");
  const [rFreq,        setRFreq]        = useState<RecurringFrequency>("monthly");
  const [rBucket,      setRBucket]      = useState<"NEEDS" | "WANTS" | "SAVINGS">("NEEDS");
  const [rCategory,    setRCategory]    = useState<string>("");
  const [rPaidWith,    setRPaidWith]    = useState<PaymentMethod | null>(null);
  const [rCardId,      setRCardId]      = useState<string | null>(null);
  const [rStart,       setRStart]       = useState(todayISO());
  const [rEndType,     setREndType]     = useState<"infinite" | "date" | "amount">("infinite");
  const [rEnd,         setREnd]         = useState("");
  const [rTotalAmount, setRTotalAmount] = useState("");
  // Recurring extra payment state
  const [extraRecId,  setExtraRecId]  = useState<string | null>(null);
  const [extraRecAmt, setExtraRecAmt] = useState("");
  // Recurring confirm state (2.4.30, finding A) -- confirmDate defaults to
  // the target cycle's own due date when the form opens, editable to
  // record the date actually paid.
  const [confirmingRecId, setConfirmingRecId] = useState<string | null>(null);
  const [confirmDate,     setConfirmDate]     = useState("");
  return { rName, setRName, rEmoji, setREmoji, rAmount, setRAmount, rCurrency, setRCurrency, rFreq, setRFreq, rBucket, setRBucket, rCategory, setRCategory, rPaidWith, setRPaidWith, rCardId, setRCardId, rStart, setRStart, rEndType, setREndType, rEnd, setREnd, rTotalAmount, setRTotalAmount, extraRecId, setExtraRecId, extraRecAmt, setExtraRecAmt, confirmingRecId, setConfirmingRecId, confirmDate, setConfirmDate };
}

export default function RecurringSection({ financials, update, lbpRate, cards, saveCard, onEdit, BUCKETS, noun, startDay, today, toUSD, onConfirmRecurring, loggingRecurringIds, justConfirmedIds, form, onLinkLogged, onUnlinkLogged }: {
  financials: LocalFinancials;
  update: (patch: Partial<LocalFinancials>) => void;
  lbpRate: number;
  cards: StoredCard[];
  saveCard: (type: StoredCard["type"], last4: string) => StoredCard | null;
  onEdit: (kind: "recurring", id: string) => void;
  BUCKETS: { value: "NEEDS" | "WANTS" | "SAVINGS"; label: string; icon: string; color: string }[];
  noun: ReturnType<typeof periodNoun>;
  startDay: Payday; // TODO 171: the payday log, or one day
  today: ReturnType<typeof calendarDayOf>;
  toUSD: ReturnType<typeof makeToUSDLive>;
  onConfirmRecurring: ((recurringId: string, paidDate?: Date) => void) | undefined;
  loggingRecurringIds: Set<string> | undefined;
  justConfirmedIds: Set<string> | undefined;
  form: ReturnType<typeof useRecurringForm>;
  /** TODO 124: links an entry logged by hand to the cycle instead of logging a new payment ("Already logged"); and its Undo. */
  onLinkLogged?: LinkLogged;
  onUnlinkLogged?: LinkLogged;
}) {
  const T = useTheme();
  const { rName, setRName, rEmoji, setREmoji, rAmount, setRAmount, rCurrency, setRCurrency, rFreq, setRFreq, rBucket, setRBucket, rCategory, setRCategory, rPaidWith, setRPaidWith, rCardId, setRCardId, rStart, setRStart, rEndType, setREndType, rEnd, setREnd, rTotalAmount, setRTotalAmount, extraRecId, setExtraRecId, extraRecAmt, setExtraRecAmt, confirmingRecId, setConfirmingRecId, confirmDate, setConfirmDate } = form;
  // TODO 124 (owner, session 64, item 3): the reminder's "Already logged" in the Confirm payment form. The entry is
  // found for the open form's row only (its own target cycle), so typing elsewhere in My Finances does no extra work.
  const logged = useLoggedLink(onLinkLogged, onUnlinkLogged);
  const confirmingEntry = useMemo(() => {
    if (!confirmingRecId || !onLinkLogged) return null;
    const r = (financials.recurring ?? []).find((x) => x.id === confirmingRecId);
    const target = r ? nextConfirmTarget(r, financials.transactions, financials, today) : null;
    if (!r || !target) return null;
    const dueISO = target.dueDate.toISOString().slice(0, 10);
    const entry = loggedEntries(financials, [{ id: r.id, dueDate: dueISO }])[r.id];
    return entry ? { recurringId: r.id, dueISO, entry } : null;
  }, [confirmingRecId, onLinkLogged, financials, today]);
  const { filled, outlined } = choiceStyles(T);

  const amount = parseAmount(rAmount), total = parseAmount(rTotalAmount);
  function addRecurring() {
    if (!rName.trim() || amount === null || !rStart) return;
    const rec: StoredRecurring = {
      id: uid(), name: rName.trim(), emoji: rEmoji || "🔁",
      amount, currency: rCurrency, frequency: rFreq,
      bucket: rBucket, ...(rCategory ? { category: rCategory } : {}), ...pickedPaidWith(cards, rPaidWith, rCardId), startDate: rStart,
      endDate:     rEndType === "date"   ? (rEnd.trim() || null) : null,
      totalAmount: rEndType === "amount" ? (total || null) : null,
      createdAt: new Date().toISOString(),
    };
    update({ recurring: [...(financials.recurring ?? []), edited(rec)] });
    setRName(""); setRAmount(""); setREmoji("🔁"); setRCategory(""); setRPaidWith(null); setRCardId(null); setRStart(todayISO()); setREnd(""); setRTotalAmount(""); setREndType("infinite");
  }

  function logExtraPayment(rec: StoredRecurring) {
    const amt = parseAmount(extraRecAmt);
    if (!amt || amt <= 0) return;
    if (mustAskPaidWith(rec, cards)) { setAskExtra({ id: rec.id, amount: amt }); return; }
    const tx = buildExtraPaymentTx(rec, amt, lbpRateOf(financials));
    update({ transactions: [tx, ...financials.transactions] });
    setExtraRecId(null); setExtraRecAmt("");
  }
  // An extra payment on a bill that doesn't say how it's paid: asked, then logged with the answer, which the bill keeps.
  const [askExtra, setAskExtra] = useState<{ id: string; amount: number } | null>(null);
  const extraBill = askExtra ? (financials.recurring ?? []).find((r) => r.id === askExtra.id) : undefined;
  function logAskedExtra(way: PaidWith) {
    if (askExtra && extraBill) {
      const tx = buildExtraPaymentTx(withPaidWith(extraBill, way), askExtra.amount, lbpRateOf(financials));
      update({ recurring: rememberPaidWith(financials, extraBill.id, way).recurring, transactions: [tx, ...financials.transactions] });
    }
    setAskExtra(null); setExtraRecId(null); setExtraRecAmt("");
  }

  return (
    <>
      {(() => {
        const recs = financials.recurring ?? [];
        const now  = new Date();
        // Nominal (payment-status-independent) figures -- this section is
        // "what am I committed to," which shouldn't dip to $0 for a bill
        // that's simply already been paid this cycle. Actual spend/budget
        // totals elsewhere keep using monthlyEquivalent, which correctly
        // suppresses a paid cycle to avoid double-counting real spend.
        // CUR-01: each item's figure is in its OWN currency, so convert
        // before adding -- the same toUSD RecurringScreen applies.
        const totalMonthly = recs.reduce((s, r) => s + toUSD(nominalMonthlyEquivalent(r, financials.transactions, financials, now), r.currency), 0);
        return (
          <>
            {recs.length > 0 && (
              <div className="space-y-2 mb-1">
                {recs.map((r) => {
                  const mo     = nominalMonthlyEquivalent(r, financials.transactions, financials, now);
                  const b      = BUCKETS.find((b) => b.value === r.bucket)!;
                  const cur    = r.currency ?? "USD";
                  // 9-N phase 4b: dollars and lira as before ("$" for every other currency, until now); another currency as fmtCur shows it.
                  const amt    = (n: number) => cur === "LBP" || cur === "USD" ? `${cur === "LBP" ? "L£" : "$"}${n.toLocaleString("en-US")}` : fmtCur(n, cur);
                  const target = nextConfirmTarget(r, financials.transactions, financials, today);
                  const paidWith = savedPaidWith(r, cards);
                  // 2.4.112: "ended" is now asked of BOTH bounds, because
                  // isRecurringActive no longer guesses exhaustion from
                  // elapsed time. A capped item is over when the money is
                  // spent -- remainingInstallments returns null then --
                  // and otherwise only when its endDate passes.
                  //
                  // This also closes a bug the old form had in the other
                  // direction: an item paid off EARLY kept reading as live
                  // until the calendar caught up.
                  const ended  = !isRecurringActive(r, now)
                    || (r.totalAmount != null && remainingInstallments(r, financials.transactions, financials, today) === null);
                  const overdue = (target?.overdueCount ?? 0) > 0;
                  // Covers both "confirmed on time" and "confirmed early" (paid ahead of its due date) -- either way still shown as paid.
                  const paidThisCycle = target ? isCycleConfirmed(r, target.dueDate, financials.transactions) : false;
                  const paid   = r.totalAmount ? recurringPaidSoFar(r, financials.transactions, financials) : null;
                  const pct    = paid != null && r.totalAmount ? Math.min(100, (paid / r.totalAmount) * 100) : null;
                  const remaining = !ended ? remainingInstallments(r, financials.transactions, financials, today) : null;
                  const isAddingExtra = extraRecId === r.id;
                  const isConfirming  = confirmingRecId === r.id;
                  const justConfirmed = justConfirmedIds?.has(r.id);
                  const formEntry  = isConfirming && confirmingEntry?.recurringId === r.id ? confirmingEntry : null;
                  const linkedHere = logged.linked?.recurringId === r.id;
                  return (
                    <div key={r.id}>
                      <div
                        className="rounded-xl px-3 py-2.5"
                        style={{
                          background: T.panelSoft,
                          borderLeft: `3px solid ${ended ? T.mute : b.color}`,
                          // TODO 162 (owner, 2026-12-07): an "Ended" chip and muted text, not 50% opacity (under 4.5:1).
                        }}
                      >
                        <div className="flex items-start justify-between gap-2 group">
                          <div className="min-w-0 flex-1">
                            {/* TODO 134 (session 67): a <wbr /> before each badge, so the badges can wrap below the
                                name (with no space between them they wrapped as one word, and at 390 px ran past the
                                name's column and over the edit button); break-words for a single over-long name. */}
                            <p className="text-sm break-words" style={{ color: ended ? T.mute : T.text }}>
                              {r.emoji} {r.name}
                              {ended && <><wbr /><span className="flex-shrink-0 text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded-full ml-1.5" style={{ background: T.mute + "18", color: T.mute }}>Ended</span></>}
                              {!ended && overdue && <><wbr /><span className="ml-1.5 text-[9px] uppercase tracking-wider" style={{ color: T.coral }}>overdue{target!.overdueCount > 1 ? ` ×${target!.overdueCount}` : ""}</span></>}
                              {!ended && !overdue && paidThisCycle && <><wbr /><span className="ml-1.5 text-[9px] uppercase tracking-wider" style={{ color: T.jade }}>✓ paid</span></>}
                              <wbr /><span className="ml-1.5 text-[9px] uppercase tracking-wider px-1 rounded" style={{ background: cur === "LBP" ? T.brass + "22" : T.jade + "15", color: cur === "LBP" ? T.brass : T.jade }}>{cur}</span>
                            </p>
                            <p className="text-[10px] mt-0.5 tabular-nums" style={{ color: T.mute }}>
                              {isMissing(r.amount) ? AMOUNT_MISSING : amt(r.amount)} · {FREQ_LABELS[r.frequency]}
                              <span style={{ color: ended ? T.mute : b.color }}> · {b.label}</span>
                              {paidWith && ` · ${paidWithName(paidWith)}`}
                            </p>
                            {isMissing(r.amount) && <MissingRowLine text={MISSING_EDIT} className="text-[10px] mt-0.5" />}
                            {r.createdAt && (
                              <p className="text-[9px] mt-0.5" style={{ color: T.mute }}>Added {fmtDate(r.createdAt)}</p>
                            )}
                            {r.totalAmount ? (
                              <div className="mt-1.5">
                                <div className="flex justify-between text-[9px] mb-0.5" style={{ color: T.mute }}>
                                  <span>{amt(paid ?? 0)} paid</span>
                                  <span>{amt(r.totalAmount)} total</span>
                                </div>
                                <div className="h-1 rounded-full overflow-hidden" style={{ background: T.line }}>
                                  <div className="h-full rounded-full transition-all" style={{ width: `${pct ?? 0}%`, background: ended ? T.mute : b.color }} />
                                </div>
                                {remaining && (
                                  <p className="text-[9px] mt-1" style={{ color: T.mute }}>
                                    {remaining.count} payment{remaining.count === 1 ? "" : "s"} left · ends {fmtDate(remaining.endsOn.toISOString().slice(0, 10))}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <p className="text-[10px] mt-0.5" style={{ color: T.mute }}>
                                {fmtDate(r.startDate)} → {r.endDate ? fmtDate(r.endDate) : <span style={{ color: T.jade }}>∞ ongoing</span>}
                                {remaining && ` · ${remaining.count} left`}
                              </p>
                            )}
                          </div>
                          <div className="flex flex-col items-end gap-1 flex-shrink-0">
                            {!isMissing(r.amount) && ( // TODO 152: no monthly figure from a missing amount
                            <span className="text-xs font-semibold tabular-nums" style={{ color: ended ? T.mute : b.color }}>
                              {amt(Math.round(mo))}<span className="font-normal" style={{ color: T.mute }}>/mo</span>
                            </span>
                            )}
                            {/* AUDIT 2.4.175 (owner, session 65; session 58's form): the 70% fading moved from this group
                                to its two icon-only buttons (edit, delete), which keep their look (edit 70%, 56% on hover;
                                delete 70%), so "Confirm" and "+extra", 10 px text, reach 4.5:1 in every theme. Those two
                                have no hover fade either: at 80% they fell under 4.5:1 in three themes. "Confirming…"
                                keeps its disabled fade (a disabled control is exempt). */}
                            <div className="flex gap-1.5">
                              <button
                                onClick={() => onEdit("recurring", r.id)}
                                aria-label="Edit recurring payment"
                                className="text-[10px] px-1.5 py-0.5 rounded transition-all glyph-hover"
                                style={{ color: T.mute, border: `1px solid ${T.brass}40` }}
                              >✎</button>
                              {!ended && target && onConfirmRecurring && (
                                <button
                                  onClick={() => { setConfirmingRecId(isConfirming ? null : r.id); setConfirmDate(target.dueDate.toISOString().slice(0, 10)); }}
                                  disabled={loggingRecurringIds?.has(r.id)}
                                  aria-label={`Confirm this ${r.name} payment`}
                                  className="text-[10px] px-1.5 py-0.5 rounded transition-all disabled:opacity-40"
                                  style={{ color: justConfirmed ? T.jade : overdue ? T.coral : T.jade, border: `1px solid ${(justConfirmed ? T.jade : overdue ? T.coral : T.jade)}40` }}
                                >
                                  {loggingRecurringIds?.has(r.id) ? "Confirming…" : justConfirmed ? "Confirmed ✓" : "Confirm"}
                                </button>
                              )}
                              {!ended && !isMissing(r.amount) && ( // TODO 152: no extra payment logged against a missing amount
                                <button
                                  onClick={() => { setExtraRecId(isAddingExtra ? null : r.id); setExtraRecAmt(""); }}
                                  aria-label="Log an extra payment"
                                  className="text-[10px] px-1.5 py-0.5 rounded transition-all"
                                  style={{ color: T.jade, border: `1px solid ${T.jade}40` }}
                                >
                                  +extra
                                </button>
                              )}
                              <button
                                onClick={() => {
                                  if (!confirm("Delete this recurring payment?")) return;
                                  // 2.4.35: every transaction confirmed against this item would
                                  // otherwise keep a permanently dangling recurringId/cycleDate --
                                  // detach both, same as the edit-transaction form's own Detach
                                  // button does deliberately (cycleDate: null, recurringId has no
                                  // sentinel need per its own comment, so undefined). The
                                  // transaction itself is real spend/income and stays.
                                  update({
                                    recurring: recs.filter((x) => x.id !== r.id),
                                    deletedKeys: recordDeletion(financials, "recurring", r.id),
                                    // 2.4.126: extraForRecurringId is cleared here too. It is a
                                    // link to this same item and would dangle exactly the way
                                    // 2.4.35 describes -- but it gets no cycleDate sentinel,
                                    // because an extra payment never settled a cycle to detach
                                    // from. Undefined is the whole of its cleared state.
                                    transactions: financials.transactions.map((t) =>
                                      t.recurringId !== r.id && t.extraForRecurringId !== r.id ? t : {
                                        ...t,
                                        ...(t.recurringId === r.id ? { recurringId: undefined, cycleDate: null } : {}),
                                        ...(t.extraForRecurringId === r.id ? { extraForRecurringId: undefined } : {}),
                                        updatedAt: new Date().toISOString(),
                                      }
                                    ),
                                  });
                                }}
                                aria-label="Delete recurring payment"
                                className="text-xs glyph-hover"
                                style={{ color: T.mute }}
                              >✕</button>
                            </div>
                          </div>
                        </div>
                        {/* Extra payment inline form */}
                        {isAddingExtra && (
                          <div className="mt-2 pt-2 space-y-2" style={{ borderTop: `1px solid ${T.line}` }}>
                            <p className="text-[10px] uppercase tracking-widest font-semibold" style={{ color: T.jade }}>
                              Log extra payment this {noun}
                            </p>
                            <div className="flex gap-2">
                              <div className="flex-1">
                                <MoneyInput
                                  value={extraRecAmt}
                                  onChange={setExtraRecAmt}
                                  placeholder="Extra amount"
                                  max={moneyMaxFor(r.currency, lbpRate, financials.rates)}
                                />
                              </div>
                              <button
                                onClick={() => logExtraPayment(r)}
                                disabled={overLimit(extraRecAmt, moneyMaxFor(r.currency, lbpRate, financials.rates))} // TODO 152, PR C (M9)
                                className="px-3 py-1.5 rounded-xl text-xs font-semibold transition-all hover:opacity-90 disabled:opacity-40 disabled:pointer-events-none"
                                style={{ background: T.jade, color: T.ink }}
                              >
                                Log
                              </button>
                              <button
                                onClick={() => setExtraRecId(null)}
                                aria-label="Cancel extra payment"
                                className="px-2 py-1.5 rounded-xl text-xs transition-all"
                                style={{ color: T.mute }}
                              >✕</button>
                            </div>
                            <p className="text-[10px]" style={{ color: T.mute }}>
                              Logged as a transaction in {b.label} · {cur} this {noun}.
                            </p>
                          </div>
                        )}
                        {/* Confirm inline form (2.4.30, finding A) -- date actually paid, defaults to the cycle's own due date */}
                        {isConfirming && target && (
                          <div className="mt-2 pt-2 space-y-2" style={{ borderTop: `1px solid ${T.line}` }}>
                            <p className="text-[10px] uppercase tracking-widest font-semibold" style={{ color: T.jade }}>
                              Confirm payment
                            </p>
                            {formEntry && <FoundLine id={foundLineId("finances", r.id)} entry={formEntry.entry} />}
                            {/* With an entry found, three buttons beside the date: they wrap below it on a phone.
                                TODO 132 (session 66): without one too. The date field can't be narrower than about
                                213 px, so at 390 "Confirm" and the cancel button didn't fit beside it: below 640 px the
                                date field takes the row and the buttons wrap below it. */}
                            <div className="flex flex-wrap gap-2 items-end">
                              <div className={formEntry ? "flex-1 min-w-[9rem]" : "basis-full sm:flex-1"}>
                                <Label htmlFor={`confirm-date-${r.id}`}>Date actually paid</Label>
                                <DateFieldDMY id={`confirm-date-${r.id}`} value={confirmDate} onChange={setConfirmDate} />
                              </div>
                              {formEntry && (
                                <button
                                  type="button"
                                  onClick={async () => { if (await logged.link(r.id, r.name, formEntry.entry, formEntry.dueISO)) setConfirmingRecId(null); }}
                                  disabled={logged.busy}
                                  aria-describedby={foundLineId("finances", r.id)}
                                  className="px-3 py-1.5 rounded-xl text-xs font-semibold transition-all hover:opacity-90 disabled:opacity-50"
                                  style={filled}
                                >
                                  {LOGGED_TEXT.already}
                                </button>
                              )}
                              <button
                                onClick={() => {
                                  logged.clear();
                                  onConfirmRecurring?.(r.id, confirmDate ? new Date(confirmDate) : undefined);
                                  setConfirmingRecId(null);
                                }}
                                // TODO 132 (session 66): shrink-0, so it keeps its label's width. The tap-size floor
                                // (globals.css) replaces flexbox's own minimum, and at 390 px the date field squeezed
                                // this to 44 px under a 56 px label.
                                className={`shrink-0 px-3 py-1.5 rounded-xl text-xs ${formEntry ? "" : "font-semibold "}transition-all hover:opacity-90`}
                                style={formEntry ? outlined : { background: T.jade, color: T.ink }}
                              >
                                Confirm
                              </button>
                              <button
                                onClick={() => setConfirmingRecId(null)}
                                aria-label="Cancel confirm"
                                className="px-2 py-1.5 rounded-xl text-xs transition-all"
                                style={{ color: T.mute }}
                              >✕</button>
                            </div>
                            {(() => {
                              // 2.4.36: a confirmed transaction's date can land a month away
                              // from the cycle it settles with nothing surfacing the mismatch
                              // until the edit form is opened -- warn live, here, at the one
                              // point where it's still easy to fix. Warns, doesn't block: a
                              // genuinely late/early payment across a month boundary stays
                              // fully legitimate.
                              const dueYm = cycleKeyForISO(target.dueDate.toISOString(), startDay);
                              const diverges = !!confirmDate && cycleKeyForISO(confirmDate, startDay) !== dueYm;
                              // dueYm is a cycle key (cycleKeyForISO, line above).
                              const dueMonthLabel = cycleLabel(dueYm, startDay);
                              return (
                                <p className="text-[10px]" style={{ color: diverges ? T.brass : T.mute }}>
                                  {diverges
                                    ? `⚠ This settles the ${dueMonthLabel} cycle, but you're dating it a different month.`
                                    : `Due ${fmtDate(target.dueDate.toISOString().slice(0, 10))} · defaults to the due date if left as-is.`}
                                </p>
                              );
                            })()}
                          </div>
                        )}
                        {(formEntry || linkedHere) && (
                          <LinkedNotice text={linkedHere ? logged.linked!.text : ""} busy={logged.busy} onUndo={onUnlinkLogged ? logged.undo : undefined} className={linkedHere ? "mt-2" : ""} />
                        )}
                      </div>
                    </div>
                  );
                })}
                <div
                  className="flex justify-between items-center text-xs px-3 py-2 rounded-xl"
                  style={{ background: T.ink, color: T.mute }}
                >
                  <span>{recs.length} recurring</span>
                  <span className="font-semibold tabular-nums" style={{ color: T.text }}>
                    ${Math.round(totalMonthly).toLocaleString("en-US")}<span style={{ color: T.mute }}>/mo total</span>
                  </span>
                </div>
                <NotCountedLine names={recs.filter((r) => isMissing(r.amount)).map((r) => r.name)} className="text-[10px] px-3" />
              </div>
            )}

            {recs.length === 0 && (
              <div
                className="rounded-xl px-4 py-6 text-center mb-2"
                style={{ background: T.panelSoft, border: `1px dashed ${T.line}` }}
              >
                <p className="text-2xl mb-1">🔁</p>
                <p className="text-xs" style={{ color: T.mute }}>Rent, subscriptions, loan payments…</p>
              </div>
            )}

            {/* Add form */}
            <div className="rounded-xl p-4 space-y-3" style={{ background: T.ink, border: `1px solid ${T.line}` }}>
              <p className="text-[10px] uppercase tracking-widest font-semibold" style={{ color: T.jade }}>New recurring payment</p>

              <div className="flex gap-2">
                <div style={{ width: 68 }}>
                  <Label htmlFor="new-rec-emoji">Icon</Label>
                  <FocusInput id="new-rec-emoji" value={rEmoji} onChange={(e) => setREmoji(e.target.value)} placeholder="🔁" />
                </div>
                <div className="flex-1">
                  <Label htmlFor="new-rec-name">Name</Label>
                  <FocusInput id="new-rec-name" value={rName} onChange={(e) => setRName(e.target.value)} placeholder="Rent, Netflix, gym…" />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label htmlFor="new-rec-amount">Amount</Label>
                  <MoneyInput id="new-rec-amount" value={rAmount} onChange={setRAmount} placeholder="0" max={moneyMaxFor(rCurrency, lbpRate, financials.rates)} />
                </div>
                <div>
                  <Label htmlFor="new-rec-freq">Frequency</Label>
                  <select
                    id="new-rec-freq"
                    value={rFreq}
                    onChange={(e) => setRFreq(e.target.value as RecurringFrequency)}
                    className="w-full rounded-xl px-3 py-2.5 text-sm"
                    style={{ background: T.panelSoft, border: `1px solid ${T.line}`, color: T.text, outline: "none", colorScheme: "dark" }}
                  >
                    {(Object.keys(FREQ_LABELS) as RecurringFrequency[]).map((f) => (
                      <option key={f} value={f}>{FREQ_LABELS[f]}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <Label>Currency</Label>
                <CurrencyToggle value={rCurrency} onChange={setRCurrency} codes={ledgerCodes(financials)} />
              </div>

              <div>
                <Label>Type</Label>
                <div className="grid grid-cols-3 gap-2">
                  {BUCKETS.map((b) => (
                    <button
                      key={b.value}
                      onClick={() => setRBucket(b.value)}
                      className="flex flex-col items-center gap-1 py-2 rounded-xl text-xs font-medium transition-all duration-150"
                      style={{
                        background: rBucket === b.value ? b.color + "22" : T.panelSoft,
                        border: `1px solid ${rBucket === b.value ? b.color : T.line}`,
                        color: rBucket === b.value ? b.color : T.mute,
                      }}
                    >
                      <span>{b.icon}</span>
                      <span>{b.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <Label htmlFor="new-rec-category">Category</Label>
                <select
                  id="new-rec-category"
                  value={rCategory}
                  onChange={(e) => setRCategory(e.target.value)}
                  className="w-full rounded-xl px-3 py-2.5 text-sm"
                  style={{ background: T.panelSoft, border: `1px solid ${T.line}`, color: T.text, outline: "none", colorScheme: "dark" }}
                >
                  <option value="">No category</option>
                  <CategoryOptions customCategories={financials.customCategories} />
                </select>
              </div>

              <div>
                <PaymentMethodPicker label={PAID_WITH.label} value={rPaidWith} onChange={setRPaidWith} cardId={rCardId} onCardIdChange={setRCardId} cards={cards} onSaveCard={saveCard} />
                {!cardUnpicked(cards, rPaidWith, rCardId) && <p className="text-[10px] mt-1 px-1" style={{ color: T.mute }}>{rPaidWith === "card" && !rCardId ? PAID_WITH.chooseCard : PAID_WITH.hint}</p>}
              </div>

              <div>
                <Label htmlFor="new-rec-start">Start date</Label>
                <DateFieldDMY id="new-rec-start" value={rStart} onChange={setRStart} />
              </div>

              <div>
                <Label>Ends</Label>
                <div className="grid grid-cols-3 gap-1.5 mb-2">
                  {(["infinite", "date", "amount"] as const).map((t) => (
                    <button
                      key={t}
                      onClick={() => setREndType(t)}
                      className="py-2 rounded-xl text-xs font-medium transition-all"
                      style={{
                        background: rEndType === t ? T.jade + "22" : T.panelSoft,
                        border: `1px solid ${rEndType === t ? T.jade : T.line}`,
                        color: rEndType === t ? T.jade : T.mute,
                      }}
                    >
                      {t === "infinite" ? "∞ Never" : t === "date" ? "📅 By date" : "💰 By amount"}
                    </button>
                  ))}
                </div>
                {rEndType === "date" && (
                  <DateFieldDMY value={rEnd} onChange={setREnd} />
                )}
                {rEndType === "amount" && (
                  <div>
                    <MoneyInput
                      value={rTotalAmount}
                      onChange={setRTotalAmount}
                      placeholder="Total amount e.g. 10,000"
                      max={moneyMaxFor(rCurrency, lbpRate, financials.rates)}
                    />
                    {amount !== null && total !== null && (
                      <p className="text-[10px] mt-1 px-1 tabular-nums" style={{ color: T.mute }}>
                        ≈ <span style={{ color: T.jade }}>
                          {Math.ceil(total / amount)} payments
                          · {(Math.ceil(total / amount) / FREQ_MONTHLY[rFreq]).toFixed(1)} months
                        </span>
                      </p>
                    )}
                  </div>
                )}
              </div>

              {amount !== null && (
                <p className="text-[10px] tabular-nums px-1" style={{ color: T.mute }}>
                  ≈ <span style={{ color: T.jade }}>{rCurrency === "LBP" || rCurrency === "USD" ? `${rCurrency === "LBP" ? "L£" : "$"}${(amount * FREQ_MONTHLY[rFreq]).toFixed(2)}` : fmtCur(amount * FREQ_MONTHLY[rFreq], rCurrency)}/month</span>
                </p>
              )}

              <PrimaryBtn onClick={addRecurring} color={T.jade} disabled={!rName.trim() || amount === null || !rStart || overLimit(rAmount, moneyMaxFor(rCurrency, lbpRate, financials.rates)) || (rEndType === "amount" && overLimit(rTotalAmount, moneyMaxFor(rCurrency, lbpRate, financials.rates)))}>+ Add recurring</PrimaryBtn>
            </div>
          </>
        );
      })()}
      {askExtra && extraBill && (
        <PaidWithDialog bill={extraBill.name} about={`${fmtCur(askExtra.amount, extraBill.currency)} extra`} cards={cards} onPick={logAskedExtra} onClose={() => setAskExtra(null)} />
      )}
    </>
  );
}
