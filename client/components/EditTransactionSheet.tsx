"use client";

import { useState, useRef } from "react";
import { useDialogFocus } from "./useDialogFocus";
import { useDismiss } from "./useDismiss";
import LbpMistypeDialog from "./LbpMistypeDialog";
import type { LocalFinancials, StoredTransaction, StoredCard, Currency, PaymentMethod } from "../lib/localData";
import {
  fmtDate, looksRecurring, buildQuickRecurring, quickRecurringStart, cycleMonthDivergence,
  roundMoney, retagBucketAmount, moneyMaxFor, cycleStartDayOf, edited, saveCard as storeCard, cardRef, rateOn, lbpRateOf,
  isTransferLeg } from "../lib/localData";
import { borrowedForPick, BORROWED_TEXT } from "../lib/borrowedFor";
import { useTheme } from "../contexts/ThemeContext";
import { Label, FocusInput, MoneyInput, DateFieldDMY, CurrencyToggle, PM_OPTIONS, CardPicker } from "./form/Primitives";
import FutureDateNote from "./form/FutureDateNote";
import { cycleKeyForISO, currentCycleKey } from "../lib/period";
import { foreignCashRole } from "../lib/foreignCash";
import { looksLikeMistypedLbp, entryDescription } from "../lib/entryGuards";
import CategoryOptions from "./form/CategoryOptions";
import { parseAmount, overLimit } from "../lib/amount";

type TxBucket = "NEEDS" | "WANTS" | "SAVINGS" | "INCOME" | "TRANSFER";

/**
 * Shared edit surface for a transaction -- opened from InputPanel's Manage
 * tab (both "This month" and "History," previously two independently
 * rendered copies of this exact form) and from TransactionsScreen alike
 * (usability backlog, 2026-08-29; see EditDebtSheet's own comment for the
 * duplication history this pattern exists to stop repeating).
 *
 * The "looks recurring" convert nudge is shown based on the transaction's
 * OWN date being in the current month, not on which screen opened this --
 * reproduces exactly what the two original copies did (This month: shown;
 * History: never shown), now as one rule instead of one copy having it and
 * the other not.
 *
 * The LBP-low-amount confirm dialog is deliberately duplicated here rather
 * than shared with InputPanel's own add-transaction copy -- it's a simple,
 * fixed-text confirmation gate, not diverging calculation logic (the class
 * of duplication this codebase has actually been burned by).
 */
export default function EditTransactionSheet({
  transaction, financials, onChange, onClose,
}: {
  transaction: StoredTransaction;
  financials: LocalFinancials;
  onChange: (updated: LocalFinancials) => void;
  onClose: () => void;
}) {
  const T = useTheme();
  const startDay = cycleStartDayOf(financials);
  const update = (patch: Partial<LocalFinancials>) => onChange({ ...financials, ...patch });
  // Foreign cash, model 2 (decision 6): an exchange or change-back row edits
  // like any row, amounts and date included, plus its foreign amount. An
  // exchange stays spending; a change-back stays a TRANSFER that gained what
  // it received (session 19: reimbursement-shaped, not income), with no
  // direction to choose. Enforced when saving, not only on screen.
  const fxRole = foreignCashRole(transaction);
  const [fxAmt, setFxAmt] = useState(transaction.fx ? String(transaction.fx.amount) : "");
  const cards = financials.cards ?? [];
  function saveCard(type: StoredCard["type"], last4: string): StoredCard | null {
    // Plan H 5c: the shared saveCard; the same card typed twice is reused.
    const saved = storeCard(cards, type, last4);
    if (!saved) return null;
    if (saved.cards !== cards) update({ cards: saved.cards });
    return saved.card;
  }

  const TX_BUCKETS: { value: TxBucket; label: string; icon: string; color: string }[] = [
    { value: "NEEDS",   label: "Needs",   icon: "🏠", color: T.sky   },
    { value: "WANTS",   label: "Wants",   icon: "✨", color: T.brass },
    { value: "SAVINGS", label: "Savings", icon: "💰", color: T.jade  },
    { value: "INCOME",  label: "Income",  icon: "📥", color: T.jade  },
    // 2.4.55 -- money moving between the owner's own pools (a transfer, or a
    // reimbursement's repayment leg): not real income or spend, excluded
    // from every budget total. Reclassifying an existing NEEDS/WANTS
    // transaction to this bucket (e.g. once a reimbursement arrives for a
    // payment made on someone else's behalf) is exactly what this picker
    // being reachable here enables -- no separate mechanism needed.
    { value: "TRANSFER", label: "Transfer", icon: "🔁", color: T.mute },
  ];

  // 2.4.56 -- amt is always a magnitude (non-negative), even for an
  // existing TRANSFER transaction's own negative amount, matching every
  // other bucket. MoneyInput strips any "-" the user types, so a signed
  // value could never be re-entered by hand once touched -- direction is
  // tracked separately (transferGained) and only combined back into a
  // signed number at commit(), never stored in the typed field itself.
  // TODO 152, PR B: a missing amount starts the box empty (never "0" or "NaN"); Save waits for one to be typed.
  const [amt,        setAmt]        = useState(transaction.amount === null ? "" : String(Math.abs(transaction.amount)));
  const [transferGained, setTransferGained] = useState<boolean>(transaction.amount === null || transaction.amount >= 0);
  const [desc,       setDesc]       = useState(transaction.description);
  const [date,       setDate]       = useState(transaction.date);
  const [bucket,     setBucket]     = useState<TxBucket>(transaction.bucket);
  const [category,   setCategory]   = useState<string>(transaction.category ?? "");
  // Travel slice 2 (merged in session 19, 15d791f): the trip this row belongs to; a tag whose trip is gone shows as none.
  const trips = financials.trips ?? [];
  const [tripId,     setTripId]     = useState<string>(trips.some((x) => x.id === transaction.tripId) ? transaction.tripId! : "");
  const [currency,   setCurrency]   = useState<Currency>(transaction.currency ?? "USD");
  const [payMethod,  setPayMethod]  = useState<PaymentMethod>(transaction.paymentMethod ?? "cash");
  const [payNote,    setPayNote]    = useState(transaction.paymentNote ?? "");
  const [cardId,     setCardId]     = useState<string | null>(transaction.cardId ?? null);
  // 2.4.32/2.6.3c: tri-state, undefined = never linked (nothing to show),
  // a real value = still linked (show it, offer Detach), null = deliberately
  // detached (this session's edit) -- see StoredTransaction's own comment.
  const [cycleDate,  setCycleDate]  = useState<string | null | undefined>(transaction.cycleDate);
  const [efAmount,   setEfAmount]   = useState<string | null | undefined>(
    transaction.efAmount == null ? transaction.efAmount : String(
      // CUR-05 (plan J): at the entry's own day's rate, as it was entered; today's rate showed another figure.
      transaction.currency === "LBP" ? roundMoney(transaction.efAmount * rateOn(financials, transaction.date)) : transaction.efAmount
    )
  );
  const [debtId,          setDebtId]          = useState<string | undefined>(transaction.debtId);
  // TODO 139: "Linked debt" shows the debt it saves too: one that was deleted is listed, not shown as "Not linked".
  const [ownLinkedId] = useState<string | undefined>(transaction.debtId);
  const goneLinkedIds = [...new Set([ownLinkedId, debtId])].filter((id): id is string => !!id && !financials.debts.some((d) => d.id === id));
  // DI-02: the field reads as its help text says ("Positive increases the
  // debt"), the reverse of the stored sign (derivedDebtBalance subtracts
  // debtAdjustment, so a negative one raises the debt; Edit Debt stores
  // current - entered). Shown negated here, negated back on save.
  const [debtAdjustment,  setDebtAdjustment]  = useState<string | null | undefined>(
    transaction.debtAdjustment == null ? transaction.debtAdjustment : String(0 - transaction.debtAdjustment)
  );
  const [lbpConfirmAmount, setLbpConfirmAmount] = useState<number | null>(null);
  // Session 68's plan, step C (owner approved, session 69): "Money borrowed for", on a Transfer that gained (not a
  // foreign-cash row, not one leg of a transfer). Cleared on save if the row stops being one.
  // TODO 139 (owner, session 69's follow-ups): what the list shows is what is saved. The entry's own debt (as it was when the
  // sheet opened) is always listed; a pick that leaves the list while the sheet is open isn't saved.
  const [borrowedPick, setBorrowedPick] = useState(transaction.borrowedForDebtId ?? "");
  const [ownDebtId] = useState(transaction.borrowedForDebtId ?? "");
  const borrowed = borrowedForPick(borrowedPick, financials.debts, financials.transactions, { txId: transaction.id, debtId: ownDebtId });
  const isLeg = isTransferLeg(transaction, financials.transactions);
  const sheetRef = useRef<HTMLDivElement>(null);
  useDialogFocus(sheetRef, true, onClose); // A11Y-02: a named modal dialog, focus in and back; U8 (session 32): Escape closes it
  const dismiss = useDismiss(sheetRef, onClose); // TODO 146: a tap outside, and Back

  const divergence = cycleMonthDivergence(transaction, financials.recurring ?? [], startDay);
  // A transfer, like income, doesn't fit "convert to a recurring bill" --
  // StoredRecurring.bucket stays NEEDS/WANTS/SAVINGS only (2.4.55).
  const showRecurringNudge = bucket !== "INCOME" && bucket !== "TRANSFER"
    && cycleKeyForISO(date, startDay) === currentCycleKey(new Date(), startDay)
    && looksRecurring(desc, date, financials.transactions.filter((t) => t.id !== transaction.id), financials.recurring ?? [], startDay);

  // 2.4.56 -- picking a new bucket here used to just relabel the
  // transaction, leaving TRANSFER's signed amount however it happened to be
  // typed under its old (always-non-negative) bucket. retagBucketAmount
  // decides the correct DIRECTION for the transition (amt itself, a
  // magnitude, never changes -- the function never alters magnitude, only
  // sign) -- so the picker is safe by construction, no separate "guided
  // retag" surface needed, matching its own original design (see the
  // TRANSFER entry's comment above).
  function selectBucket(newBucket: TxBucket) {
    const magnitude = parseAmount(amt);
    if (magnitude !== null) {
      const currentSigned = bucket === "TRANSFER" && !transferGained ? -magnitude : magnitude;
      setTransferGained(retagBucketAmount(bucket, newBucket, currentSigned) >= 0);
    }
    setBucket(newBucket);
  }

  function convertToRecurring() {
    // Session 62 (TODO 117): one month after the latest payment of this bill, this one (as dated on screen) included.
    const start = quickRecurringStart(desc, financials.transactions.filter((t) => t.id !== transaction.id), date);
    const rec = buildQuickRecurring(desc, amt, currency, bucket === "INCOME" || bucket === "TRANSFER" ? "NEEDS" : bucket, category, start);
    if (!rec) return;
    update({ recurring: [...(financials.recurring ?? []), edited(rec)] });
  }

  const isSpending = (b: TxBucket) => b === "NEEDS" || b === "WANTS" || b === "SAVINGS";
  // Money coming in that can be a loan received: a Transfer that gained, not foreign cash, not a transfer's leg.
  const loanable = bucket === "TRANSFER" && transferGained && !fxRole && !isLeg;
  // "Linked debt" counts a row as a payment. Money coming in can't pay a debt, so on it (Income, or a loanable
  // Transfer) the link is shown only when the row already has one: a wrong link stays visible and can be removed
  // (session 68's H2: an Income entry linked to its own loan read the debt as paid off).
  const showLinkedDebt = !(bucket === "INCOME" || loanable) || transaction.debtId != null;
  const fxAmtNum = parseAmount(fxAmt) ?? 0;

  // D-a (owner, session 56): as the entry form, an amount of 0 is refused and Save is disabled until there is one.
  // A row stored at 0 on purpose (a debt, safety net or goal correction: amount 0, the change in its own field)
  // is edited here too and keeps saving at 0; refusing its 0 would lock it.
  const amountOk = (n: number | null): n is number => n !== null && (n > 0 || (transaction.amount === 0 && n === 0));
  // TODO 152, PR C (M9): and no box past its limit, until it's left and cut.
  const boxMax = moneyMaxFor(currency, lbpRateOf(financials));
  const canSave = amountOk(parseAmount(amt)) && !overLimit(amt, boxMax) && !overLimit(fxAmt, moneyMaxFor("USD", lbpRateOf(financials)))
    && !(efAmount != null && overLimit(efAmount, boxMax, true)) && !(debtAdjustment != null && overLimit(debtAdjustment, boxMax, true));

  function save() {
    if (fxRole && !(fxAmtNum > 0)) return;
    const amtNum = parseAmount(amt);
    if (!amountOk(amtNum) || !date) return;
    if (looksLikeMistypedLbp(amtNum, currency)) { setLbpConfirmAmount(amtNum); return; }
    commit();
  }

  function commit() {
    const amtNum = parseAmount(amt);
    if (!amountOk(amtNum) || !date) return;
    const { cardId: resolvedCardId, cardLabel: resolvedCardLabel } = cardRef(cards, payMethod, cardId);
    const efAmountUSD = efAmount == null ? efAmount : roundMoney(
      currency === "LBP"
        ? (parseAmount(efAmount) ?? 0) / rateOn(financials, date) // CUR-05 (plan J): the entry's own day
        : (parseAmount(efAmount) ?? 0)
    );
    const debtAdjustmentNum = debtAdjustment == null ? debtAdjustment
      : roundMoney(0 - (parseAmount(debtAdjustment) ?? 0)); // DI-02: back to the stored sign
    // 2.4.56 -- amtNum is a magnitude; TRANSFER is the one bucket whose
    // stored amount is signed (see retagBucketAmount's own doc comment).
    if (fxRole && !(fxAmtNum > 0)) return;
    // Model 2: an exchange stays spending; a change-back stays a TRANSFER that gained (session 19).
    const keptBucket: TxBucket = fxRole === "exchange" ? (isSpending(bucket) ? bucket : transaction.bucket) : fxRole === "back" ? "TRANSFER" : bucket;
    const signedAmt = keptBucket === "TRANSFER" ? (transferGained || fxRole === "back" ? amtNum : -amtNum) : amtNum;
    update({
      transactions: financials.transactions.map((t) => t.id !== transaction.id ? t : {
        ...t, amount: signedAmt, description: entryDescription(desc, keptBucket), // D-a: blank takes the type's name
        date, bucket: keptBucket, category: category || undefined, currency,
        ...(t.fx ? { fx: { ...t.fx, amount: roundMoney(fxAmtNum) } } : {}),
        paymentMethod: payMethod,
        paymentNote: payMethod === "other" && payNote.trim() ? payNote.trim() : undefined,
        cardId: resolvedCardId, cardLabel: resolvedCardLabel,
        ...(tripId ? { tripId } : transaction.tripId && !trips.some((x) => x.id === transaction.tripId) ? {} : { tripId: undefined }),
        cycleDate,
        efAmount: efAmountUSD,
        debtId,
        debtAdjustment: debtAdjustmentNum,
        borrowedForDebtId: keptBucket === "TRANSFER" && signedAmt > 0 && !fxRole && !isLeg && borrowed.value ? borrowed.value : undefined,
        updatedAt: new Date().toISOString(),
      }),
    });
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "rgba(0,0,0,0.6)" }}
      {...dismiss}
    >
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-entry-title"
        className="w-full max-w-sm rounded-2xl p-6 shadow-2xl max-h-[90vh] overflow-y-auto"
        style={{ background: T.panel, border: `1px solid ${T.line}` }}
      >
        <div className="flex items-center justify-between mb-4">
          <p id="edit-entry-title" className="text-[10px] uppercase tracking-widest font-semibold" style={{ color: T.jade }}>Edit entry</p>
          <button onClick={onClose} aria-label="Close" className="text-lg leading-none" style={{ color: T.mute }}>✕</button>
        </div>

        <div className="space-y-2.5">
          {divergence && (
            <p className="text-[10px]" style={{ color: T.brass }}>⚠ {divergence}</p>
          )}
          <div className="grid grid-cols-1 gap-2">
            <div>
              <Label htmlFor="edit-tx-amount">Amount</Label>
              <MoneyInput id="edit-tx-amount" value={amt} onChange={setAmt} placeholder="0" max={moneyMaxFor(currency, lbpRateOf(financials))} />
            </div>
            <div>
              <Label htmlFor="edit-tx-date">Date</Label>
              <DateFieldDMY id="edit-tx-date" value={date} onChange={setDate} />
              {transaction.goalId && <FutureDateNote date={date} />}
            </div>
          </div>
          {/* Foreign cash, model 2: the euros (labels approved, session 19). */}
          {fxRole && (
            <div>
              <Label htmlFor="edit-tx-fx">{fxRole === "exchange" ? "Amount received" : "Amount changed back"}</Label>
              <MoneyInput id="edit-tx-fx" value={fxAmt} onChange={setFxAmt} placeholder="0" max={moneyMaxFor("USD", lbpRateOf(financials))} />
            </div>
          )}
          <div>
            <Label htmlFor="edit-tx-desc">Description</Label>
            <FocusInput id="edit-tx-desc" value={desc} onChange={(e) => setDesc(e.target.value)} />
            {showRecurringNudge && (
              <div className="mt-2 rounded-xl px-3 py-2.5 flex items-center justify-between gap-2" style={{ background: T.brass + "14", border: `1px solid ${T.brass}30` }}>
                <p className="text-[11px]" style={{ color: T.brass }}>You&apos;ve logged this before in another month. Looks recurring.</p>
                <button
                  type="button"
                  onClick={convertToRecurring}
                  className="text-[11px] font-semibold px-2.5 py-1 rounded-lg flex-shrink-0 hover:opacity-80 transition-opacity"
                  style={{ background: T.brass + "22", color: T.brass }}
                >
                  Add to Recurring
                </button>
              </div>
            )}
          </div>
          {fxRole !== "back" && <div className="grid grid-cols-2 gap-1.5">
            {TX_BUCKETS.filter((bkt) => fxRole !== "exchange" || isSpending(bkt.value)).map((bkt) => (
              <button key={bkt.value} onClick={() => selectBucket(bkt.value)}
                className="py-1.5 rounded-lg text-[10px] font-medium transition-all"
                style={{ background: bucket === bkt.value ? bkt.color + "22" : T.ink, border: `1px solid ${bucket === bkt.value ? bkt.color : T.line}`, color: bucket === bkt.value ? bkt.color : T.mute }}>
                {bkt.icon} {bkt.label}
              </button>
            ))}
          </div>}
          {bucket === "TRANSFER" && !fxRole && (
            <div className="space-y-1.5">
              {/* 2.4.56 -- amt above is always a magnitude; direction is this
                  explicit toggle, never a typed sign (MoneyInput strips any
                  "-" the user enters, so a signed field could never hold
                  one on re-edit). selectBucket already set a sensible
                  default when this bucket was just picked -- this lets the
                  user override it, e.g. a same-moment transfer entered on
                  the destination side instead of the source. */}
              <div className="grid grid-cols-2 gap-1.5">
                <button type="button" onClick={() => setTransferGained(true)} aria-pressed={transferGained}
                  className="py-1.5 rounded-lg text-[10px] font-medium transition-all"
                  style={{ background: transferGained ? T.jade + "22" : T.ink, border: `1px solid ${transferGained ? T.jade : T.line}`, color: transferGained ? T.jade : T.mute }}>
                  📥 Pool gained this
                </button>
                <button type="button" onClick={() => setTransferGained(false)} aria-pressed={!transferGained}
                  className="py-1.5 rounded-lg text-[10px] font-medium transition-all"
                  style={{ background: !transferGained ? T.coral + "22" : T.ink, border: `1px solid ${!transferGained ? T.coral : T.line}`, color: !transferGained ? T.coral : T.mute }}>
                  📤 Pool lost this
                </button>
              </div>
              <p className="text-[10px] px-1" style={{ color: T.mute }}>
                Not counted as spending or income. Excluded from every budget total.
              </p>
              {loanable && (
                <div>
                  <Label htmlFor="edit-tx-borrowed-for">Money borrowed for</Label>
                  <select
                    id="edit-tx-borrowed-for"
                    value={borrowed.value}
                    onChange={(e) => setBorrowedPick(e.target.value)}
                    aria-describedby={borrowed.line ? "edit-tx-borrowed-line" : undefined}
                    className="w-full rounded-lg px-2 py-1.5 text-[10px]"
                    style={{ background: T.ink, border: `1px solid ${T.line}`, color: T.text, outline: "none", colorScheme: "dark" }}
                  >
                    <option value="">Not a loan</option>
                    {borrowed.offered.map((d) => (
                      <option key={d.id} value={d.id}>{d.name}</option>
                    ))}
                    {borrowed.ownDeleted && <option value={ownDebtId}>{BORROWED_TEXT.deletedDebt}</option>}
                  </select>
                  {borrowed.line && (
                    <p id="edit-tx-borrowed-line" role="status" className="text-[11px] mt-1.5 px-1 font-medium" style={{ color: T.brass }}>{borrowed.line}</p>
                  )}
                </div>
              )}
            </div>
          )}
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            aria-label="Category"
            className="w-full rounded-lg px-2 py-1.5 text-[10px]"
            style={{ background: T.ink, border: `1px solid ${T.line}`, color: T.text, outline: "none", colorScheme: "dark" }}
          >
            <option value="">No category</option>
            <CategoryOptions customCategories={financials.customCategories} />
          </select>
          {/* Travel slice 2 (merged in session 19, 15d791f): labels approved in session 17. */}
          {trips.length > 0 && (
            <select value={tripId} onChange={(e) => setTripId(e.target.value)} aria-label="Trip"
              className="w-full rounded-lg px-2 py-1.5 text-[10px]"
              style={{ background: T.ink, border: `1px solid ${T.line}`, color: T.text, outline: "none", colorScheme: "dark" }}>
              <option value="">No trip</option>
              {trips.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          )}
          {(<>
          <CurrencyToggle value={currency} onChange={setCurrency} />
          <div>
            <div className="grid grid-cols-3 gap-1.5 mb-1.5">
              {PM_OPTIONS.map((p) => (
                <button key={p.value} type="button"
                  onClick={() => { setPayMethod(p.value); setCardId(null); }}
                  aria-pressed={payMethod === p.value}
                  className="py-1.5 rounded-lg text-[10px] font-medium transition-all"
                  style={{ background: payMethod === p.value ? T.jade + "22" : T.ink, border: `1px solid ${payMethod === p.value ? T.jade : T.line}`, color: payMethod === p.value ? T.jade : T.mute }}
                >{p.icon} {p.label}</button>
              ))}
            </div>
            {payMethod === "card" && (
              <CardPicker cardId={cardId} onCardIdChange={setCardId} cards={cards} onSaveCard={saveCard} />
            )}
            {payMethod === "other" && (
              <FocusInput value={payNote} onChange={(e) => setPayNote(e.target.value)} placeholder="Who paid or how?" />
            )}
          </div>
          {cycleDate && (
            <div className="rounded-lg px-2.5 py-2 flex items-center justify-between gap-2" style={{ background: T.ink, border: `1px solid ${T.line}` }}>
              <p className="text-[10px]" style={{ color: T.mute }}>
                Settles: <span style={{ color: T.text }}>{financials.recurring?.find((r) => r.id === transaction.recurringId)?.name ?? "a deleted recurring item"}</span> · {fmtDate(cycleDate)}
              </p>
              <button
                type="button"
                onClick={() => setCycleDate(null)}
                aria-label="Detach this transaction from its recurring cycle"
                className="text-[10px] font-semibold px-2 py-1 rounded-lg transition-all hover:opacity-80 flex-shrink-0"
                style={{ color: T.coral, border: `1px solid ${T.coral}40` }}
              >
                Detach
              </button>
            </div>
          )}
          {efAmount != null ? (
            <div className="rounded-lg px-2.5 py-2 space-y-1.5" style={{ background: T.ink, border: `1px solid ${T.line}` }}>
              <div className="flex items-center justify-between gap-2">
                <p className="text-[10px]" style={{ color: T.mute }}>Emergency fund</p>
                <button type="button" onClick={() => setEfAmount(null)} aria-label="Detach this transaction from the emergency fund" className="text-[10px] font-semibold px-2 py-1 rounded-lg transition-all hover:opacity-80 flex-shrink-0" style={{ color: T.coral, border: `1px solid ${T.coral}40` }}>Detach</button>
              </div>
              <MoneyInput value={efAmount} onChange={setEfAmount} placeholder="0" max={moneyMaxFor(currency, lbpRateOf(financials))} allowNegative /> {/* a draw is negative, as the text says (session 8) */}
              <p className="text-[9px]" style={{ color: T.mute }}>Positive adds to it, negative draws from it.</p>
            </div>
          ) : (
            <button type="button" onClick={() => setEfAmount(amt)} className="text-[10px] font-medium px-2.5 py-1.5 rounded-lg transition-all hover:opacity-80" style={{ color: T.jade, border: `1px solid ${T.jade}40` }}>+ Link to Emergency fund</button>
          )}
          {showLinkedDebt && <div>
            <Label htmlFor="edit-tx-debt">Linked debt</Label>
            <select
              id="edit-tx-debt"
              value={debtId ?? ""}
              onChange={(e) => {
                const id = e.target.value || undefined;
                setDebtId(id);
                if (!id) setDebtAdjustment(undefined);
              }}
              className="w-full rounded-lg px-2 py-1.5 text-[10px]"
              style={{ background: T.ink, border: `1px solid ${T.line}`, color: T.text, outline: "none", colorScheme: "dark" }}
            >
              <option value="">Not linked</option>
              {financials.debts.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
              {goneLinkedIds.map((id) => <option key={id} value={id}>{BORROWED_TEXT.deletedDebt}</option>)}
            </select>
          </div>}
          {debtId && (
            debtAdjustment != null ? (
              <div className="rounded-lg px-2.5 py-2 space-y-1.5" style={{ background: T.ink, border: `1px solid ${T.line}` }}>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[10px]" style={{ color: T.mute }}>Debt correction</p>
                  <button type="button" onClick={() => setDebtAdjustment(null)} aria-label="Detach this debt correction" className="text-[10px] font-semibold px-2 py-1 rounded-lg transition-all hover:opacity-80 flex-shrink-0" style={{ color: T.coral, border: `1px solid ${T.coral}40` }}>Detach</button>
                </div>
                <MoneyInput value={debtAdjustment} onChange={setDebtAdjustment} placeholder="0" max={moneyMaxFor(currency, lbpRateOf(financials))} allowNegative />
                <p className="text-[9px]" style={{ color: T.mute }}>Positive increases the debt, negative reduces it further.</p>
              </div>
            ) : (
              <button type="button" onClick={() => setDebtAdjustment("0")} className="text-[10px] font-medium px-2.5 py-1.5 rounded-lg transition-all hover:opacity-80" style={{ color: T.jade, border: `1px solid ${T.jade}40` }}>+ Add debt correction</button>
            )
          )}
          </>)}
        </div>

        <div className="flex gap-2 mt-5">
          <button onClick={save} disabled={!canSave} className="flex-1 px-3 py-2 rounded-xl text-sm font-semibold hover:opacity-90 disabled:opacity-40 disabled:pointer-events-none" style={{ background: T.jade, color: T.ink }}>Save</button>
          <button onClick={onClose} className="px-3 py-2 rounded-xl text-sm hover:opacity-70" style={{ color: T.mute }}>Cancel</button>
        </div>
      </div>

      {lbpConfirmAmount != null && (
        <LbpMistypeDialog
          amount={lbpConfirmAmount}
          about={bucket === "INCOME" || (bucket === "TRANSFER" && (transferGained || fxRole === "back")) ? "moneyIn" : undefined} // TODO 138
          onFix={() => setLbpConfirmAmount(null)}
          onSave={() => { setLbpConfirmAmount(null); commit(); }}
          closeOnEscape
        />
      )}
    </div>
  );
}
