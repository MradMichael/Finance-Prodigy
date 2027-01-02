"use client";

import { useRef, useState } from "react";
import { useDialogFocus } from "./useDialogFocus";
import { useDismiss } from "./useDismiss";
import type { LocalFinancials, StoredRecurring, StoredCard, PaymentMethod, RecurringFrequency, Currency } from "../lib/localData";
import { FREQ_LABELS, fmtDate, pendingBackfillCycles, moneyMaxFor, edited, lbpRateOf, categoryLabel, ledgerCodes, saveCard as storeCard, cardUnpicked } from "../lib/localData";
import { useTheme } from "../contexts/ThemeContext";
import { Label, FocusInput, MoneyInput, DateFieldDMY, CurrencyToggle, PaymentMethodPicker } from "./form/Primitives";
import { PAID_WITH, paidWithName, pickedPaidWith, savedPaidWith, withPaidWith } from "../lib/paidWith";
import CategoryOptions from "./form/CategoryOptions";
import { useTypedField, elsewhere, elsewhereId, describedBy, ElsewhereLine, named } from "./form/typedField";
import { parseAmount, overLimit } from "../lib/amount";
import { t } from "../lib/words";

type Bucket = "NEEDS" | "WANTS" | "SAVINGS";

/**
 * Shared edit surface for a recurring item -- opened from InputPanel's
 * Manage tab and from RecurringScreen alike (usability backlog, 2026-08-29;
 * see EditDebtSheet's own comment for why this isn't four independent
 * implementations). Ported verbatim from InputPanel's former inline
 * edit-recurring form, including the pre-migration backfill sub-panel
 * (2.4.31) that already lived inside it.
 */
export default function EditRecurringSheet({
  recurring, financials, onChange, onClose, onBackfillRecurring, backfillingIds,
}: {
  recurring: StoredRecurring;
  financials: LocalFinancials;
  onChange: (updated: LocalFinancials) => void;
  onClose: () => void;
  onBackfillRecurring?: (recurringId: string, dueDate: Date) => void;
  backfillingIds?: Set<string>;
}) {
  const T = useTheme();
  const sheetRef = useRef<HTMLDivElement>(null);
  useDialogFocus(sheetRef, true, onClose); // A11Y-02: a named modal dialog, focus in and back; U8 (session 32): Escape closes it
  const dismiss = useDismiss(sheetRef, onClose); // TODO 146: a tap outside, and Back
  const update = (patch: Partial<LocalFinancials>) => onChange({ ...financials, ...patch });
  const BUCKETS: { value: Bucket; label: string; icon: string; color: string }[] = [
    { value: "NEEDS",   label: t("Needs"),   icon: "🏠", color: T.sky   },
    { value: "WANTS",   label: t("Wants"),   icon: "✨", color: T.brass },
    { value: "SAVINGS", label: t("Savings"), icon: "💰", color: T.jade  },
  ];

  // TODO 151 (owner-approved 2026-12-07): Edit asset's rule, field by field (components/form/typedField.tsx). An untouched
  // field shows the payment as it is now (`recurring` is the page's current one); Save writes only the fields typed that
  // differ from the payment at Save, and with nothing changed writes nothing and stamps nothing. The amount and its currency
  // are one unit, and so is how it ends: touched, the unit is saved as shown; untouched, it's kept as the payment has it now.
  // A field typed here and also changed on another device says so under it (Q1).
  const name     = useTypedField(recurring.name, (v) => v);
  const emoji    = useTypedField(recurring.emoji, (v) => v);
  // TODO 152: a missing amount shows empty, never "null".
  const money    = useTypedField({ amount: recurring.amount, currency: recurring.currency }, (v) => ({ amount: v.amount === null ? "" : String(v.amount), currency: v.currency as Currency }));
  const freq     = useTypedField(recurring.frequency, (v) => v);
  const bucket   = useTypedField<Bucket, Bucket>(recurring.bucket, (v) => v);
  const category = useTypedField(recurring.category ?? "", (v) => v);
  // How it's paid is one unit: the way, and its card.
  const cards = financials.cards ?? [];
  const wayNow = savedPaidWith(recurring, cards);
  const paid     = useTypedField({ method: (wayNow?.paymentMethod ?? null) as PaymentMethod | null, cardId: wayNow?.cardId ?? null }, (v) => v);
  function saveCard(type: StoredCard["type"], last4: string): StoredCard | null {
    const saved = storeCard(cards, type, last4);
    if (saved && saved.cards !== cards) update({ cards: saved.cards });
    return saved?.card ?? null;
  }
  const start    = useTypedField(recurring.startDate, (v) => v);
  const ends     = useTypedField({ endDate: recurring.endDate ?? null, totalAmount: recurring.totalAmount ?? null }, (v) => ({
    type: (v.endDate ? "date" : v.totalAmount ? "amount" : "infinite") as "infinite" | "date" | "amount",
    end: v.endDate ?? "", total: v.totalAmount ? String(v.totalAmount) : "",
  }));
  const currency = money.shown.currency;
  const max = moneyMaxFor(currency, lbpRateOf(financials), financials.rates);

  // What Save would write, field by field: undefined is no change.
  const nameNow = name.shown.trim();
  const emojiNow = emoji.shown || "🔁";
  const amountNow = parseAmount(money.shown.amount);
  const endsNow = {
    endDate:     ends.shown.type === "date"   ? (ends.shown.end.trim() || null) : null,
    totalAmount: ends.shown.type === "amount" ? (parseAmount(ends.shown.total) || null) : null,
  };
  const way = pickedPaidWith(cards, paid.shown.method, paid.shown.cardId);
  const writes = {
    name: name.typed !== null && nameNow !== recurring.name ? nameNow : undefined,
    emoji: emoji.typed !== null && emojiNow !== recurring.emoji ? emojiNow : undefined,
    money: money.typed !== null && (amountNow !== recurring.amount || currency !== recurring.currency) ? { amount: amountNow, currency } : undefined,
    freq: freq.typed !== null && freq.typed !== recurring.frequency ? freq.typed : undefined,
    bucket: bucket.typed !== null && bucket.typed !== recurring.bucket ? bucket.typed : undefined,
    category: category.typed !== null && (category.typed || undefined) !== (recurring.category || undefined) ? { v: category.typed || undefined } : undefined,
    paid: paid.typed !== null && way && (way.paymentMethod !== wayNow?.paymentMethod || way.cardId !== wayNow?.cardId) ? way : undefined,
    start: start.typed !== null && start.typed !== recurring.startDate ? start.typed : undefined,
    ends: ends.typed !== null && (endsNow.endDate !== (recurring.endDate ?? null) || endsNow.totalAmount !== (recurring.totalAmount ?? null)) ? endsNow : undefined,
  };
  const bucketLabel = (b: Bucket) => BUCKETS.find((x) => x.value === b)?.label ?? b;
  const lines = {
    name: name.clash(writes.name !== undefined) ? elsewhere.text(recurring.name) : null,
    emoji: emoji.clash(writes.emoji !== undefined) ? elsewhere.emoji(recurring.emoji) : null,
    money: money.clash(writes.money !== undefined) ? elsewhere.money(recurring.amount, recurring.currency) : null,
    freq: freq.clash(writes.freq !== undefined) ? elsewhere.choice(FREQ_LABELS[recurring.frequency]) : null,
    bucket: bucket.clash(writes.bucket !== undefined) ? elsewhere.choice(bucketLabel(recurring.bucket)) : null,
    category: category.clash(writes.category !== undefined) ? elsewhere.choice(recurring.category ? categoryLabel(recurring.category, financials.customCategories) : t("No category")) : null,
    paid: paid.clash(writes.paid !== undefined) && wayNow ? elsewhere.choice(paidWithName(wayNow)) : null,
    start: start.clash(writes.start !== undefined) ? elsewhere.date(recurring.startDate) : null,
    ends: ends.clash(writes.ends !== undefined) ? elsewhere.ends(recurring.endDate, recurring.totalAmount, recurring.currency) : null,
  };
  const line = (key: keyof typeof lines, fieldId: string) => (lines[key] ? elsewhereId(fieldId) : null);

  const pendingBackfill = pendingBackfillCycles(recurring, financials.transactions);

  // Owner, 2026-12-09: Save waits while a date is half-typed ("Finish the date to save." under it). The end date's field
  // says it's no longer unfinished when it leaves the screen (how it ends set to Never or a total).
  const [startUnfinished, setStartUnfinished] = useState(false);
  const [endUnfinished, setEndUnfinished] = useState(false);

  function save() {
    if (startUnfinished || endUnfinished) return;
    if (!nameNow || amountNow === null || !start.shown) return;
    if (Object.values(writes).every((w) => w === undefined)) { onClose(); return; } // nothing changed: nothing written, no edit time
    update({
      recurring: (financials.recurring ?? []).map((r) => r.id !== recurring.id ? r : edited({
        ...(writes.paid ? withPaidWith(r, writes.paid) : r),
        ...(writes.name !== undefined ? { name: writes.name } : {}),
        ...(writes.emoji !== undefined ? { emoji: writes.emoji } : {}),
        ...(writes.money ? writes.money : {}),
        ...(writes.freq !== undefined ? { frequency: writes.freq } : {}),
        ...(writes.bucket !== undefined ? { bucket: writes.bucket } : {}),
        ...(writes.category ? { category: writes.category.v } : {}),
        ...(writes.start !== undefined ? { startDate: writes.start } : {}),
        ...(writes.ends ? writes.ends : {}),
      })),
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
        aria-labelledby="edit-recurring-title"
        className="w-full max-w-sm rounded-2xl p-6 shadow-2xl max-h-[90vh] overflow-y-auto"
        style={{ background: T.panel, border: `1px solid ${T.line}` }}
      >
        <div className="flex items-center justify-between mb-4">
          <p id="edit-recurring-title" className="text-[10px] uppercase tracking-widest font-semibold" style={{ color: T.jade }}>{t("Edit recurring")}</p>
          <button onClick={onClose} aria-label={t("Close")} className="text-lg leading-none" style={{ color: T.mute }}>✕</button>
        </div>

        <div className="space-y-2.5">
          {/* Owner, 2026-12-09: a row of narrow boxes says its lines full width under the row, each naming its field. */}
          <div>
          <div className="flex gap-2">
            <div style={{ width: 68 }}>
              <Label htmlFor="edit-rec-emoji">{t("Icon")}</Label>
              <FocusInput id="edit-rec-emoji" value={emoji.shown} onChange={(e) => emoji.set(e.target.value)} aria-describedby={describedBy(line("emoji", "edit-rec-emoji"))} />
            </div>
            <div className="flex-1">
              <Label htmlFor="edit-rec-name">{t("Name")}</Label>
              <FocusInput id="edit-rec-name" value={name.shown} onChange={(e) => name.set(e.target.value)} aria-describedby={describedBy(line("name", "edit-rec-name"))} />
            </div>
          </div>
          <ElsewhereLine id={elsewhereId("edit-rec-emoji")} text={named(t("Icon"), lines.emoji)} />
          <ElsewhereLine id={elsewhereId("edit-rec-name")} text={named(t("Name"), lines.name)} />
          </div>
          <div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor="edit-rec-amount">{t("Amount")}</Label>
              <MoneyInput id="edit-rec-amount" value={money.shown.amount} onChange={(v) => money.set({ ...money.shown, amount: v })} placeholder="0" max={max} describedBy={describedBy(line("money", "edit-rec-amount"))} />
            </div>
            <div>
              <Label htmlFor="edit-rec-freq">{t("Frequency")}</Label>
              <select id="edit-rec-freq" value={freq.shown} onChange={(e) => freq.set(e.target.value as RecurringFrequency)}
                aria-describedby={describedBy(line("freq", "edit-rec-freq"))}
                className="w-full rounded-xl px-3 py-2.5 text-sm"
                style={{ background: T.ink, border: `1px solid ${T.line}`, color: T.text, outline: "none", colorScheme: "dark" }}>
                {(Object.keys(FREQ_LABELS) as RecurringFrequency[]).map((f) => (
                  <option key={f} value={f}>{FREQ_LABELS[f]}</option>
                ))}
              </select>
            </div>
          </div>
          <ElsewhereLine id={elsewhereId("edit-rec-amount")} text={named(t("Amount"), lines.money)} />
          <ElsewhereLine id={elsewhereId("edit-rec-freq")} text={named(t("Frequency"), lines.freq)} />
          </div>
          <div>
            <Label>{t("Currency")}</Label>
            {/* 9-N phase 4b: the account's currencies, and the item's own if it isn't one of them. */}
            <CurrencyToggle value={currency} onChange={(c) => money.set({ ...money.shown, currency: c })}
              codes={ledgerCodes(financials).includes(recurring.currency ?? "USD") ? ledgerCodes(financials) : [...ledgerCodes(financials), recurring.currency ?? "USD"]} />
          </div>
          <div>
            <Label>{t("Type")}</Label>
            <div className="grid grid-cols-3 gap-1.5">
              {BUCKETS.map((bkt) => (
                <button key={bkt.value} onClick={() => bucket.set(bkt.value)}
                  aria-label={bkt.label}
                  aria-pressed={bucket.shown === bkt.value}
                  aria-describedby={describedBy(line("bucket", "edit-rec-type"))}
                  className="py-1.5 rounded-xl text-[10px] font-medium transition-all"
                  style={{ background: bucket.shown === bkt.value ? bkt.color + "22" : T.ink, border: `1px solid ${bucket.shown === bkt.value ? bkt.color : T.line}`, color: bucket.shown === bkt.value ? bkt.color : T.mute }}>
                  {bkt.icon} {bkt.label}
                </button>
              ))}
            </div>
            <ElsewhereLine id={elsewhereId("edit-rec-type")} text={lines.bucket} />
          </div>
          <div>
            <Label htmlFor="edit-rec-category">{t("Category")}</Label>
            <select
              id="edit-rec-category"
              value={category.shown}
              onChange={(e) => category.set(e.target.value)}
              aria-describedby={describedBy(line("category", "edit-rec-category"))}
              className="w-full rounded-xl px-3 py-2 text-xs"
              style={{ background: T.ink, border: `1px solid ${T.line}`, color: T.text, outline: "none", colorScheme: "dark" }}
            >
              <option value="">{t("No category")}</option>
              <CategoryOptions customCategories={financials.customCategories} />
            </select>
            <ElsewhereLine id={elsewhereId("edit-rec-category")} text={lines.category} />
          </div>
          <div>
            <PaymentMethodPicker label={PAID_WITH.label} value={paid.shown.method} onChange={(method) => paid.set({ method, cardId: null })}
              cardId={paid.shown.cardId} onCardIdChange={(cardId) => { if (cardId) paid.set({ method: "card", cardId }); }} cards={cards} onSaveCard={saveCard} />
            {!cardUnpicked(cards, paid.shown.method, paid.shown.cardId) && <p className="text-[10px] mt-1 px-1" style={{ color: T.mute }}>{paid.shown.method === "card" && !paid.shown.cardId ? PAID_WITH.chooseCard : PAID_WITH.hint}</p>}
            <ElsewhereLine id={elsewhereId("edit-rec-paid")} text={lines.paid} />
          </div>
          <div>
            <Label htmlFor="edit-rec-start">{t("Start date")}</Label>
            <DateFieldDMY id="edit-rec-start" value={start.shown} onChange={start.set} onTyping={start.touch} onUnfinished={setStartUnfinished} describedBy={describedBy(line("start", "edit-rec-start"))} />
            <ElsewhereLine id={elsewhereId("edit-rec-start")} text={lines.start} />
          </div>
          <div>
            <Label>{t("Ends")}</Label>
            <div className="grid grid-cols-3 gap-1.5 mb-2">
              {(["infinite", "date", "amount"] as const).map((type) => (
                <button key={type} onClick={() => ends.set({ ...ends.shown, type })}
                  aria-describedby={describedBy(line("ends", "edit-rec-ends"))}
                  className="py-1.5 rounded-xl text-[10px] font-medium transition-all"
                  style={{ background: ends.shown.type === type ? T.jade + "22" : T.ink, border: `1px solid ${ends.shown.type === type ? T.jade : T.line}`, color: ends.shown.type === type ? T.jade : T.mute }}>
                  {type === "infinite" ? t("∞ Never") : type === "date" ? t("📅 Date") : t("💰 Amount")}
                </button>
              ))}
            </div>
            {ends.shown.type === "date" && <DateFieldDMY id="edit-rec-end" value={ends.shown.end} onChange={(v) => ends.set({ ...ends.shown, end: v })} onTyping={ends.touch} onUnfinished={setEndUnfinished} describedBy={describedBy(line("ends", "edit-rec-ends"))} />}
            {ends.shown.type === "amount" && <MoneyInput id="edit-rec-total" value={ends.shown.total} onChange={(v) => ends.set({ ...ends.shown, total: v })} placeholder={t("Total amount e.g. 10,000")} max={max} describedBy={describedBy(line("ends", "edit-rec-ends"))} />}
            <ElsewhereLine id={elsewhereId("edit-rec-ends")} text={lines.ends} />
          </div>
        </div>

        <div className="flex gap-2 mt-5">
          <button onClick={save} disabled={overLimit(money.shown.amount, max) || (ends.shown.type === "amount" && overLimit(ends.shown.total, max)) /* TODO 152, PR C (M9) */ || startUnfinished || endUnfinished} className="flex-1 px-3 py-2 rounded-xl text-sm font-semibold hover:opacity-90 disabled:opacity-40 disabled:pointer-events-none" style={{ background: T.jade, color: T.ink }}>{t("Save")}</button>
          <button onClick={onClose} className="px-3 py-2 rounded-xl text-sm" style={{ color: T.mute }}>{t("Cancel")}</button>
        </div>

        {pendingBackfill.length > 0 && onBackfillRecurring && (
          <div className="mt-4 pt-4 space-y-1.5" style={{ borderTop: `1px solid ${T.line}` }}>
            <p className="text-[10px] uppercase tracking-widest font-semibold" style={{ color: T.brass }}>
              {t("Pre-migration cycles")}
            </p>
            <p className="text-[10px]" style={{ color: T.mute }}>
              {t("From before this item started requiring confirmation. Not assumed paid -- mark any you actually paid.")}
            </p>
            {pendingBackfill.map((cycleDate) => {
              const cycleISO = cycleDate.toISOString().slice(0, 10);
              const key = `${recurring.id}:${cycleISO}`;
              const inFlight = backfillingIds?.has(key);
              return (
                <div key={cycleISO} className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5" style={{ background: T.ink }}>
                  <span className="text-[11px]" style={{ color: T.text }}>{fmtDate(cycleISO)}</span>
                  <button
                    onClick={() => onBackfillRecurring(recurring.id, cycleDate)}
                    disabled={inFlight}
                    className="text-[10px] font-semibold px-2 py-1 rounded-lg transition-all disabled:opacity-40 disabled:hover:opacity-40"
                    style={{ background: T.jade + "22", color: T.jade }}
                  >
                    {inFlight ? t("Confirming…") : t("Confirm")}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
