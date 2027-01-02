"use client";

// InputPanel split, S12 (session 55): My Finances' Log an entry section, moved here line for line, with the
// functions that save an entry. The section's header stays in InputPanel, and so do the things other sections
// share: the toast, the lira dialog, saving a card, and "Log again" (which fills this form from a row).
import { currentCycleKey, cycleKeyForISO, type Payday } from "../../lib/period";
import { useState, useEffect, useMemo, useRef } from "react";
import type { LocalFinancials, Currency, PaymentMethod, StoredCard, StoredTransaction } from "../../lib/localData";
import { uid, todayISO, withRate, looksRecurring, buildQuickRecurring, quickRecurringStart, matchCategoryRule, roundMoney, moneyMaxFor, cardRef, onlyCardId, cardUnpicked, edited, saveCard as storeCard, toUSDOn, lbpRateOf, ledgerCodes, liveRateFor, buildNewDebt, earlySalaryPatch, fmtDate } from "../../lib/localData";
import { PAID_WITH, paymentLogged } from "../../lib/paidWith";
import type { Session } from "../../lib/auth";
import type { computeDashboard } from "../../lib/computeDashboard";
import type { periodNoun } from "../../lib/period";
import type { Bucket, TxBucket } from "../InputPanel";
import { useTheme } from "../../contexts/ThemeContext";
import { Label, FocusInput, MoneyInput, PrimaryBtn, CurrencyToggle, DateFieldDMY, PM_OPTIONS, CARD_TYPES, cardTypeName } from "../form/Primitives";
import { plainDigits, typedPlain } from "../../lib/digits";
import { fmtCur } from "../screens/shared";
import CategoryOptions from "../form/CategoryOptions";
import RateAgeChip from "../RateAgeChip";
import { looksLikeMistypedIn, entryDescription } from "../../lib/entryGuards";
import { looksBorrowedOrPaidBack } from "../../lib/notIncome";
import { borrowedForPick, NEW_DEBT } from "../../lib/borrowedFor";
import { CARD_BILL_TEXT, OTHER_CARD, buildCardBill, cardBillPick, cardBillTargets, looksLikeCardBill } from "../../lib/cardBill";
import type { LbpAbout } from "../LbpMistypeDialog";
import { parseAmount, overLimit } from "../../lib/amount";
import { NotCountedLine } from "../MissingLines";
import { savingsTargetWords } from "../../lib/savingsTargetNote";
import { dollars } from "../../lib/figures";
import { thisPeriod } from "../../lib/phrases";
import { t } from "../../lib/words";

/**
 * U5 (owner, session 33, DECISIONS_PENDING 14 (a)): the last currency and payment method (and card) an entry
 * was logged with on this device. A preference kept in this browser only: never in the account's data,
 * never synced. Anything unreadable, or a card that's gone, falls back to the form's defaults.
 */
function rememberedEntry(userId: string | undefined, cards: StoredCard[], codes: readonly string[]): { currency: Currency; paymentMethod: PaymentMethod; cardId: string | null } | null {
  if (!userId) return null;
  try {
    const v = JSON.parse(localStorage.getItem(`essa_entry_last_${userId}`) ?? "null");
    // 9-N phase 4b: any of the account's currencies (it was USD or LBP only); one no longer listed falls back.
    if (!v || typeof v.currency !== "string" || !codes.includes(v.currency) || !["cash", "card", "other"].includes(v.paymentMethod)) return null;
    const cardOk = v.paymentMethod === "card" && typeof v.cardId === "string" && cards.some((c) => c.id === v.cardId);
    return { currency: v.currency, paymentMethod: v.paymentMethod === "card" && !cardOk ? "cash" : v.paymentMethod, cardId: cardOk ? v.cardId : null };
  } catch { return null; }
}

function rememberEntry(userId: string | undefined, e: { currency: Currency; paymentMethod: PaymentMethod; cardId?: string }): void {
  if (!userId) return;
  try {
    localStorage.setItem(`essa_entry_last_${userId}`, JSON.stringify(e.paymentMethod === "card" && e.cardId ? e : { currency: e.currency, paymentMethod: e.paymentMethod }));
  } catch { /* a preference: nothing to do if this browser refuses it */ }
}

/** Log an entry: its form's state. InputPanel calls this, so the state lives there and what is typed survives closing the section, as before the move. */
export function useEntryForm(session: Session | undefined, financials: LocalFinancials) {
  // Transaction form
  const [remembered] = useState(() => rememberedEntry(session?.userId, financials.cards ?? [], ledgerCodes(financials)));
  const [txAmt,    setTxAmt]    = useState("");
  // null: no type picked. Only after an Income or a Transfer was saved (TODO 140, owner, session 69's follow-ups): the next
  // entry waits until one is tapped. Never stored.
  const [txBucket, setTxBucket] = useState<TxBucket | null>("NEEDS");
  // T9 (owner, session 33, DECISIONS_PENDING 21 (a)): set once a type tile is clicked for this entry.
  const [bucketTouched, setBucketTouched] = useState(false);
  const [txCategory, setTxCategory] = useState<string>("");
  const [txDesc,   setTxDesc]   = useState("");
  const [txDate,   setTxDate]   = useState(todayISO());
  // Session 22, item 1b (approved and merged in session 23, 2f5d30c): the Trip follows the date (a spend inside a trip's dates defaults to it) until
  // the person picks one, "No trip" included. Income and transfers default to no trip.
  const [txTripPick, setTxTripPick] = useState<string | null>(null);
  const [txCurrency,  setTxCurrency]  = useState<Currency>(remembered?.currency ?? "USD");
  // Batch C (dual-currency single transaction, 2026-08-31): one real
  // payment split across both currencies ($10 USD + L£200,000 as one
  // bill). Deliberately excludes EF/debt-linking and the card-add flow's
  // typo guard -- kept to the case actually asked for, not a redesign of
  // the whole entry form. See localData.ts's linkedPaymentId doc comment
  // for what this does and does not do downstream.
  const [txSplitMode, setTxSplitMode] = useState(false);
  const [txSplitUSD,  setTxSplitUSD]  = useState("");
  const [txSplitLBP,  setTxSplitLBP]  = useState("");
  // 9-N phase 6: the split's two currencies. USD and LBP until a third currency exists; the two boxes keep
  // their ids (tx-split-usd is the first leg, tx-split-lbp the second) whichever currencies they hold.
  const [txSplitA,    setTxSplitA]    = useState<string>("USD");
  const [txSplitB,    setTxSplitB]    = useState<string>("LBP");
  const [txPayMethod, setTxPayMethod] = useState<PaymentMethod>(remembered?.paymentMethod ?? "cash");
  const [txPayNote,   setTxPayNote]   = useState("");
  const [txAddToEF,   setTxAddToEF]   = useState(false);
  const [txFromEF,    setTxFromEF]    = useState(false);
  // Phase 2.6.3c: how much of this transaction is EF-related -- blank means
  // "the full transaction amount" (today's implicit behavior, zero extra
  // typing for the common case), a typed value overrides it down to a
  // partial amount. Entered in the transaction's own currency, like txAmt
  // itself -- converted to USD at commit, the same way efAmtUSD is.
  const [txEfAmt,     setTxEfAmt]     = useState("");
  const [txCardId,    setTxCardId]    = useState<string | null>(remembered?.cardId ?? null);
  const [showAddCard, setShowAddCard] = useState(false);
  const [newCardType, setNewCardType] = useState<StoredCard["type"]>("Visa");
  const [newCardLast4, setNewCardLast4] = useState("");
  // Session 68's plan, step C (owner approved, session 69): "Money borrowed for" on a Transfer: "" (Not a loan), a
  // debt's id, or "new" (A new debt).
  const [txBorrowedFor, setTxBorrowedFor] = useState("");
  // Step E (session 69): "Keep as income" hides the gentle question until the form is cleared (an entry saved).
  const [txKeptAsIncome, setTxKeptAsIncome] = useState(false);
  // Paying off a card (docs/plans/four-from-the-audit.md, 1): a Transfer that leaves its pool, for the card picked.
  const [txCardBill, setTxCardBill] = useState(false);
  const [txCardBillFor, setTxCardBillFor] = useState("");
  return { txCardBill, setTxCardBill, txCardBillFor, setTxCardBillFor, txKeptAsIncome, setTxKeptAsIncome, txBorrowedFor, setTxBorrowedFor, remembered, txAmt, setTxAmt, txBucket, setTxBucket, bucketTouched, setBucketTouched, txCategory, setTxCategory, txDesc, setTxDesc, txDate, setTxDate, txTripPick, setTxTripPick, txCurrency, setTxCurrency, txSplitMode, setTxSplitMode, txSplitUSD, setTxSplitUSD, txSplitLBP, setTxSplitLBP, txSplitA, setTxSplitA, txSplitB, setTxSplitB, txPayMethod, setTxPayMethod, txPayNote, setTxPayNote, txAddToEF, setTxAddToEF, txFromEF, setTxFromEF, txEfAmt, setTxEfAmt, txCardId, setTxCardId, showAddCard, setShowAddCard, newCardType, setNewCardType, newCardLast4, setNewCardLast4 };
}

export default function EntrySection({ financials, dashData, session, update, lbpRate, cards, saveCard, showToast, setLbpConfirm, TX_BUCKETS, activeTx, noun, startDay, savOut, txTrip, looksLikeSalary, form }: {
  financials: LocalFinancials;
  dashData: ReturnType<typeof computeDashboard>;
  session: Session | undefined;
  update: (patch: Partial<LocalFinancials>) => void;
  lbpRate: number;
  cards: StoredCard[];
  saveCard: (type: StoredCard["type"], last4: string) => StoredCard | null;
  showToast: (msg: string) => void;
  setLbpConfirm: (v: { amount: number; proceed: () => void; about?: LbpAbout; currency?: string } | null) => void;
  TX_BUCKETS: { value: TxBucket; label: string; icon: string; color: string }[];
  activeTx: StoredTransaction[];
  noun: ReturnType<typeof periodNoun>;
  startDay: Payday; // TODO 171: the payday log, or one day
  savOut: number;
  txTrip: string;
  looksLikeSalary: boolean;
  form: ReturnType<typeof useEntryForm>;
}) {
  const T = useTheme();
  const { txCardBill, setTxCardBill, txCardBillFor, setTxCardBillFor, txKeptAsIncome, setTxKeptAsIncome, txBorrowedFor, setTxBorrowedFor, txAmt, setTxAmt, txBucket, setTxBucket, setBucketTouched, txCategory, setTxCategory, txDesc, setTxDesc, txDate, setTxDate, setTxTripPick, txCurrency, setTxCurrency, txSplitMode, setTxSplitMode, txSplitUSD, setTxSplitUSD, txSplitLBP, setTxSplitLBP, txSplitA, setTxSplitA, txSplitB, setTxSplitB, txPayMethod, setTxPayMethod, txPayNote, setTxPayNote, txAddToEF, setTxAddToEF, txFromEF, setTxFromEF, txEfAmt, setTxEfAmt, txCardId, setTxCardId, showAddCard, setShowAddCard, newCardType, setNewCardType, newCardLast4, setNewCardLast4 } = form;

  // TODO 139 (owner, session 69's follow-ups): "Money borrowed for", one value shown, described and saved. Only on a
  // Transfer that isn't split; a pick left from an earlier type, or whose debt left the list, isn't saved.
  const borrowed = useMemo(() => borrowedForPick(txBorrowedFor, financials.debts, financials.transactions), [txBorrowedFor, financials.debts, financials.transactions]);
  // Any other type picked, here or by the page, ends "Paying off a card".
  const cardBill = txCardBill && txBucket === "TRANSFER" && !txSplitMode;
  const cardTargets = cardBill ? cardBillTargets(financials, { method: txPayMethod, cardId: txCardId }) : [];
  const cardPick = cardBill ? cardBillPick(txCardBillFor, cardTargets) : "";
  const loanPick = txBucket === "TRANSFER" && !txSplitMode && !cardBill ? borrowed.value : "";
  // 9-N phase 6: the split's two currencies, each one of the person's and never the same.
  const splitCodes = ledgerCodes(financials);
  const manyCodes = splitCodes.length > 2;
  const splitA = splitCodes.includes(txSplitA) ? txSplitA : "USD";
  const splitB = splitCodes.includes(txSplitB) && txSplitB !== splitA ? txSplitB : splitCodes.find((c) => c !== splitA)!;
  const splitMaxA = moneyMaxFor(splitA, lbpRate, financials.rates);
  const splitMaxB = moneyMaxFor(splitB, lbpRate, financials.rates);

  // The question's buttons disappear with it: the focus goes to what the button filled in ("Money borrowed for"), or to
  // the description after "Keep as income" (TODO 143). Not to a text field on a touch screen, where the keyboard would
  // cover the form (as Log again).
  const borrowedForRef = useRef<HTMLSelectElement>(null);
  const focusNext = useRef<"list" | "description" | null>(null);
  useEffect(() => {
    const to = focusNext.current;
    focusNext.current = null;
    if (to === "list") borrowedForRef.current?.focus();
    const touch = typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
    if (to === "description" && !touch) document.getElementById("tx-desc")?.focus();
  });

  /** After a save: an Income or a Transfer leaves the next entry's type to be picked (TODO 140). */
  function afterSaveType() {
    setBucketTouched(false);
    if (txBucket === "INCOME" || txBucket === "TRANSFER") setTxBucket(null);
  }

  function pickCardBill() {
    setTxCardBill(true); setTxBucket("TRANSFER"); setBucketTouched(true);
    setTxBorrowedFor(""); setTxAddToEF(false); setTxFromEF(false); setTxEfAmt("");
  }

  // TODO 138 (owner, session 69's follow-ups): the lira check's words. The form's Transfer is always money arriving.
  const lbpAbout: LbpAbout | undefined = !cardBill && (txBucket === "INCOME" || txBucket === "TRANSFER") ? "moneyIn" : undefined;

  function addTransaction() {
    const amt = parseAmount(txAmt);
    if (!amt || amt <= 0 || !txBucket) return;
    if (looksLikeMistypedIn(financials, amt, txCurrency)) { // 9-N phase 4b: against the entry's own currency's rate
      setLbpConfirm({ amount: amt, about: lbpAbout, currency: txCurrency, proceed: commitTransaction });
      return;
    }
    commitTransaction();
  }

  // Shared by commitTransaction and commitSplitTransaction -- resolves the
  // card being paid with (saves a new one if the add-card panel is open),
  // so this small but easy-to-get-wrong bit of logic isn't duplicated.
  // A card typed into the open panel comes back as `cards`, for the caller to
  // write in the SAME update as the entry: saving it in an update of its own
  // lost it, because the entry's update was built from the older state and
  // replaced it (the lost-card bug, owner's item 6, session 6).
  function resolveCard(): { cardId?: string; cardLabel?: string; cards?: StoredCard[] } {
    if (txPayMethod !== "card") return {};
    if (showAddCard) {
      const saved = storeCard(cards, newCardType, newCardLast4);
      if (saved) {
        setNewCardLast4(""); setShowAddCard(false);
        return { cardId: saved.card.id, cardLabel: saved.card.label, ...(saved.cards !== cards ? { cards: saved.cards } : {}) };
      }
      return {};
    }
    return cardRef(cards, txPayMethod, txCardId);
  }

  function commitTransaction() {
    const amt = parseAmount(txAmt);
    if (!amt || amt <= 0 || !txBucket) return;
    if (cardBill) { commitCardBill(amt); return; }
    const { cardId, cardLabel, cards: withNewCard } = resolveCard();
    const description = entryDescription(txDesc, txBucket);
    // "If null only": a category rule only ever fills in a category the
    // user hasn't already picked -- never overrides an explicit choice.
    const autoCategory = txCategory || matchCategoryRule(description, financials.categoryRules);
    // Phase 2.6.3c: EF is now a real, signed field on the transaction itself
    // instead of a side-effect mutation of emergencyFundBalance -- blank
    // txEfAmt means "the full transaction amount" (today's implicit
    // behavior); a typed value makes a partial amount representable (e.g.
    // "$300 of this $325 came from EF," 2.4.27's exact case). Entered in the
    // transaction's own currency like txAmt itself, converted the same way.
    const efAmtRaw = parseAmount(txEfAmt) ?? amt;
    // Plan J: a backdated entry's draw at its own day's rate, as every figure prices it.
    const efAmtUSD = toUSDOn(financials, efAmtRaw, txCurrency, txDate) ?? 0; // 9-N phase 2: any currency, at its day's rate
    // Step C (session 69): money borrowed (loanPick, above). "A new debt" is the entry's amount, currency and date,
    // interest and minimum 0, named by the description or "Loan".
    const newDebt = loanPick === NEW_DEBT ? buildNewDebt({ name: txDesc.trim() || "Loan", balance: amt, apr: 0, minPayment: 0, currency: txCurrency, openedDate: txDate }, lbpRateOf(financials)) : null;
    const borrowedForDebtId = newDebt ? newDebt.id : loanPick || undefined;
    const now = new Date().toISOString();
    const tx: StoredTransaction = {
      id: uid(), amount: amt, currency: txCurrency, bucket: txBucket,
      description,
      date: txDate,
      paymentMethod: txPayMethod,
      createdAt: now, updatedAt: now,
      ...withRate(txCurrency, lbpRateOf(financials)),
      ...(autoCategory ? { category: autoCategory } : {}),
      ...(txPayMethod === "other" && txPayNote.trim() ? { paymentNote: txPayNote.trim() } : {}),
      ...(cardId ? { cardId, cardLabel } : {}),
      ...(txTrip ? { tripId: txTrip } : {}),
      ...(txBucket === "SAVINGS" && txAddToEF ? { efAmount: roundMoney(efAmtUSD) } : {}),
      ...(txBucket !== "SAVINGS" && txBucket !== "INCOME" && txBucket !== "TRANSFER" && txFromEF ? { efAmount: roundMoney(-efAmtUSD) } : {}),
      ...(borrowedForDebtId ? { borrowedForDebtId } : {}),
    };
    // The entry and, for "A new debt", the debt in ONE update.
    update({ transactions: [tx, ...financials.transactions], ...(withNewCard ? { cards: withNewCard } : {}), ...(newDebt ? { debts: [...financials.debts, edited(newDebt)] } : {}) });
    setTxBorrowedFor(""); setTxKeptAsIncome(false);
    setTxAmt(""); setTxDesc(""); setTxPayNote(""); setTxAddToEF(false); setTxFromEF(false); setTxEfAmt(""); setTxCategory(""); setTxTripPick(null);
    afterSaveType();
    rememberEntry(session?.userId, { currency: txCurrency, paymentMethod: txPayMethod, cardId });
    showToast(loggedLine(description, fmtCur(amt, txCurrency))); // U4 (session 33): the reminder's approved text
  }

  function commitCardBill(amount: number) {
    if (cardPick === "") return;
    const { cardId, cardLabel, cards: withNewCard } = resolveCard();
    const rows = buildCardBill(financials, {
      amount, currency: txCurrency, date: txDate, description: txDesc, target: cardPick,
      from: {
        paymentMethod: txPayMethod,
        ...(txPayMethod === "other" && txPayNote.trim() ? { paymentNote: txPayNote.trim() } : {}),
        ...(cardId ? { cardId, cardLabel } : {}),
      },
    }, lbpRateOf(financials));
    update({ transactions: [...rows, ...financials.transactions], ...(withNewCard ? { cards: withNewCard } : {}) });
    setTxAmt(""); setTxDesc(""); setTxPayNote(""); setTxCategory(""); setTxTripPick(null); setTxCardBill(false); setTxCardBillFor("");
    afterSaveType();
    rememberEntry(session?.userId, { currency: txCurrency, paymentMethod: txPayMethod, cardId });
    showToast(txDate === todayDate ? t("Card bill logged, {amount}. Not counted as spending.", { amount: fmtCur(amount, txCurrency) })
      : t("Card bill logged, {amount}, on {date}. Not counted as spending.", { amount: fmtCur(amount, txCurrency), date: fmtDate(txDate) }));
  }

  // Batch C: one real payment, two currency legs, sharing everything except
  // amount/currency (description/date/bucket/category/payment method are
  // entered once). Each leg is built the same way commitTransaction builds
  // its one -- no EF/debt-linking here, that's the normal single-currency
  // form's job. linkedPaymentId is the only thing tying the two together,
  // and it's stamped identically on both -- see its own doc comment in
  // localData.ts for why nothing downstream may read it as anything other
  // than a display hint.
  // Session 42 (owner): the lira leg gets the same "did you mean USD?" check
  // as a single lira entry (addTransaction). It skipped it before, by oversight.
  // 9-N phase 6: any two of the person's currencies; each leg gets the mistyped question its currency asks
  // (looksLikeMistypedIn: LBP exactly as before, dollars never), the second after the first.
  function addSplitTransaction() {
    const amtUSDLeg = parseAmount(txSplitUSD) ?? 0;
    const amtLBPLeg = parseAmount(txSplitLBP) ?? 0;
    if (!(amtUSDLeg > 0) || !(amtLBPLeg > 0) || !txBucket) return;
    const asked = ([[amtUSDLeg, splitA], [amtLBPLeg, splitB]] as const).filter(([a, c]) => looksLikeMistypedIn(financials, a, c));
    const ask = (i: number): void => {
      if (i >= asked.length) { commitSplitTransaction(); return; }
      setLbpConfirm({ amount: asked[i][0], about: lbpAbout, ...(asked[i][1] === "LBP" ? {} : { currency: asked[i][1] }), proceed: () => ask(i + 1) });
    };
    ask(0);
  }

  function commitSplitTransaction() {
    const amtUSDLeg = parseAmount(txSplitUSD) ?? 0;
    const amtLBPLeg = parseAmount(txSplitLBP) ?? 0;
    if (!(amtUSDLeg > 0) || !(amtLBPLeg > 0) || !txBucket) return;
    const { cardId, cardLabel, cards: withNewCard } = resolveCard();
    const description = entryDescription(txDesc, txBucket);
    const autoCategory = txCategory || matchCategoryRule(description, financials.categoryRules);
    const now = new Date().toISOString();
    const linkedPaymentId = uid();
    const shared = {
      description, date: txDate, bucket: txBucket, paymentMethod: txPayMethod,
      createdAt: now, updatedAt: now, linkedPaymentId,
      ...(autoCategory ? { category: autoCategory } : {}),
      ...(txPayMethod === "other" && txPayNote.trim() ? { paymentNote: txPayNote.trim() } : {}),
      ...(cardId ? { cardId, cardLabel } : {}),
      ...(txTrip ? { tripId: txTrip } : {}),
    };
    const legUSD: StoredTransaction = { id: uid(), amount: amtUSDLeg, currency: splitA as Currency, ...shared, ...withRate(splitA as Currency, lbpRateOf(financials)) };
    const legLBP: StoredTransaction = {
      id: uid(), amount: amtLBPLeg, currency: splitB as Currency, ...shared,
      ...withRate(splitB as Currency, lbpRateOf(financials)),
    };
    update({ transactions: [legUSD, legLBP, ...financials.transactions], ...(withNewCard ? { cards: withNewCard } : {}) });
    setTxSplitUSD(""); setTxSplitLBP(""); setTxSplitMode(false); setTxDesc(""); setTxPayNote(""); setTxCategory(""); setTxTripPick(null); setTxKeptAsIncome(false);
    afterSaveType();
    rememberEntry(session?.userId, { currency: txCurrency, paymentMethod: txPayMethod, cardId });
    showToast(loggedLine(description, `${fmtCur(amtUSDLeg, splitA)} + ${fmtCur(amtLBPLeg, splitB)}`)); // U4 (session 33)
  }

  /** Quick-add a Recurring item from a transaction that looksRecurring flagged — monthly, editable further in the Recurring screen. Past transactions are left untouched; this only affects future months. Session 62 (TODO 117): it starts one month after the latest payment of that bill, this entry's date included (the entry is logged right after), so this period is never asked for again. */
  function convertToRecurring(name: string, amount: string, currency: Currency, bucket: Bucket, category: string) {
    const rec = buildQuickRecurring(name, amount, currency, bucket, category, quickRecurringStart(name, financials.transactions, txDate));
    if (!rec) return;
    update({ recurring: [...(financials.recurring ?? []), edited(rec)] });
  }

  // The date is kept after a save, for several entries from one day; while it isn't today, the form says so.
  const todayDate = todayISO();
  const dateNote = txDate !== todayDate && (
    <div id="tx-date-note" className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1.5 px-1">
      <p role="status" className="text-[11px]" style={{ color: T.brass }}>
        {cycleKeyForISO(txDate, startDay) >= currentCycleKey(new Date(), startDay) ? t("This entry is dated {date}, not today.", { date: fmtDate(txDate) })
          : noun === "month" ? t("This entry is dated {date}, in an earlier month.", { date: fmtDate(txDate) }) : t("This entry is dated {date}, in an earlier cycle.", { date: fmtDate(txDate) })}
      </p>
      <button type="button" onClick={() => setTxDate(todayDate)} className="text-[11px] font-semibold underline" style={{ color: T.text }}>{t("Use today")}</button>
    </div>
  );
  // A new card typed in full is saved with the entry (resolveCard), so it counts as picked.
  const needsCard = cardUnpicked(cards, txPayMethod, txCardId) && !(showAddCard && newCardLast4.length === 4);
  /** What's said once an entry is saved, with its date when that isn't today. */
  const loggedLine = (name: string, amount: string) =>
    txDate === todayDate ? paymentLogged(name, amount, null) : t("Logged {name}, {amount}, on {date}.", { name, amount, date: fmtDate(txDate) });

  return (
    <>
      {!txSplitMode ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <Label htmlFor="tx-amount">{t("Amount")}</Label>
            <MoneyInput
              id="tx-amount"
              value={txAmt}
              onChange={setTxAmt}
              placeholder="0"
              max={moneyMaxFor(txCurrency, lbpRate, financials.rates)}
            />
          </div>
          <div>
            <Label htmlFor="tx-date">{t("Date")}</Label>
            <DateFieldDMY id="tx-date" value={txDate} onChange={setTxDate} describedBy={dateNote ? "tx-date-note" : undefined} />
            {dateNote}
          </div>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <Label htmlFor="tx-split-usd">{t("Amount ({currency})", { currency: splitA })}</Label>
              <MoneyInput id="tx-split-usd" value={txSplitUSD} onChange={setTxSplitUSD} placeholder="0" max={splitMaxA} />
              {manyCodes && <div className="mt-1"><CurrencyToggle value={splitA as Currency} onChange={setTxSplitA} codes={splitCodes.filter((c) => c !== splitB)} /></div>}
            </div>
            <div>
              <Label htmlFor="tx-split-lbp">{t("Amount ({currency})", { currency: splitB })}</Label>
              <MoneyInput id="tx-split-lbp" value={txSplitLBP} onChange={setTxSplitLBP} placeholder="0" max={splitMaxB} />
              {manyCodes && <div className="mt-1"><CurrencyToggle value={splitB as Currency} onChange={setTxSplitB} codes={splitCodes.filter((c) => c !== splitA)} /></div>}
            </div>
          </div>
          <div>
            <Label htmlFor="tx-date">{t("Date")}</Label>
            <DateFieldDMY id="tx-date" value={txDate} onChange={setTxDate} describedBy={dateNote ? "tx-date-note" : undefined} />
            {dateNote}
          </div>
        </>
      )}

      {/* One real payment split across both currencies -- e.g. a bill
          paid as $10 + L£200,000. Writes two ordinary transactions
          sharing everything below except amount/currency, tagged only
          for display grouping (localData.ts's linkedPaymentId). */}
      {!cardBill && <button
        type="button"
        onClick={() => setTxSplitMode((v) => !v)}
        className="text-[11px] font-medium transition-opacity"
        style={{ color: txSplitMode ? T.jade : T.mute }}
      >
        {manyCodes
          ? (txSplitMode ? t("✓ Split across two currencies") : t("Split across two currencies?"))
          : (txSplitMode ? t("✓ Split across USD and LBP") : t("Split across USD and LBP?"))}
      </button>}

      <div>
        <Label>{t("Type")}</Label>
        <div className="grid grid-cols-2 gap-2">
          {TX_BUCKETS.map((b) => (
            <button
              key={b.value}
              onClick={() => { setTxBucket(b.value); setBucketTouched(true); setTxCardBill(false); }}
              aria-pressed={txBucket === b.value && !cardBill}
              className="flex flex-col items-center gap-1 py-2.5 rounded-xl text-xs font-medium transition-all duration-150"
              style={{
                background: txBucket === b.value && !cardBill ? b.color + "22" : T.panelSoft,
                border: `1px solid ${txBucket === b.value && !cardBill ? b.color : T.line}`,
                color: txBucket === b.value && !cardBill ? b.color : T.mute,
              }}
            >
              <span>{b.icon}</span>
              <span>{b.label}</span>
            </button>
          ))}
          {!txSplitMode && (
            <button
              onClick={pickCardBill}
              aria-pressed={cardBill}
              className="flex flex-col items-center gap-1 py-2.5 rounded-xl text-xs font-medium transition-all duration-150"
              style={{
                background: cardBill ? T.sky + "22" : T.panelSoft,
                border: `1px solid ${cardBill ? T.sky : T.line}`,
                color: cardBill ? T.sky : T.mute,
              }}
            >
              <span>🧾</span>
              <span>{CARD_BILL_TEXT.type}</span>
            </button>
          )}
        </div>
        {cardBill && (
          <div className="mt-1.5 space-y-2">
            <p className="text-[11px] px-1" style={{ color: T.mute }}>{CARD_BILL_TEXT.about}</p>
            {cardTargets.length > 0 && (
              <div>
                <Label htmlFor="tx-card-bill">{CARD_BILL_TEXT.which}</Label>
                <select
                  id="tx-card-bill"
                  value={cardPick}
                  onChange={(e) => setTxCardBillFor(e.target.value)}
                  className="w-full rounded-xl px-3 py-2.5 text-sm"
                  style={{ background: T.panelSoft, border: `1px solid ${T.line}`, color: T.text, outline: "none", colorScheme: "dark" }}
                >
                  {cardPick === "" && <option value="">{CARD_BILL_TEXT.pick}</option>}
                  {cardTargets.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                  <option value={OTHER_CARD}>{CARD_BILL_TEXT.other}</option>
                </select>
              </div>
            )}
          </div>
        )}
        {(txBucket === "NEEDS" || txBucket === "WANTS") && !txSplitMode && looksLikeCardBill(txDesc, financials.debts) && (
          <div className="mt-1.5 px-1 space-y-1.5">
            <p role="status" className="text-[11px] font-medium" style={{ color: T.brass }}>{CARD_BILL_TEXT.question}</p>
            <button type="button" className="text-[11px] font-semibold px-2.5 py-1.5 rounded-lg transition-all" style={{ color: T.brass, border: `1px solid ${T.brass}60` }}
              onClick={() => { pickCardBill(); focusNext.current = "description"; }}>
              {t("It's a card bill")}
            </button>
          </div>
        )}
        {/* TODO 140 (owner, session 69's follow-ups, S27): "+ Add entry" waits for it. */}
        {txBucket === null && (
          <p role="status" className="text-[11px] mt-1.5 px-1 font-medium" style={{ color: T.brass }}>
            {t("Pick a type for this entry.")}
          </p>
        )}
        {/* T1 (owner, session 33, DECISIONS_PENDING 13; wording approved): Setup's income is the salary. */}
        {txBucket === "INCOME" && (
          <p className="text-[10px] mt-1.5 px-1" style={{ color: T.mute }}>
            {t("Your monthly salary is already counted from Setup. Log only extra income here, like a bonus, a gift or freelance work.")}
          </p>
        )}
        {txBucket === "INCOME" && looksLikeSalary && (
          <p role="status" className="text-[11px] mt-1.5 px-1 font-medium" style={{ color: T.brass }}>
            {t("This looks like your salary, which Setup already counts. Saving it as Income counts it twice.")}
          </p>
        )}
        {/* TODO 171, A, PR 3 (A2; wording drafted for the owner's word): a salary that came 1 to SALARY_EARLY_MAX_DAYS days before payday.
            Records the day for the period it starts (earlySalaryPatch); no entry is saved, so it isn't counted twice. */}
        {txBucket === "INCOME" && looksLikeSalary && financials.salaryIntoBalanceId && earlySalaryPatch(financials, txDate) && (
          <div className="mt-1.5 px-1 space-y-1.5">
            <p className="text-[11px]" style={{ color: T.mute }}>
              {t("Came before payday? ESSA can add it to the balance it's paid into from {date}. It still counts as income from payday.", { date: fmtDate(txDate) })}
            </p>
            <button
              type="button"
              className="text-[11px] font-semibold px-2.5 py-1.5 rounded-lg transition-all"
              style={{ border: `1px solid ${T.brass}`, color: T.brass }}
              onClick={() => {
                const patch = earlySalaryPatch(financials, txDate);
                if (!patch) return;
                update(patch);
                setTxAmt(""); setTxDesc("");
                showToast(t("Salary counted from {date}. No entry was saved.", { date: fmtDate(txDate) }));
              }}
            >
              {t("My salary came early")}
            </button>
          </div>
        )}
        {/* Session 68's plan, step E (owner approved, session 69): money borrowed or paid back, typed as Income. The
            buttons only set the form; nothing is saved until "+ Add entry". */}
        {txBucket === "INCOME" && !txSplitMode && !txKeptAsIncome && (() => {
          const q = looksBorrowedOrPaidBack(txDesc, financials);
          if (!q.asks) return null;
          const toTransfer = () => { setTxBucket("TRANSFER"); setBucketTouched(true); setTxCardBill(false); };
          const btn = "shrink-0 text-[11px] font-semibold px-2.5 py-1.5 rounded-lg transition-all";
          return (
            <div className="mt-1.5 px-1 space-y-1.5">
              <p role="status" className="text-[11px] font-medium" style={{ color: T.brass }}>
                {t("This looks like money borrowed or paid back to you. Neither counts as income.")}
              </p>
              <div className="flex flex-wrap gap-1.5">
                <button type="button" className={btn} style={{ color: T.brass, border: `1px solid ${T.brass}60` }}
                  onClick={() => { toTransfer(); setTxBorrowedFor(q.debtId && borrowed.offered.some((d) => d.id === q.debtId) ? q.debtId : NEW_DEBT); focusNext.current = "list"; }}>
                  {t("Record as a loan")}
                </button>
                <button type="button" className={btn} style={{ color: T.brass, border: `1px solid ${T.brass}60` }}
                  onClick={() => { toTransfer(); setTxBorrowedFor(""); focusNext.current = "list"; }}>
                  {t("Record as paid back to me")}
                </button>
                <button type="button" className={btn} style={{ color: T.mute, border: `1px solid ${T.line}` }}
                  onClick={() => { setTxKeptAsIncome(true); focusNext.current = "description"; }}>
                  {t("Keep as income")}
                </button>
              </div>
            </div>
          );
        })()}
        {txBucket === "TRANSFER" && !cardBill && (
          <p className="text-[10px] mt-1.5 px-1" style={{ color: T.mute }}>
            {t("For money arriving that isn't real income — a reimbursement, a repayment. Not counted as spending or income, excluded from every budget total. Moving money between your own Cash/Card/Other pools has its own form in Manage → Transfer.")}
          </p>
        )}
        {txBucket === "TRANSFER" && !txSplitMode && !cardBill && (() => {
          const newAmt = parseAmount(txAmt) ?? 0;
          return (
            <div className="mt-2">
              <Label htmlFor="tx-borrowed-for">{t("Money borrowed for")}</Label>
              <select
                id="tx-borrowed-for"
                ref={borrowedForRef}
                value={borrowed.value}
                onChange={(e) => setTxBorrowedFor(e.target.value)}
                aria-describedby={borrowed.line ? "tx-borrowed-line" : borrowed.value === NEW_DEBT && newAmt > 0 ? "tx-borrowed-new-line" : undefined}
                className="w-full rounded-xl px-3 py-2.5 text-sm"
                style={{ background: T.panelSoft, border: `1px solid ${T.line}`, color: T.text, outline: "none", colorScheme: "dark" }}
              >
                <option value="">{t("Not a loan")}</option>
                {borrowed.offered.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                <option value={NEW_DEBT}>{t("A new debt")}</option>
              </select>
              {borrowed.line && (
                <p id="tx-borrowed-line" role="status" className="text-[11px] mt-1.5 px-1 font-medium" style={{ color: T.brass }}>{borrowed.line}</p>
              )}
              {borrowed.value === NEW_DEBT && newAmt > 0 && (
                <p id="tx-borrowed-new-line" className="text-[11px] mt-1.5 px-1" style={{ color: T.mute }}>
                  {t("Adds a debt named {name} of {amount}. Set its interest and monthly minimum under Manage → Debts.", { name: txDesc.trim() || "Loan", amount: fmtCur(newAmt, txCurrency) })}
                </p>
              )}
            </div>
          );
        })()}
      </div>

      {!cardBill && <div>
        <Label htmlFor="tx-category">{t("Category")}</Label>
        <select
          id="tx-category"
          value={txCategory}
          onChange={(e) => setTxCategory(e.target.value)}
          className="w-full rounded-xl px-3 py-2.5 text-sm"
          style={{ background: T.panelSoft, border: `1px solid ${T.line}`, color: T.text, outline: "none", colorScheme: "dark" }}
        >
          <option value="">{t("No category")}</option>
          <CategoryOptions customCategories={financials.customCategories} />
        </select>
      </div>}

      {!cardBill && (financials.trips ?? []).length > 0 && (
      <div>
        <Label htmlFor="tx-trip">{t("Trip")}</Label>
        <select id="tx-trip" value={txTrip} onChange={(e) => setTxTripPick(e.target.value)}
          className="w-full rounded-xl px-3 py-2.5 text-sm" style={{ background: T.panelSoft, border: `1px solid ${T.line}`, color: T.text, outline: "none", colorScheme: "dark" }}>
          <option value="">{t("No trip")}</option>
          {[...(financials.trips ?? [])].sort((a, b) => b.startDate.localeCompare(a.startDate)).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </div>
      )}

      {/* Savings context: target hint + EF toggle -- not shown in split
          mode, since commitSplitTransaction deliberately doesn't set
          efAmount on either leg (EF/debt-linking is out of scope for
          this entry path, see its own comment). */}
      {!txSplitMode && txBucket === "SAVINGS" && financials.income > 0 && (() => {
        // Reads computeDashboard.ts's own budgetTargets, budgetRollover and
        // emergencyFund instead of recomputing from financials.income
        // directly -- the raw stored income ignores rollover AND any
        // one-off INCOME transaction logged this month, both of which
        // computeDashboard.ts folds in, so recomputing locally used to
        // disagree with Overview/Budget/Projections for the same account.
        const { total: targetAmt, words: targetWords } = savingsTargetWords(
          dashData.budgetTargetPct.savings, dashData.month.income, dashData.budgetTargets.savings, dashData.budgetRollover.savings, noun);
        const efTarget  = dashData.emergencyFund.targetAmount;
        const efBalance = dashData.emergencyFund.balance;
        const efRemaining = dashData.emergencyFund.remaining;
        // PR B2: never "fully funded" while an entry is left out of the safety net (it may have been a draw).
        const efFull = efTarget > 0 && efRemaining <= 0 && dashData.notCounted.safetyNet.length === 0;
        return (
          <div className="space-y-2">
            {/* Target hint */}
            <div data-testid="entry-savings-target" className="rounded-xl px-3 py-2.5" style={{ background: T.jade + "14", border: `1px solid ${T.jade}30` }}>
              <div className="flex items-center justify-between">
                <span className="text-[11px]" style={{ color: T.mute }}>{t("Savings target {period}", { period: thisPeriod(noun) })}</span>
                <span className="text-sm font-semibold tabular-nums" style={{ color: T.jade }}>
                  {dollars(targetAmt)}
                </span>
              </div>
              <p className="text-[11px] mt-1" style={{ color: T.mute }}>{targetWords}</p>
            </div>
            {/* So far this month */}
            <div className="rounded-xl px-3 py-2 flex items-center justify-between" style={{ background: T.panelSoft }}>
              <span className="text-[11px]" style={{ color: T.mute }}>{t("Saved so far {period}", { period: thisPeriod(noun) })}</span>
              <span className="text-xs font-medium tabular-nums" style={{ color: savOut >= targetAmt ? T.jade : T.brass }}>
                {dollars(Math.round(savOut))} / {dollars(targetAmt)}
              </span>
            </div>
            {/* EF toggle */}
            {!efFull ? (
              <>
                <button
                  onClick={() => setTxAddToEF((v) => !v)}
                  className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-start transition-all"
                  style={{
                    background: txAddToEF ? T.jade + "18" : T.panelSoft,
                    border: `1px solid ${txAddToEF ? T.jade : T.line}`,
                  }}
                >
                  <div>
                    <p className="text-xs font-medium" style={{ color: txAddToEF ? T.jade : T.text }}>
                      {t("Also add to Safety net")}
                    </p>
                    <p className="text-[10px]" style={{ color: T.mute }}>
                      {t("EF: {amount} of {target} · {rest} remaining", { amount: dollars(efBalance), target: dollars(efTarget), rest: dollars(efRemaining) })}
                    </p>
                  </div>
                  <span className="text-base ms-2">{txAddToEF ? "✓" : "○"}</span>
                </button>
                {/* PR B2: what the safety net's figure leaves out. */}
                <NotCountedLine names={dashData.notCounted.safetyNet} className="text-[10px] px-1" />
                {/* Blank = full transaction amount -- only needed to type
                    something here for a PARTIAL EF contribution. */}
                {txAddToEF && (
                  <MoneyInput value={txEfAmt} onChange={setTxEfAmt} placeholder={t("Full amount ({amount})", { amount: txAmt || "0" })} max={moneyMaxFor(txCurrency, lbpRate, financials.rates)} />
                )}
              </>
            ) : (
              <div className="rounded-xl px-3 py-2" style={{ background: T.jade + "14", border: `1px solid ${T.jade}30` }}>
                <p className="text-xs font-medium" style={{ color: T.jade }}>{t("✓ Safety net is fully funded")}</p>
              </div>
            )}
          </div>
        );
      })()}

      {/* Needs/Wants: option to pay this from the Emergency Fund instead
          of new spending -- not shown in split mode, same reasoning as
          the Savings/EF block above. Excludes Transfer too (2.4.55
          sub-phase 3): a reimbursement receipt isn't an expense EF
          could have paid. */}
      {!txSplitMode && txBucket !== null && txBucket !== "SAVINGS" && txBucket !== "INCOME" && txBucket !== "TRANSFER" && dashData.emergencyFund.balance > 0 && (
        <>
          <button
            onClick={() => setTxFromEF((v) => !v)}
            className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-start transition-all"
            style={{
              background: txFromEF ? T.coral + "18" : T.panelSoft,
              border: `1px solid ${txFromEF ? T.coral : T.line}`,
            }}
          >
            <div>
              <p className="text-xs font-medium" style={{ color: txFromEF ? T.coral : T.text }}>
                {t("Pay this from Safety net")}
              </p>
              <p className="text-[10px]" style={{ color: T.mute }}>
                {t("EF balance: {amount} · reduces it by this amount", { amount: dollars(dashData.emergencyFund.balance) })}
              </p>
            </div>
            <span className="text-base ms-2">{txFromEF ? "✓" : "○"}</span>
          </button>
          {/* PR B2: what the safety net's figure leaves out. */}
          <NotCountedLine names={dashData.notCounted.safetyNet} className="text-[10px] px-1" />
          {/* Blank = full transaction amount -- type a smaller number to
              represent only PART of this payment coming from EF (2.4.27's
              exact case: $300 of a $325 payment). */}
          {txFromEF && (
            <MoneyInput value={txEfAmt} onChange={setTxEfAmt} placeholder={t("Full amount ({amount})", { amount: txAmt || "0" })} max={moneyMaxFor(txCurrency, lbpRate, financials.rates)} />
          )}
        </>
      )}

      <div>
        <Label htmlFor="tx-desc">{t("Description")}</Label>
        <FocusInput
          id="tx-desc"
          value={txDesc}
          onChange={(e) => setTxDesc(e.target.value)}
          placeholder={cardBill ? t("Card bill, October…") : txBucket === "INCOME" ? t("Bonus, freelance gig, gift…") : txBucket === "TRANSFER" ? t("Dad paid me back for gas…") : t("Rent, groceries, gym…")}
          onKeyDown={(e) => e.key === "Enter" && (txSplitMode ? addSplitTransaction() : addTransaction())}
        />
        {!txSplitMode && txBucket !== null && txBucket !== "INCOME" && txBucket !== "TRANSFER" && looksRecurring(txDesc, txDate, activeTx, financials.recurring ?? [], startDay) && (
          <div className="mt-2 rounded-xl px-3 py-2.5 flex items-center justify-between gap-2" style={{ background: T.brass + "14", border: `1px solid ${T.brass}30` }}>
            <p className="text-[11px]" style={{ color: T.brass }}>{t("You've logged this before in another month. Looks recurring.")}</p>
            <button
              type="button"
              onClick={() => convertToRecurring(txDesc, txAmt, txCurrency, txBucket, txCategory)}
              className="text-[11px] font-semibold px-2.5 py-1 rounded-lg flex-shrink-0 transition-opacity"
              style={{ background: T.brass + "22", color: T.brass }}
            >
              {t("Add to Recurring")}
            </button>
          </div>
        )}
      </div>

      {!txSplitMode && (
        <div>
          <Label>{t("Currency")}</Label>
          <CurrencyToggle value={txCurrency} onChange={setTxCurrency} codes={ledgerCodes(financials)} />
          {txCurrency === "LBP" && <RateAgeChip updatedAt={financials.lbpRateUpdatedAt} rate={lbpRate} />}
          {/* 9-N phase 4b: a third currency's rate, when it is getting old, as the lira one. */}
          {txCurrency !== "LBP" && txCurrency !== "USD" && liveRateFor(financials, txCurrency) !== null && (
            <RateAgeChip updatedAt={financials.rates?.[txCurrency]?.updatedAt} rate={liveRateFor(financials, txCurrency)!} currency={txCurrency} />
          )}
        </div>
      )}

      {/* Payment method */}
      <div>
        <Label>{t("Payment method")}</Label>
        <div className="grid grid-cols-3 gap-2 mb-2">
          {PM_OPTIONS.map((p) => (
            <button
              key={p.value}
              onClick={() => { setTxPayMethod(p.value); setTxCardId(p.value === "card" ? onlyCardId(cards) : null); setShowAddCard(false); }}
              aria-pressed={txPayMethod === p.value}
              className="flex flex-col items-center gap-1 py-2 rounded-xl text-xs font-medium transition-all"
              style={{
                background: txPayMethod === p.value ? T.jade + "22" : T.panelSoft,
                border: `1px solid ${txPayMethod === p.value ? T.jade : T.line}`,
                color: txPayMethod === p.value ? T.jade : T.mute,
              }}
            >
              <span>{p.icon}</span>
              <span>{p.label}</span>
            </button>
          ))}
        </div>

        {/* Other: who paid / context */}
        {txPayMethod === "other" && (
          <div className="space-y-1.5">
            <FocusInput
              value={txPayNote}
              onChange={(e) => setTxPayNote(e.target.value)}
              placeholder={t("Who paid or how?")}
            />
            <p className="text-[10px] px-1" style={{ color: T.mute }}>
              {t("Still counted in your budget. You consumed the expense.")}
            </p>
          </div>
        )}

        {/* Card selector */}
        {txPayMethod === "card" && (
          <div className="space-y-2">
            {cards.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {cards.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => { setTxCardId(c.id); setShowAddCard(false); }}
                    aria-pressed={txCardId === c.id}
                    className="px-2.5 py-1.5 rounded-lg text-[11px] font-medium transition-all"
                    style={{
                      background: txCardId === c.id ? T.jade + "22" : T.panelSoft,
                      border: `1px solid ${txCardId === c.id ? T.jade : T.line}`,
                      color: txCardId === c.id ? T.jade : T.mute,
                    }}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            )}
            {!showAddCard ? (
              <button
                onClick={() => { setShowAddCard(true); setTxCardId(null); }}
                className="text-[11px] px-2.5 py-1.5 rounded-lg transition-all"
                style={{ background: T.panelSoft, color: T.brass, border: `1px solid ${T.line}` }}
              >
                {t("+ New card")}
              </button>
            ) : (
              <div className="rounded-xl p-3 space-y-2" style={{ background: T.ink, border: `1px solid ${T.line}` }}>
                <p className="text-[10px] uppercase tracking-widest font-semibold" style={{ color: T.brass }}>{t("Add card")}</p>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label>{t("Type")}</Label>
                    <select
                      value={newCardType}
                      onChange={(e) => setNewCardType(e.target.value as StoredCard["type"])}
                      className="w-full rounded-xl px-3 py-2 text-xs"
                      style={{ background: T.panelSoft, border: `1px solid ${T.line}`, color: T.text, outline: "none", colorScheme: "dark" }}
                    >
                      {CARD_TYPES.map((type) => <option key={type} value={type}>{cardTypeName(type)}</option>)}
                    </select>
                  </div>
                  <div>
                    <Label htmlFor="new-card-last4">{t("Last 4 digits")}</Label>
                    <FocusInput
                      id="new-card-last4"
                      type="text"
                      inputMode="numeric"
                      maxLength={4}
                      value={newCardLast4}
                      onChange={(e) => setNewCardLast4(typedPlain(e.target, plainDigits).replace(/\D/g, "").slice(0, 4))}
                      placeholder="1234"
                    />
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => {
                      const saved = saveCard(newCardType, newCardLast4);
                      if (saved) { setTxCardId(saved.id); setNewCardLast4(""); setShowAddCard(false); }
                    }}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold transition-all hover:opacity-90"
                    style={{ background: T.jade, color: T.ink }}
                  >
                    {t("Save & use")}
                  </button>
                  <button
                    onClick={() => { setShowAddCard(false); setTxCardId(onlyCardId(cards)); }}
                    className="px-3 py-1.5 rounded-lg text-xs transition-all"
                    style={{ color: T.mute }}
                  >
                    {t("Cancel")}
                  </button>
                </div>
              </div>
            )}
            {needsCard && <p className="text-[11px] px-1" style={{ color: T.brass }}>{PAID_WITH.chooseCard}</p>}
          </div>
        )}
      </div>

      <PrimaryBtn
        onClick={txSplitMode ? addSplitTransaction : addTransaction}
        color={T.jade}
        disabled={!txBucket || needsCard || (cardBill && cardPick === "") || (txSplitMode ? !((parseAmount(txSplitUSD) ?? 0) > 0 && (parseAmount(txSplitLBP) ?? 0) > 0) : !((parseAmount(txAmt) ?? 0) > 0))
          // TODO 152, PR C (M9): off while a box is past its limit, until it's left and cut.
          || (txSplitMode ? overLimit(txSplitUSD, splitMaxA) || overLimit(txSplitLBP, splitMaxB) : overLimit(txAmt, moneyMaxFor(txCurrency, lbpRate, financials.rates)))
          || ((txAddToEF || txFromEF) && overLimit(txEfAmt, moneyMaxFor(txCurrency, lbpRate, financials.rates)))}
      >
        {t("+ Add entry")}
      </PrimaryBtn>
    </>
  );
}
