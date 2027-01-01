"use client";

import { useState, useRef } from "react";
import { useDialogFocus } from "./useDialogFocus";
import { useDismiss } from "./useDismiss";
import LbpMistypeDialog from "./LbpMistypeDialog";
import type { LocalFinancials, StoredTransaction, StoredCard, Currency, PaymentMethod } from "../lib/localData";
import {
  fmtDate, looksRecurring, buildQuickRecurring, quickRecurringStart, cycleMonthDivergence,
  roundMoney, retagBucketAmount, moneyMaxFor, paydayOf, edited, saveCard as storeCard, cardRef, lbpRateOf, toUSDOn, fromUSDOn, ledgerCodes,
  isTransferLeg, categoryLabel, onlyCardId, cardUnpicked } from "../lib/localData";
import { borrowedForPick, BORROWED_TEXT } from "../lib/borrowedFor";
import { useTheme } from "../contexts/ThemeContext";
import { Label, FocusInput, MoneyInput, DateFieldDMY, CurrencyToggle, PM_OPTIONS, CardPicker } from "./form/Primitives";
import FutureDateNote from "./form/FutureDateNote";
import { cycleKeyForISO, currentCycleKey } from "../lib/period";
import { foreignCashRole } from "../lib/foreignCash";
import { looksLikeMistypedIn, entryDescription } from "../lib/entryGuards";
import CategoryOptions from "./form/CategoryOptions";
import { parseAmount, overLimit } from "../lib/amount";
import { useTypedField, sameValue, elsewhere, elsewhereId, describedBy, ElsewhereLine } from "./form/typedField";
import { tx } from "./words";
import { t } from "../lib/words";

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
 *
 * TODO 151, PR 2 (owner-approved 2026-12-07): Edit asset's rule, unit by unit (components/form/typedField.tsx). An untouched
 * field shows the entry as it is now (`transaction` is the page's current one); Save writes only the units typed that differ
 * from the entry at Save, and with nothing changed writes nothing and stamps nothing. Each captured its field at opening, and
 * Save wrote every one back and stamped, so a change the fetch brought while the sheet was open was silently undone.
 * Units: the amount with its currency; the type with its direction; the payment method with its card and note; and the
 * linked parts, each one unit (the safety-net portion, the debt link with its correction, the recurring link, "borrowed
 * for"). A field typed here and also changed on another device says so under it (Q1). A field counts as touched from the
 * first key, a half-typed date included (owner, 2026-12-09).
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
  const startDay = paydayOf(financials);
  const update = (patch: Partial<LocalFinancials>) => onChange({ ...financials, ...patch });
  // Foreign cash, model 2 (decision 6): an exchange or change-back row edits
  // like any row, amounts and date included, plus its foreign amount. An
  // exchange stays spending; a change-back stays a TRANSFER that gained what
  // it received (session 19: reimbursement-shaped, not income), with no
  // direction to choose. Enforced when saving, not only on screen.
  const fxRole = foreignCashRole(transaction);
  const cards = financials.cards ?? [];
  function saveCard(type: StoredCard["type"], last4: string): StoredCard | null {
    // Plan H 5c: the shared saveCard; the same card typed twice is reused.
    const saved = storeCard(cards, type, last4);
    if (!saved) return null;
    if (saved.cards !== cards) update({ cards: saved.cards });
    return saved.card;
  }

  const TX_BUCKETS: { value: TxBucket; label: string; icon: string; color: string }[] = [
    { value: "NEEDS",   label: t("Needs"),   icon: "🏠", color: T.sky   },
    { value: "WANTS",   label: t("Wants"),   icon: "✨", color: T.brass },
    { value: "SAVINGS", label: t("Savings"), icon: "💰", color: T.jade  },
    { value: "INCOME",  label: t("Income"),  icon: "📥", color: T.jade  },
    // 2.4.55 -- money moving between the owner's own pools (a transfer, or a
    // reimbursement's repayment leg): not real income or spend, excluded
    // from every budget total. Reclassifying an existing NEEDS/WANTS
    // transaction to this bucket (e.g. once a reimbursement arrives for a
    // payment made on someone else's behalf) is exactly what this picker
    // being reachable here enables -- no separate mechanism needed.
    { value: "TRANSFER", label: t("Transfer"), icon: "🔁", color: T.mute },
  ];

  // 2.4.56 -- the amount box is always a magnitude (non-negative), even for an
  // existing TRANSFER transaction's own negative amount, matching every
  // other bucket. MoneyInput strips any "-" the user types, so a signed
  // value could never be re-entered by hand once touched -- direction is
  // tracked separately (the type's `gained`) and only combined back into a
  // signed number on Save, never stored in the typed field itself.
  // TODO 152, PR B: a missing amount starts the box empty (never "0" or "NaN"); Save waits for one to be typed.
  const liveCurrency: Currency = transaction.currency ?? "USD";
  const money    = useTypedField({ amount: transaction.amount, currency: liveCurrency },
    (v) => ({ amount: v.amount === null ? "" : String(Math.abs(v.amount)), currency: v.currency }));
  const liveGained = transaction.amount === null || transaction.amount >= 0;
  const kind     = useTypedField({ bucket: transaction.bucket as TxBucket, gained: liveGained }, (v) => v);
  const desc     = useTypedField(transaction.description, (v) => v);
  const date     = useTypedField(transaction.date, (v) => v);
  const category = useTypedField(transaction.category ?? "", (v) => v);
  // Travel slice 2 (merged in session 19, 15d791f): the trip this row belongs to; a tag whose trip is gone shows as none.
  const trips = financials.trips ?? [];
  const trip     = useTypedField(transaction.tripId, (v) => (v && trips.some((x) => x.id === v) ? v : ""));
  const payment  = useTypedField({ method: (transaction.paymentMethod ?? "cash") as PaymentMethod, cardId: transaction.cardId ?? null, note: transaction.paymentNote ?? "" }, (v) => v);
  const fx       = useTypedField(transaction.fx ? transaction.fx.amount : null, (v) => (v === null ? "" : String(v)));
  // 2.4.32/2.6.3c: tri-state, undefined = never linked (nothing to show),
  // a real value = still linked (show it, offer Detach), null = deliberately
  // detached (this session's edit) -- see StoredTransaction's own comment.
  const link     = useTypedField(transaction.cycleDate, (v) => v);
  // CUR-05 (plan J): the safety-net portion at the entry's own day's rate, as it was entered; today's rate showed another figure.
  const efText = (usd: number | null | undefined) =>
    usd == null ? usd : String(!transaction.currency || transaction.currency === "USD" ? usd : roundMoney(fromUSDOn(financials, usd, transaction.currency, transaction.date) ?? 0)); // 9-N phase 2
  const ef       = useTypedField(transaction.efAmount, efText);
  // DI-02: the correction reads as its help text says ("Positive increases the
  // debt"), the reverse of the stored sign (derivedDebtBalance subtracts
  // debtAdjustment, so a negative one raises the debt; Edit Debt stores
  // current - entered). Shown negated here, negated back on save.
  const debt     = useTypedField({ debtId: transaction.debtId, adj: transaction.debtAdjustment },
    (v) => ({ debtId: v.debtId, adj: v.adj == null ? v.adj : String(0 - v.adj) }));
  // Session 68's plan, step C (owner approved, session 69): "Money borrowed for", on a Transfer that gained (not a
  // foreign-cash row, not one leg of a transfer). Cleared on save if the row stops being one.
  const borrowedFor = useTypedField(transaction.borrowedForDebtId ?? "", (v) => v);

  const amt = money.shown.amount;
  const currency = money.shown.currency;
  const bucket = kind.shown.bucket;
  const transferGained = kind.shown.gained;
  const payMethod = payment.shown.method, cardId = payment.shown.cardId, payNote = payment.shown.note;
  const cycleDate = link.shown;
  const efAmount = ef.shown;
  const debtId = debt.shown.debtId, debtAdjustment = debt.shown.adj;

  // TODO 139: "Linked debt" lists the debt it saves too: one that was deleted is listed, not shown as "Not linked". The
  // entry's own debt is the entry's as it is now (TODO 151), and the pick.
  const goneLinkedIds = [...new Set([transaction.debtId, debtId])].filter((id): id is string => !!id && !financials.debts.some((d) => d.id === id));
  const [lbpConfirmAmount, setLbpConfirmAmount] = useState<number | null>(null);
  // TODO 139 (owner, session 69's follow-ups): what the list shows is what is saved. The entry's own debt (as the entry has
  // it now, TODO 151) is always listed; a pick that leaves the list while the sheet is open isn't saved.
  const ownDebtId = transaction.borrowedForDebtId ?? "";
  const borrowed = borrowedForPick(borrowedFor.shown, financials.debts, financials.transactions, { txId: transaction.id, debtId: ownDebtId });
  const isLeg = isTransferLeg(transaction, financials.transactions);
  const sheetRef = useRef<HTMLDivElement>(null);
  useDialogFocus(sheetRef, true, onClose); // A11Y-02: a named modal dialog, focus in and back; U8 (session 32): Escape closes it
  const dismiss = useDismiss(sheetRef, onClose); // TODO 146: a tap outside, and Back

  const divergence = cycleMonthDivergence(transaction, financials.recurring ?? [], startDay);
  // A transfer, like income, doesn't fit "convert to a recurring bill" --
  // StoredRecurring.bucket stays NEEDS/WANTS/SAVINGS only (2.4.55).
  const showRecurringNudge = bucket !== "INCOME" && bucket !== "TRANSFER"
    && cycleKeyForISO(date.shown, startDay) === currentCycleKey(new Date(), startDay)
    && looksRecurring(desc.shown, date.shown, financials.transactions.filter((t) => t.id !== transaction.id), financials.recurring ?? [], startDay);

  // 2.4.56 -- picking a new bucket here used to just relabel the
  // transaction, leaving TRANSFER's signed amount however it happened to be
  // typed under its old (always-non-negative) bucket. retagBucketAmount
  // decides the correct DIRECTION for the transition (the amount itself, a
  // magnitude, never changes -- the function never alters magnitude, only
  // sign) -- so the picker is safe by construction, no separate "guided
  // retag" surface needed, matching its own original design (see the
  // TRANSFER entry's comment above).
  function selectBucket(newBucket: TxBucket) {
    const magnitude = parseAmount(amt);
    const gained = magnitude === null ? transferGained
      : retagBucketAmount(bucket, newBucket, bucket === "TRANSFER" && !transferGained ? -magnitude : magnitude) >= 0;
    kind.set({ bucket: newBucket, gained });
  }

  function convertToRecurring() {
    // Session 62 (TODO 117): one month after the latest payment of this bill, this one (as dated on screen) included.
    const start = quickRecurringStart(desc.shown, financials.transactions.filter((t) => t.id !== transaction.id), date.shown);
    const rec = buildQuickRecurring(desc.shown, amt, currency, bucket === "INCOME" || bucket === "TRANSFER" ? "NEEDS" : bucket, category.shown, start);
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
  const fxAmtNum = parseAmount(fx.shown) ?? 0;

  // D-a (owner, session 56): as the entry form, an amount of 0 is refused and Save is disabled until there is one.
  // A row stored at 0 on purpose (a debt, safety net or goal correction: amount 0, the change in its own field)
  // is edited here too and keeps saving at 0; refusing its 0 would lock it.
  const amountOk = (n: number | null): n is number => n !== null && (n > 0 || (transaction.amount === 0 && n === 0));
  // TODO 152, PR C (M9): and no box past its limit, until it's left and cut.
  const boxMax = moneyMaxFor(currency, lbpRateOf(financials), financials.rates);
  // Owner, 2026-12-09: and not while the date is half-typed ("Finish the date to save." under it).
  const [dateUnfinished, setDateUnfinished] = useState(false);
  const canSave = amountOk(parseAmount(amt)) && !overLimit(amt, boxMax) && !overLimit(fx.shown, moneyMaxFor("USD", lbpRateOf(financials)))
    && !(efAmount != null && overLimit(efAmount, boxMax, true)) && !(debtAdjustment != null && overLimit(debtAdjustment, boxMax, true))
    && !dateUnfinished
    // An entry saved earlier with no card can still have its other details edited: this is only for a way of paying changed here.
    && !(payment.typed !== null && cardUnpicked(cards, payMethod, cardId));

  // What Save would write, unit by unit. A unit not typed isn't in it, so the entry keeps it as it is now.
  const amtNum = parseAmount(amt);
  // Model 2: an exchange stays spending; a change-back stays a TRANSFER that gained (session 19).
  const keptBucket: TxBucket = fxRole === "exchange" ? (isSpending(bucket) ? bucket : transaction.bucket) : fxRole === "back" ? "TRANSFER" : bucket;
  const keptGained = transferGained || fxRole === "back";
  // 2.4.56 -- the amount box is a magnitude; TRANSFER is the one bucket whose stored amount is signed (see retagBucketAmount's own doc comment).
  const signedAmt = amtNum === null ? null : keptBucket === "TRANSFER" && !keptGained ? -amtNum : amtNum;
  const writesDate = date.touched && date.shown !== transaction.date;
  const writesCurrency = money.touched && currency !== liveCurrency;
  // The portion in dollars from the figure shown, at the day's rate (CUR-05). Untouched, it's kept as the entry has it, unless
  // the date or the currency is written: then it's worked out again from the figure shown, as before.
  const efFrom = (text: string | null | undefined) =>
    text == null ? text : roundMoney(!currency || currency === "USD" ? (parseAmount(text) ?? 0) : (toUSDOn(financials, parseAmount(text) ?? 0, currency, date.shown) ?? 0)); // 9-N phase 2
  const efMoved = ef.touched && !sameValue(ef.typed, efText(transaction.efAmount));
  const { cardId: resolvedCardId, cardLabel: resolvedCardLabel } = cardRef(cards, payMethod, cardId);
  const loanableNext = keptBucket === "TRANSFER" && signedAmt !== null && signedAmt > 0 && !fxRole && !isLeg;
  const next: Partial<StoredTransaction> = {
    ...(money.touched || kind.touched ? { amount: signedAmt } : {}),
    ...(money.touched ? { currency } : {}),
    ...(kind.touched ? { bucket: keptBucket } : {}),
    ...(desc.touched ? { description: entryDescription(desc.shown, keptBucket) } : {}), // D-a: blank takes the type's name
    ...(date.touched ? { date: date.shown } : {}),
    ...(category.touched ? { category: category.shown || undefined } : {}),
    // Travel slice 2: a tag whose trip is gone shows as none and is kept.
    ...(trip.touched ? { tripId: trip.shown || (transaction.tripId && !trips.some((x) => x.id === transaction.tripId) ? transaction.tripId : undefined) } : {}),
    ...(payment.touched ? {
      paymentMethod: payMethod,
      paymentNote: payMethod === "other" && payNote.trim() ? payNote.trim() : undefined,
      cardId: resolvedCardId, cardLabel: resolvedCardLabel,
    } : {}),
    ...(fx.touched && transaction.fx ? { fx: { ...transaction.fx, amount: roundMoney(fxAmtNum) } } : {}),
    ...(link.touched ? { cycleDate } : {}),
    ...(efMoved || writesDate || writesCurrency ? { efAmount: efFrom(efAmount) } : {}),
    ...(debt.touched ? { debtId, debtAdjustment: debtAdjustment == null ? debtAdjustment : roundMoney(0 - (parseAmount(debtAdjustment) ?? 0)) } : {}), // DI-02: back to the stored sign
    ...(borrowedFor.touched || kind.touched || money.touched ? { borrowedForDebtId: loanableNext && borrowed.value ? borrowed.value : undefined } : {}),
  };
  const differs = (...keys: (keyof StoredTransaction)[]) => keys.some((k) => k in next && !sameValue(next[k], transaction[k]));
  const writes = {
    money: money.touched && amtNum !== null && (amtNum !== (transaction.amount === null ? null : Math.abs(transaction.amount)) || currency !== liveCurrency),
    kind: kind.touched && (keptBucket !== transaction.bucket || (keptBucket === "TRANSFER" && keptGained !== liveGained)),
    desc: desc.touched && differs("description"),
    date: writesDate,
    category: category.touched && differs("category"),
    trip: trip.touched && differs("tripId"),
    payment: payment.touched && differs("paymentMethod", "paymentNote", "cardId", "cardLabel"),
    fx: fx.touched && differs("fx"),
    link: link.touched && differs("cycleDate"),
    ef: ef.touched && differs("efAmount"),
    debt: debt.touched && differs("debtId", "debtAdjustment"),
    borrowed: borrowedFor.touched && differs("borrowedForDebtId"),
  };
  const bucketLabel = (b: TxBucket) => TX_BUCKETS.find((x) => x.value === b)?.label ?? b;
  const debtName = (id: string | undefined) => (id ? financials.debts.find((d) => d.id === id)?.name ?? BORROWED_TEXT.deletedDebt : null);
  const payLabel = (method: PaymentMethod, card: string | null | undefined, note: string, label?: string) =>
    method === "card" ? (cards.find((c) => c.id === card)?.label ?? label ?? t("Card"))
      : method === "other" && note.trim() ? note.trim()
      : PM_OPTIONS.find((p) => p.value === method)?.label ?? method;
  const lines = {
    money: money.clash(writes.money) ? elsewhere.money(transaction.amount === null ? null : Math.abs(transaction.amount), liveCurrency) : null,
    kind: kind.clash(writes.kind) ? elsewhere.choice(transaction.bucket !== bucket ? bucketLabel(transaction.bucket) : liveGained ? t("Pool gained this") : t("Pool lost this")) : null,
    desc: desc.clash(writes.desc) ? elsewhere.text(transaction.description) : null,
    date: date.clash(writes.date) ? elsewhere.date(transaction.date) : null,
    category: category.clash(writes.category) ? elsewhere.choice(transaction.category ? categoryLabel(transaction.category, financials.customCategories) : t("No category")) : null,
    trip: trip.clash(writes.trip) ? elsewhere.choice(trips.find((x) => x.id === transaction.tripId)?.name ?? t("No trip")) : null,
    payment: payment.clash(writes.payment) ? elsewhere.choice(payLabel(transaction.paymentMethod ?? "cash", transaction.cardId, transaction.paymentNote ?? "", transaction.cardLabel)) : null,
    fx: fx.clash(writes.fx) && transaction.fx ? elsewhere.foreign(transaction.fx.amount, transaction.fx.code) : null,
    link: link.clash(writes.link) ? elsewhere.date(transaction.cycleDate) : null,
    ef: ef.clash(writes.ef) ? elsewhere.money(transaction.efAmount == null ? null : Number(efText(transaction.efAmount)), liveCurrency) : null,
    debt: debt.clash(writes.debt) ? (transaction.debtId !== debtId ? elsewhere.choice(debtName(transaction.debtId) ?? t("Not linked"))
      : elsewhere.money(transaction.debtAdjustment == null ? null : 0 - transaction.debtAdjustment, liveCurrency)) : null,
    borrowed: borrowedFor.clash(writes.borrowed) ? elsewhere.choice(debtName(transaction.borrowedForDebtId) ?? t("Not a loan")) : null,
  };
  const line = (key: keyof typeof lines, fieldId: string) => (lines[key] ? elsewhereId(fieldId) : null);

  function save() {
    if (dateUnfinished) return;
    if (fxRole && !(fxAmtNum > 0)) return;
    if (!amountOk(amtNum) || !date.shown) return;
    if (looksLikeMistypedIn(financials, amtNum, currency)) { setLbpConfirmAmount(amtNum); return; } // 9-N phase 4b: any currency
    commit();
  }

  function commit() {
    if (!amountOk(amtNum) || !date.shown) return;
    if (fxRole && !(fxAmtNum > 0)) return;
    if (!differs(...(Object.keys(next) as (keyof StoredTransaction)[]))) { onClose(); return; } // nothing changed: nothing written, no edit time
    update({
      transactions: financials.transactions.map((t) => t.id !== transaction.id ? t : { ...t, ...next, updatedAt: new Date().toISOString() }),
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
          <p id="edit-entry-title" className="text-[10px] uppercase tracking-widest font-semibold" style={{ color: T.jade }}>{t("Edit entry")}</p>
          <button onClick={onClose} aria-label={t("Close")} className="text-lg leading-none" style={{ color: T.mute }}>✕</button>
        </div>

        <div className="space-y-2.5">
          {divergence && (
            <p className="text-[10px]" style={{ color: T.brass }}>⚠ {divergence}</p>
          )}
          <div className="grid grid-cols-1 gap-2">
            <div>
              <Label htmlFor="edit-tx-amount">{t("Amount")}</Label>
              <MoneyInput id="edit-tx-amount" value={amt} onChange={(v) => money.set({ ...money.shown, amount: v })} placeholder="0" max={boxMax} describedBy={describedBy(line("money", "edit-tx-amount"))} />
              <ElsewhereLine id={elsewhereId("edit-tx-amount")} text={lines.money} />
            </div>
            <div>
              <Label htmlFor="edit-tx-date">{t("Date")}</Label>
              <DateFieldDMY id="edit-tx-date" value={date.shown} onChange={date.set} onTyping={date.touch} onUnfinished={setDateUnfinished} describedBy={describedBy(line("date", "edit-tx-date"))} />
              <ElsewhereLine id={elsewhereId("edit-tx-date")} text={lines.date} />
              {transaction.goalId && <FutureDateNote date={date.shown} />}
            </div>
          </div>
          {/* Foreign cash, model 2: the euros (labels approved, session 19). */}
          {fxRole && (
            <div>
              <Label htmlFor="edit-tx-fx">{fxRole === "exchange" ? t("Amount received") : t("Amount changed back")}</Label>
              <MoneyInput id="edit-tx-fx" value={fx.shown} onChange={fx.set} placeholder="0" max={moneyMaxFor("USD", lbpRateOf(financials))} describedBy={describedBy(line("fx", "edit-tx-fx"))} />
              <ElsewhereLine id={elsewhereId("edit-tx-fx")} text={lines.fx} />
            </div>
          )}
          <div>
            <Label htmlFor="edit-tx-desc">{t("Description")}</Label>
            <FocusInput id="edit-tx-desc" value={desc.shown} onChange={(e) => desc.set(e.target.value)} aria-describedby={describedBy(line("desc", "edit-tx-desc"))} />
            <ElsewhereLine id={elsewhereId("edit-tx-desc")} text={lines.desc} />
            {showRecurringNudge && (
              <div className="mt-2 rounded-xl px-3 py-2.5 flex items-center justify-between gap-2" style={{ background: T.brass + "14", border: `1px solid ${T.brass}30` }}>
                <p className="text-[11px]" style={{ color: T.brass }}>{t("You've logged this before in another month. Looks recurring.")}</p>
                <button
                  type="button"
                  onClick={convertToRecurring}
                  className="text-[11px] font-semibold px-2.5 py-1 rounded-lg flex-shrink-0 transition-opacity"
                  style={{ background: T.brass + "22", color: T.brass }}
                >
                  {t("Add to Recurring")}
                </button>
              </div>
            )}
          </div>
          {/* TODO 151: each line sits inside its field's own wrapper, so an empty one takes no room in this spaced column. */}
          {fxRole !== "back" && <div>
            <div className="grid grid-cols-2 gap-1.5">
              {TX_BUCKETS.filter((bkt) => fxRole !== "exchange" || isSpending(bkt.value)).map((bkt) => (
                <button key={bkt.value} onClick={() => selectBucket(bkt.value)}
                  aria-describedby={describedBy(line("kind", "edit-tx-type"))}
                  className="py-1.5 rounded-lg text-[10px] font-medium transition-all"
                  style={{ background: bucket === bkt.value ? bkt.color + "22" : T.ink, border: `1px solid ${bucket === bkt.value ? bkt.color : T.line}`, color: bucket === bkt.value ? bkt.color : T.mute }}>
                  {bkt.icon} {bkt.label}
                </button>
              ))}
            </div>
            <ElsewhereLine id={elsewhereId("edit-tx-type")} text={lines.kind} />
          </div>}
          {bucket === "TRANSFER" && !fxRole && (
            <div className="space-y-1.5">
              {/* 2.4.56 -- the amount above is always a magnitude; direction is this
                  explicit toggle, never a typed sign (MoneyInput strips any
                  "-" the user enters, so a signed field could never hold
                  one on re-edit). selectBucket already set a sensible
                  default when this bucket was just picked -- this lets the
                  user override it, e.g. a same-moment transfer entered on
                  the destination side instead of the source. */}
              <div className="grid grid-cols-2 gap-1.5">
                <button type="button" onClick={() => kind.set({ ...kind.shown, gained: true })} aria-pressed={transferGained}
                  aria-describedby={describedBy(line("kind", "edit-tx-type"))}
                  className="py-1.5 rounded-lg text-[10px] font-medium transition-all"
                  style={{ background: transferGained ? T.jade + "22" : T.ink, border: `1px solid ${transferGained ? T.jade : T.line}`, color: transferGained ? T.jade : T.mute }}>
                  {t("📥 Pool gained this")}
                </button>
                <button type="button" onClick={() => kind.set({ ...kind.shown, gained: false })} aria-pressed={!transferGained}
                  aria-describedby={describedBy(line("kind", "edit-tx-type"))}
                  className="py-1.5 rounded-lg text-[10px] font-medium transition-all"
                  style={{ background: !transferGained ? T.coral + "22" : T.ink, border: `1px solid ${!transferGained ? T.coral : T.line}`, color: !transferGained ? T.coral : T.mute }}>
                  {t("📤 Pool lost this")}
                </button>
              </div>
              <p className="text-[10px] px-1" style={{ color: T.mute }}>
                {t("Not counted as spending or income. Excluded from every budget total.")}
              </p>
              {loanable && (
                <div>
                  <Label htmlFor="edit-tx-borrowed-for">{t("Money borrowed for")}</Label>
                  <select
                    id="edit-tx-borrowed-for"
                    value={borrowed.value}
                    onChange={(e) => borrowedFor.set(e.target.value)}
                    aria-describedby={describedBy(borrowed.line && "edit-tx-borrowed-line", line("borrowed", "edit-tx-borrowed-for"))}
                    className="w-full rounded-lg px-2 py-1.5 text-[10px]"
                    style={{ background: T.ink, border: `1px solid ${T.line}`, color: T.text, outline: "none", colorScheme: "dark" }}
                  >
                    <option value="">{t("Not a loan")}</option>
                    {borrowed.offered.map((d) => (
                      <option key={d.id} value={d.id}>{d.name}</option>
                    ))}
                    {borrowed.ownDeleted && <option value={ownDebtId}>{BORROWED_TEXT.deletedDebt}</option>}
                  </select>
                  {borrowed.line && (
                    <p id="edit-tx-borrowed-line" role="status" className="text-[11px] mt-1.5 px-1 font-medium" style={{ color: T.brass }}>{borrowed.line}</p>
                  )}
                  <ElsewhereLine id={elsewhereId("edit-tx-borrowed-for")} text={lines.borrowed} />
                </div>
              )}
            </div>
          )}
          <div>
            <select
              id="edit-tx-category"
              value={category.shown}
              onChange={(e) => category.set(e.target.value)}
              aria-label={t("Category")}
              aria-describedby={describedBy(line("category", "edit-tx-category"))}
              className="w-full rounded-lg px-2 py-1.5 text-[10px]"
              style={{ background: T.ink, border: `1px solid ${T.line}`, color: T.text, outline: "none", colorScheme: "dark" }}
            >
              <option value="">{t("No category")}</option>
              <CategoryOptions customCategories={financials.customCategories} />
            </select>
            <ElsewhereLine id={elsewhereId("edit-tx-category")} text={lines.category} />
          </div>
          {/* Travel slice 2 (merged in session 19, 15d791f): labels approved in session 17. */}
          {trips.length > 0 && (
            <div>
              <select id="edit-tx-trip" value={trip.shown} onChange={(e) => trip.set(e.target.value)} aria-label={t("Trip")}
                aria-describedby={describedBy(line("trip", "edit-tx-trip"))}
                className="w-full rounded-lg px-2 py-1.5 text-[10px]"
                style={{ background: T.ink, border: `1px solid ${T.line}`, color: T.text, outline: "none", colorScheme: "dark" }}>
                <option value="">{t("No trip")}</option>
                {trips.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
              <ElsewhereLine id={elsewhereId("edit-tx-trip")} text={lines.trip} />
            </div>
          )}
          {(<>
          {/* 9-N phase 4b: the account's currencies, and the row's own if it isn't one of them. */}
          <CurrencyToggle value={currency} onChange={(c) => money.set({ ...money.shown, currency: c })}
            codes={ledgerCodes(financials).includes(liveCurrency) ? ledgerCodes(financials) : [...ledgerCodes(financials), liveCurrency]} />
          <div>
            <div className="grid grid-cols-3 gap-1.5 mb-1.5">
              {PM_OPTIONS.map((p) => (
                <button key={p.value} type="button"
                  onClick={() => payment.set({ ...payment.shown, method: p.value, cardId: p.value === "card" ? onlyCardId(cards) : null })}
                  aria-pressed={payMethod === p.value}
                  aria-describedby={describedBy(line("payment", "edit-tx-payment"))}
                  className="py-1.5 rounded-lg text-[10px] font-medium transition-all"
                  style={{ background: payMethod === p.value ? T.jade + "22" : T.ink, border: `1px solid ${payMethod === p.value ? T.jade : T.line}`, color: payMethod === p.value ? T.jade : T.mute }}
                >{p.icon} {p.label}</button>
              ))}
            </div>
            {payMethod === "card" && (
              <CardPicker cardId={cardId} onCardIdChange={(id) => payment.set({ ...payment.shown, cardId: id })} cards={cards} onSaveCard={saveCard} />
            )}
            {payMethod === "other" && (
              <FocusInput value={payNote} onChange={(e) => payment.set({ ...payment.shown, note: e.target.value })} placeholder={t("Who paid or how?")} />
            )}
            <ElsewhereLine id={elsewhereId("edit-tx-payment")} text={lines.payment} />
            {/* The recurring link's line (owner, 2026-12-09): always on the page, empty until it has something to say, as the
                other lines. It shows only once the link was detached here, so it sits where the "Settles" row below was,
                inside this always-present block (an empty line of its own in the column would add a gap). */}
            <ElsewhereLine id={elsewhereId("edit-tx-cycle")} text={lines.link} />
          </div>
          {cycleDate && (
            <div className="rounded-lg px-2.5 py-2 flex items-center justify-between gap-2" style={{ background: T.ink, border: `1px solid ${T.line}` }}>
              <p className="text-[10px]" style={{ color: T.mute }}>
                {tx("Settles: {name} · {date}", { name: <span style={{ color: T.text }}>{financials.recurring?.find((r) => r.id === transaction.recurringId)?.name ?? t("a deleted recurring item")}</span>, date: fmtDate(cycleDate) })}
              </p>
              <button
                type="button"
                onClick={() => link.set(null)}
                aria-label={t("Detach this transaction from its recurring cycle")}
                className="text-[10px] font-semibold px-2 py-1 rounded-lg transition-all flex-shrink-0"
                style={{ color: T.coral, border: `1px solid ${T.coral}40` }}
              >
                {t("Detach")}
              </button>
            </div>
          )}
          <div>
          {efAmount != null ? (
            <div className="rounded-lg px-2.5 py-2 space-y-1.5" style={{ background: T.ink, border: `1px solid ${T.line}` }}>
              <div className="flex items-center justify-between gap-2">
                <p className="text-[10px]" style={{ color: T.mute }}>{t("Emergency fund")}</p>
                <button type="button" onClick={() => ef.set(null)} aria-label={t("Detach this transaction from the emergency fund")} className="text-[10px] font-semibold px-2 py-1 rounded-lg transition-all flex-shrink-0" style={{ color: T.coral, border: `1px solid ${T.coral}40` }}>{t("Detach")}</button>
              </div>
              <MoneyInput id="edit-tx-ef" value={efAmount} onChange={ef.set} placeholder="0" max={boxMax} allowNegative describedBy={describedBy(line("ef", "edit-tx-ef"))} /> {/* a draw is negative, as the text says (session 8) */}
              <p className="text-[9px]" style={{ color: T.mute }}>{t("Positive adds to it, negative draws from it.")}</p>
            </div>
          ) : (
            <button type="button" onClick={() => ef.set(amt)} className="text-[10px] font-medium px-2.5 py-1.5 rounded-lg transition-all" style={{ color: T.jade, border: `1px solid ${T.jade}40` }}>{t("+ Link to Emergency fund")}</button>
          )}
          <ElsewhereLine id={elsewhereId("edit-tx-ef")} text={lines.ef} />
          </div>
          {showLinkedDebt && <div>
            <Label htmlFor="edit-tx-debt">{t("Linked debt")}</Label>
            <select
              id="edit-tx-debt"
              value={debtId ?? ""}
              onChange={(e) => {
                const id = e.target.value || undefined;
                debt.set({ debtId: id, adj: id ? debtAdjustment : undefined });
              }}
              aria-describedby={describedBy(line("debt", "edit-tx-debt"))}
              className="w-full rounded-lg px-2 py-1.5 text-[10px]"
              style={{ background: T.ink, border: `1px solid ${T.line}`, color: T.text, outline: "none", colorScheme: "dark" }}
            >
              <option value="">{t("Not linked")}</option>
              {financials.debts.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
              {goneLinkedIds.map((id) => <option key={id} value={id}>{BORROWED_TEXT.deletedDebt}</option>)}
            </select>
            <ElsewhereLine id={elsewhereId("edit-tx-debt")} text={lines.debt} />
          </div>}
          {debtId && (
            debtAdjustment != null ? (
              <div className="rounded-lg px-2.5 py-2 space-y-1.5" style={{ background: T.ink, border: `1px solid ${T.line}` }}>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[10px]" style={{ color: T.mute }}>{t("Debt correction")}</p>
                  <button type="button" onClick={() => debt.set({ debtId, adj: null })} aria-label={t("Detach this debt correction")} className="text-[10px] font-semibold px-2 py-1 rounded-lg transition-all flex-shrink-0" style={{ color: T.coral, border: `1px solid ${T.coral}40` }}>{t("Detach")}</button>
                </div>
                <MoneyInput id="edit-tx-debt-adj" value={debtAdjustment} onChange={(v) => debt.set({ debtId, adj: v })} placeholder="0" max={boxMax} allowNegative describedBy={describedBy(line("debt", "edit-tx-debt"))} />
                <p className="text-[9px]" style={{ color: T.mute }}>{t("Positive increases the debt, negative reduces it further.")}</p>
              </div>
            ) : (
              <button type="button" onClick={() => debt.set({ debtId, adj: "0" })} className="text-[10px] font-medium px-2.5 py-1.5 rounded-lg transition-all" style={{ color: T.jade, border: `1px solid ${T.jade}40` }}>{t("+ Add debt correction")}</button>
            )
          )}
          </>)}
        </div>

        <div className="flex gap-2 mt-5">
          <button onClick={save} disabled={!canSave} className="flex-1 px-3 py-2 rounded-xl text-sm font-semibold hover:opacity-90 disabled:opacity-40 disabled:pointer-events-none" style={{ background: T.jade, color: T.ink }}>{t("Save")}</button>
          <button onClick={onClose} className="px-3 py-2 rounded-xl text-sm" style={{ color: T.mute }}>{t("Cancel")}</button>
        </div>
      </div>

      {lbpConfirmAmount != null && (
        <LbpMistypeDialog
          amount={lbpConfirmAmount}
          currency={currency}
          about={bucket === "INCOME" || (bucket === "TRANSFER" && (transferGained || fxRole === "back")) ? "moneyIn" : undefined} // TODO 138
          onFix={() => setLbpConfirmAmount(null)}
          onSave={() => { setLbpConfirmAmount(null); commit(); }}
          closeOnEscape
        />
      )}
    </div>
  );
}
