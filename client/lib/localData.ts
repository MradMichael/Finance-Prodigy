"use client";

import type { CycleKey, CycleHistory, CalendarHistory, PaydayEntry, Payday } from "./period";
import type { ClashRecord } from "./syncMerge";
import {CYCLE_START_DAY, paydayFor, cycleKeyForISO, cycleLabel, cycleBounds, cycleKeyMinus, periodBefore, periodAfter, currentCycleKey, cycleCloseInstant, startsBefore } from "./period";
import { stableStringify, tieBreak } from "./canonical";
import { type CalendarDay, asCalendarDay, storedDay, calendarDayOf, todayCalendarDay, dayStart, occurrenceDay, addDays } from "./calendarDay";
export type { CycleKey, CalendarKey, CycleHistory, CalendarHistory, PaydayEntry, Payday } from "./period";
import type { StoredTrip } from "./trips";
import type { StoredLent } from "./lent";
import type { YearPlanSettings } from "./yearPlan";
import { parseAmount, orZero, isMissing } from "./amount";
import { defaultCurrencies, withCurrencyBook, currencyMeta, isIsoCode, rateBoundsFor, CURRENCY_FROM_START, type CurrencyEntry, type RateBook } from "./currencyBook";
import { debtBalanceMissing, goalMissing, goalSavedMissing } from "./missing";
import { t } from "./words";

// 9-N phase 4a: any ledger currency code; "USD" and "LBP" stay named so a typo in either is still caught.
export type Currency = "USD" | "LBP" | (string & {});
export type PaymentMethod = "cash" | "card" | "other";

/**
 * The emergency fund at a close (Phase 5a). EVERY figure here is USD, and
 * the names say so: EF has no `currency` field and `efAmount` is USD by
 * contract, so there is no native/USD boundary to get wrong -- the suffix
 * is for whoever adds a currency later, not for today.
 *
 * Corrected by an ADJUSTMENT, not by moving a baseline. There is no
 * priorState, because nothing is overwritten: the correction is a ledger
 * row, and undoing it is deleting that row.
 */
export interface PeriodCloseEmergencyFund {
  /** derivedEfBalance immediately before the close. USD. */
  expectedUSD: number;
  /** What the owner said the fund actually holds. USD. */
  countedUSD: number;
  /** countedUSD - expectedUSD. Zero when the count matched. USD. */
  deltaUSD: number;
  /**
   * The adjustment transaction this close created, if any. Absent when
   * deltaUSD is 0 -- confirming an unchanged figure writes nothing, which
   * is what makes confirming it free. Phase 4's reopen uses this id to undo
   * the correction; there is no anchor to restore.
   */
  transactionId?: string;
}

/**
 * One debt at a close (Phase 5a). EVERY figure here is the DEBT'S OWN
 * CURRENCY -- `native` is in the names for the same reason `USD` is above.
 *
 * No USD figure is stored, deliberately. Nothing in this phase compares
 * debts to each other or to a dollar threshold (no badge, no
 * acknowledgement, so no $1/$5 gate), so a USD field here would exist only
 * to be believed by a later reader. 2.4.137 is what that costs. Phase 5b
 * adds it together with the threshold that needs it.
 */
export interface PeriodCloseDebt {
  debtId: string;
  /** The debt's currency, so every figure below is readable without the debt. */
  currency: Currency;
  /** derivedDebtBalance immediately before the close. Native. */
  expectedNative: number;
  /** What the owner said is actually owed -- a STATEMENT figure, not a count. Native. */
  countedNative: number;
  /**
   * expectedNative - countedNative, the sign buildDebtAdjustmentTx takes.
   * Negative when the real debt is LARGER than the app thought, which for
   * an interest-bearing debt is the normal case every cycle (2.4.140:
   * derivedDebtBalance never reads apr). Native.
   */
  deltaNative: number;
  /** As for the emergency fund: absent when deltaNative is 0. */
  transactionId?: string;
}
/**
 * Phase 1 of the period close (docs/PERIOD_CLOSE_PLAN.md). One record per
 * cycle the owner has closed: what each tracked balance actually held, and
 * what was overwritten to make that the new baseline.
 *
 * Written by Balance Check's close (Phase 2 on); read by the dashboard's
 * acknowledgement check, reopen (Phase 4) and the sync merge (SYNC-1 step 2).
 * The shape was settled in Phase 1, before any row existed, so Phase 2
 * needed no second migration against rows Phase 1 had written. (CODE-04:
 * this said "INERT" long after it wasn't.)
 */
export interface PeriodClose {
  /** Which cycle was closed. */
  cycleKey: CycleKey;
  /**
   * The cycle's real span, as literal YYYY-MM-DD dates. NOT redundant with
   * cycleKey, and this is the field that makes the record trustworthy:
   * 2.4.102 established that changing payday REINTERPRETS stored cycle keys
   * -- the same `2026-08` resolves to a different span of real time at a
   * different startDay. A close keyed only by cycleKey would silently
   * re-date itself the moment the owner moved their payday, turning a
   * statement about what was true in a period into a statement about a key
   * whose meaning had shifted underneath it.
   */
  rangeStart: string;
  rangeEnd: string;
  /**
   * cycleStartDay as it stood when this close was performed. Stored so a
   * later reinterpretation is DETECTABLE rather than invisible: if this
   * disagrees with today's cycleStartDayOf(data), the key no longer means
   * what it meant, and rangeStart/rangeEnd are the authority.
   */
  startDayAtClose: number;
  /**
   * When the close was actually performed, distinct from rangeEnd. A cycle
   * closed four days late is a different fact from one closed on the
   * boundary, and the plan's Phase 3 depends on being able to tell them
   * apart rather than pretending lateness away.
   */
  closedAt: string;
  accounts: PeriodCloseAccount[];
  /**
   * Phase 5a. SEPARATE fields rather than more entries in `accounts`, and
   * the reason is reopen: Phase 4 restores `priorState` for everything in
   * that array, and these have none -- an adjustment is undone by removing
   * a ledger row, not by putting a baseline back. Folding them in would
   * have meant a discriminator check in every Phase 1-4 reader, each of
   * which is currently correct by construction.
   */
  emergencyFund?: PeriodCloseEmergencyFund;
  debts?: PeriodCloseDebt[];
  /**
   * Set when the close was undone (Phase 4). MARKED, not deleted: a hard
   * delete is the operation this codebase has repeatedly regretted (2.4.27
   * -> 2.6.3b's tombstones), and a feature whose ethos is "lateness is
   * recorded, gaps stay gaps" should not answer its own undo by erasing
   * the fact. isCycleClosedBySpan filters these out, so the cycle reads
   * unclosed again and reappears in Phase 3's list.
   */
  reopenedAt?: string;
  /**
   * SYNC-1 step 2 (owner, 2026-10-06): set when another device closed the
   * same cycle EARLIER, and a sync merge kept that close instead of this one.
   * A superseded close is undone exactly as a reopen undoes it, and also
   * carries `reopenedAt` (the same instant). So every "in force" check, and
   * older app versions that know only `reopenedAt`, treat it as not in force.
   * Kept, never removed: its acknowledgement notes are text the owner wrote.
   */
  supersededAt?: string;
}

/** One tracked balance's figures at the moment of a close. */
export interface PeriodCloseAccount {
  trackedBalanceId: string;
  /** What the owner stated they actually held. */
  actual: number;
  /** What the ledger expected at that instant, frozen. */
  expectedAtClose: number;
  /** actual - expectedAtClose. Frozen; never recomputed. */
  /**
   * `actual` converted to USD at the close's rate. Stored because
   * `discrepancy` below is computed from it and a reader must be able to
   * check that without redoing a conversion -- redoing it is how the two
   * surfaces came apart in the first place.
   *
   * Optional only for records written before this was fixed. Those are
   * correct already if `currency` is USD (the conversion is the identity)
   * and have a lira-scale `discrepancy` if it is not.
   */
  actualUSD?: number;
  /** actualUSD - expectedAtClose. USD, like both of its operands. */
  discrepancy: number;
  currency: Currency;
  lbpRateAtClose: number;
  /**
   * 9-N phase 6: for an account in a currency other than USD and LBP, the rate (units per 1 USD) this close
   * converted `actual` at (rateAtCloseFor). Absent for USD and LBP accounts, whose rate is lbpRateAtClose, and on
   * every record written before this field existed.
   */
  rateAtClose?: number;
  /**
   * The anchor this close overwrote. A check-in is irreversible today --
   * reanchorTrackedBalance replaces startingBalance/startingDate/startingAt
   * with no copy kept -- and a close touches every account at once, so a
   * mistyped figure becomes a multi-account mistake. This is what Phase 4's
   * "reopen cycle" restores from.
   */
  /**
   * 🔴 EVERY field reanchorTrackedBalance overwrites -- SEVEN, not the four
   * Phase 1 named. That was an accurate description of an anchor and an
   * incomplete description of what a close DESTROYS. Restoring four of
   * seven pairs a pre-close actualBalance with the CLOSE's
   * expectedAtCheckUSD, and the badge computes discrepancy from those two,
   * so a partial reopen manufactures a gap out of two different moments.
   *
   * An absent optional here means the field was absent BEFORE the close,
   * and reopen must delete the key rather than leave the close's value --
   * which is only unambiguous because priorStateComplete says the capture
   * was exhaustive.
   */
  priorState: {
    startingBalance: number | null; // TODO 152: as the balance held it
    startingDate: string;
    startingAt?: string;
    actualBalance?: number;
    actualBalanceDate?: string;
    expectedAtCheckUSD?: number;
    lbpRateAtEntry?: number;
  };
  /**
   * Set by buildPeriodClose from Phase 4 on. Records written by Phases 2-3
   * captured only four of the seven fields, and `expectedAtCheckUSD:
   * undefined` cannot distinguish "was never set" from "was never
   * captured". Reopen refuses a record without this marker rather than
   * guess. Its useful life is about one cycle.
   */
  priorStateComplete?: true;
  /**
   * The `startingAt` this close WROTE (2.4.144). Absent when the account was
   * recorded but not re-anchored (Phase 3's backwards case), and on every
   * record written before this field existed.
   *
   * Reopen compares it with the account's current `startingAt`: if they
   * differ, the account was checked in since, and the later observation is
   * left standing. Stored rather than reconstructed (2.4.138) -- the legacy
   * derivation depends on the device's timezone, and a mismatch there reads
   * as "re-anchored", which is the safe direction but not the exact one.
   * A UTC INSTANT, compared only with instants.
   */
  anchoredAt?: string;
  /**
   * 2.4.124 -- the owner marked this account's gap as accounted for. Absent
   * means not acknowledged, which is the normal state.
   *
   * It does NOT adjust the ledger, rewrite expectedAtClose, or alter
   * discrepancy. The gap stays recorded; only its status changes. What it
   * clears is the Mismatch verdict on the two surfaces that render one
   * (BalanceCheckScreen's badge and computeDashboard's balance-check alert)
   * -- and only in Phase 2, which is what will read this.
   */
  acknowledgement?: PeriodCloseAcknowledgement;
}

/**
 * 2.4.124. Why `discrepancy` and `startingAt` are COPIED in here rather than
 * read off the balance when the badge is drawn: an acknowledgement attached
 * to an ACCOUNT silences that account's badge permanently, including for
 * gaps discovered later that nobody acknowledged -- 2.4.86's auto-absorb,
 * reached by a slower route. Binding it to the specific frozen discrepancy
 * prevents that. TrackedBalance.startingAt is the full ISO instant stamped
 * by reanchorTrackedBalance on every check-in (2.4.65), so it uniquely
 * identifies WHICH check-in's gap this refers to; a fresh check-in mints a
 * new one and the acknowledgement stops applying.
 */
export interface PeriodCloseAcknowledgement {
  /**
   * REQUIRED, and it is the load-bearing part. Without a stored reason this
   * is a silence button, and a silence button pressed at every close on a
   * schedule is exactly what 2.4.86 refused. Enforcement of "non-empty,
   * non-whitespace" belongs to the Phase 2 control that creates one; the
   * type cannot express it.
   */
  note: string;
  acknowledgedAt: string;
  /** The figure being acknowledged, copied. */
  discrepancy: number;
  /** The anchor identity it was made against, copied. */
  startingAt: string;
}

/**
 * InputPanel split, S3 (session 52): what a row stores for "paid by card, this saved card": the card's id and its
 * label, when the method is card and the card is one of the saved ones; nothing otherwise. Five forms each had
 * their own copy of these lines.
 */
export function cardRef(cards: StoredCard[], method: PaymentMethod, cardId: string | null | undefined): { cardId?: string; cardLabel?: string } {
  if (method !== "card" || !cardId) return {};
  const card = cards.find((c) => c.id === cardId);
  return card ? { cardId: card.id, cardLabel: card.label } : {};
}

/** The card that choosing Card picks by itself: the only one saved, or none when there are several to choose from. */
export function onlyCardId(cards: StoredCard[]): string | null {
  return cards.length === 1 ? cards[0].id : null;
}

/** Card is chosen, there are cards to choose from, and none is picked: a save now would name no card, so no balance would count it. */
export function cardUnpicked(cards: StoredCard[], method: PaymentMethod | null, cardId: string | null): boolean {
  return method === "card" && cards.length > 0 && !cards.some((c) => c.id === cardId);
}

export interface StoredCard {
  id: string;
  type: "Visa" | "Mastercard" | "Amex" | "Other";
  last4: string;
  label: string; // e.g. "Visa •••• 1234"
  createdAt?: string; // ISO, when it was saved (plan H 5c). Absent on cards saved before: they count as the earliest.
}

/**
 * Foreign cash, model 2 (lib/foreignCash.ts): the foreign amount on an
 * exchange row ("exchange": the euros received for what the row paid) or a
 * change-back row ("back": the euros given back for what the row received).
 * `amount` is in `code`. (Slice 1's "in" and "spend" notes exist only in
 * copies from before v8, and convertForeignCash turns them into these.)
 */
export interface ForeignCashNote {
  code: string;
  amount: number;
  kind: "exchange" | "back";
}

/**
 * Foreign cash, model 2: an entry on a currency's sheet that isn't a ledger
 * row, so no budget total, pool, net worth or report reads it. "spend":
 * cash spent (it was counted when it was bought); "in": cash received from
 * someone (decision 4: no USD effect until it's changed back). `amount` is
 * in `code`, positive. Merged like trips (lib/syncMerge.ts).
 */
export interface StoredForeignEntry {
  id: string;
  kind: "spend" | "in";
  code: string;
  amount: number | null; // TODO 152, PR B: null when stored as not-a-number (a missing amount)
  date: string; // YYYY-MM-DD
  description: string;
  category?: string;
  tripId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoredTransaction {
  id: string;
  amount: number | null; // TODO 152, PR B: null when stored as not-a-number (a missing amount)
  currency: Currency;
  // The USD/LBP rate that was live when this record was TYPED -- only ever
  // set when currency is "LBP"; USD needs no conversion. Written by
  // withRate() on creation and backfilled by migrateFinancials on older
  // records.
  //
  // ── DELIBERATELY UNREAD. Do not wire this into conversion. ──
  //
  // Nothing derives a figure from this field, and that is the decision, not
  // an omission (owner, 2026-09-13; full reasoning in docs/AUDIT_2026-08.md
  // finding 2.4.90). Conversion goes through rateForMonth(lbpRateHistory,
  // ym, live) instead -- the rate in effect for the PERIOD a record belongs
  // to.
  //
  // Two reasons, and the first is the one that settles it:
  //
  // 1. This captures entry time, not transaction time. `date` can be any
  //    date, but withRate() only ever sees the live rate at the moment of
  //    typing -- so backdating an entry stamps it with TODAY's rate, while
  //    the period history would give the rate that actually applied on the
  //    date it happened. For a backdated record this field is strictly LESS
  //    accurate than the mechanism that replaced it.
  //
  // 2. A mistyped rate captured here is uncorrectable: every record stamped
  //    under it is permanently wrong and fixable only one record at a time.
  //    lbpRateHistory is a single edit.
  //
  // It is kept rather than deleted because it is a real captured fact --
  // what the app believed the rate was when this was entered -- which is
  // worth retaining even though it is the wrong input for "what did this
  // cost" (use the period rate) or "what is this worth now" (use the live
  // rate). See StoredRecurring.lbpRateAtEntry for why a template never gets
  // one at all.
  lbpRateAtEntry?: number;
  // INCOME is a one-off/incidental receipt (a gift, a genuine windfall) logged
  // as a dated transaction like any other -- distinct from the recurring
  // salary set in Setup. StoredRecurring.bucket deliberately stays
  // NEEDS/WANTS/SAVINGS only: recurring income already has its own home (the
  // Setup income field), and a recurring item can never sensibly be a transfer.
  //
  // TRANSFER (2.4.55, added 2026-09-01) -- money moving into or out of one of
  // the owner's own pools that is neither real income nor real spend: a
  // same-moment transfer between two of their own tracked balances (Cash to
  // card, bank to Cash), or a reimbursement (a prior NEEDS/WANTS payment made
  // on someone else's behalf, later repaid). Excluded from every
  // needs/wants/savings/income aggregate in computeDashboard.ts, the same way
  // INCOME already is -- see 2.4.55 in docs/AUDIT_2026-08.md for the full
  // design and the list of sites this touches.
  //
  // `amount` is SIGNED only for this bucket (every other bucket keeps amount
  // non-negative, as it always has): positive means this transaction's
  // payment method GAINED money, negative means it LOST money -- the exact
  // same polarity `efAmount` already uses (positive = added to EF, negative
  // = drew from it), deliberately kept consistent rather than each signed
  // field inventing its own direction. `expectedFromRelevantTx`
  // (computeDashboard.ts) treats TRANSFER the same way it already treats
  // INCOME (the `-1` multiplier branch, not the `+1` one NEEDS/WANTS/SAVINGS
  // use) -- a positive TRANSFER amount reduces `spentOf`, raising `expected`,
  // exactly like a positive INCOME amount already does. (An earlier version
  // of this had the OPPOSITE polarity, reusing the "+1" branch unchanged --
  // internally consistent with itself, but silently inconsistent with
  // `efAmount`, and undocumented drift a future reader had no way to catch
  // from the code alone. Caught and fixed before sub-phase 2 was built on
  // top of it, not after.)
  //
  // A same-moment transfer is two TRANSFER-bucket transactions (one positive
  // leg on the destination pool, one negative leg on the source pool),
  // created together and linked via the EXISTING `linkedPaymentId` (Batch C)
  // purely for display pairing -- no new linking mechanism. A reimbursement
  // is one TRANSFER-bucket transaction (the repayment, positive, on whichever
  // pool it landed in), optionally `linkedPaymentId`-linked back to the
  // original spend for traceability -- the bucket alone is what keeps totals
  // honest, the link is cosmetic, matching `linkedPaymentId`'s own existing
  // display-only contract exactly (nothing in computeDashboard.ts may read it).
  bucket: "NEEDS" | "WANTS" | "SAVINGS" | "INCOME" | "TRANSFER";
  // Optional, finer-grained than bucket (e.g. "Groceries" vs. the Needs
  // bucket it rolls up into) -- purely descriptive/for charting, never fed
  // into budget/EF/rollover/projection math, so it's safe to leave unset on
  // old entries or skip entirely. A built-in CategoryKey or a user-created
  // customCategories value -- plain string (not CategoryKey) because the
  // latter is only known at runtime, per account.
  category?: string;
  description: string;
  date: string; // YYYY-MM-DD
  paymentMethod?: PaymentMethod;
  paymentNote?: string; // for "other": who paid / context (e.g. "Dad filled gas tank")
  cardId?: string;
  cardLabel?: string;
  // Set only when this transaction was created by confirming a recurring
  // item's due cycle (Phase 2.5) -- links back to the StoredRecurring.id it
  // confirms. Absent for every other transaction (manual entries, goal
  // contributions, "+extra" recurring payments -- see
  // buildGoalContributionTx/InputPanel's logExtraPayment for why those stay
  // unlinked: they're additive, not a cycle's own settlement).
  recurringId?: string;
  // 2.4.126 -- links an "+extra" ad-hoc payment (InputPanel's
  // logExtraPayment) to the recurring item it was paid against. Prevention,
  // not a fix: nothing reads it yet. It exists so the first consumer that
  // wants "extra payments against this item" has a key to match on instead
  // of reaching for `description.startsWith("Extra:")` -- the exact move
  // 2.4.122's rule forbids, in the one writer that had no key at all.
  //
  // DELIBERATELY NOT `recurringId`, and the reason is not only the
  // totalAmount cap:
  //
  //   * isCycleConfirmed falls back to `t.date` when `cycleDate` is absent
  //     (`(t.cycleDate ?? t.date) === dueISO`). An extra payment has no
  //     cycleDate and is dated today -- and the likeliest day to log one is
  //     the day the bill itself is paid, i.e. the due date. Under
  //     `recurringId` it would silently CONFIRM that cycle: isCycleOverdue
  //     goes quiet and nextConfirmTarget skips ahead, with nothing settled.
  //   * recurringPaidSoFar sums every recurringId-linked transaction with no
  //     cycleDate condition, so it would count toward `totalAmount`. That may
  //     even be the right answer -- an extra payment on a capped item does
  //     reduce what is owed -- but it is a product decision, and a field
  //     choice must not make it silently.
  //   * EditTransactionSheet's "Settles: ... / Detach" panel is gated on
  //     `cycleDate`, so a recurringId-linked extra payment would carry a
  //     link that is invisible and impossible to detach while still feeding
  //     the cap.
  //
  // `recurringId` + `cycleDate: null` would dodge the first point (null is
  // rejected outright) and was rejected for its own reason: it overloads
  // 2.4.32's "deliberately detached" sentinel with "was never attached".
  // Those are a user's act and a property of the transaction kind; they have
  // to stay distinguishable.
  //
  // Like recurringId, it is cleared when its recurring item is deleted
  // (InputPanel's delete handler) so it cannot dangle -- 2.4.35's rule.
  extraForRecurringId?: string;
  // Which cycle this confirms -- the due date, not necessarily this
  // transaction's own `date` (2.4.30, finding A). `date` is the real
  // payment date (defaults to the due date, editable to record a late
  // payment correctly); `cycleDate` is fixed at confirm time and is what
  // isCycleConfirmed actually matches against, so cycle-tracking can't
  // drift just because a bill was paid a few days late. Only ever set
  // alongside recurringId. Absent (undefined) on transactions confirmed
  // before this field existed -- isCycleConfirmed falls back to `date` for
  // those. Explicit `null` is a distinct, later state (2.4.32, finding 4b):
  // the user deliberately detached this transaction from its cycle (e.g.
  // after editing `date` to a different month), and isCycleConfirmed must
  // NOT fall back to `date` in that case -- undefined means "never had one
  // to begin with," null means "had one, no longer does."
  cycleDate?: string | null;
  // Added in schema v4 (Phase 2.6.1) -- when this record was actually
  // ENTERED, separate from `date` ("when it happened"). Absent on every
  // transaction that predates this field, and never backfilled by
  // migration -- there's no real value to recover for a pre-existing
  // transaction, and stamping one with "today" would misrepresent when it
  // was actually entered. Only ever set going forward, at creation.
  createdAt?: string;
  // Added in schema v4 (Phase 2.6.1) -- soft-delete tombstone. "Delete
  // transaction" stamps this instead of removing the row; every normal
  // read (spend totals, lists, derived balances) filters it out through
  // activeTransactions, since 2.6.3(b). Absent means active.
  // Closes the "delete-and-redo is the only correction path, and it's
  // destructive" gap 2.4.27 found.
  deletedAt?: string;
  // DI-13 follow-up (session 4): the restore generation this deletion was
  // made in; absent = 0. A restore from a file at a LATER generation revives
  // the transaction over it (mergeTransactions). Set only through softDelete.
  deletedGen?: number;
  // Added in schema v4 (Phase 2.6.1) -- links this transaction to the
  // StoredDebt it paid down, for derivedDebtBalance (2.6.2). v1 keeps it
  // simple: the transaction's full `amount` applies to that one debt; a
  // payment split across multiple debts is two transactions, same pattern
  // already recommended for the dual-currency-single-transaction backlog
  // item (docs/ROADMAP.md).
  debtId?: string;
  // 2.4.122 -- links this transaction to the StoredGoal it contributed to,
  // set only by buildGoalContributionTx. Goals were the last linked entity
  // in this model identified by PROSE rather than a key: GoalsScreen matched
  // `description.startsWith("Goal:")`, and the description is user-editable
  // with no guard, so an ordinary rename silently unmade a real
  // contribution. debtId (above) and recurringId always had the key; this
  // brings goals in line.
  //
  // NOT backfilled. Every row written before this field existed has no
  // goalId, so the prose prefix stays as a legacy tier in the reader --
  // permanently, because nothing can tell a pre-change contribution from
  // any other Savings row except that sentence. That makes the literal
  // "Goal:" STORED-DATA FORMAT from here on, not copy: it must never be
  // translated, renamed, or "tidied," in any language. See the rule
  // recorded with 2.4.122 in docs/AUDIT_2026-08.md -- no reader may match
  // on `description` for semantics; description is display text.
  //
  // Optional and additive, so no schema bump: absent means "not linked,"
  // which is exactly what every existing row means. Same shape as
  // recurringModelNoticeSeen.
  goalId?: string;
  // Session 68's plan, step B (owner approved, session 69): "this entry is the money received when this debt was
  // taken on" -- a loan received. Set only on a TRANSFER that gained (positive amount, the pool gained; the polarity
  // TRANSFER shares with efAmount), by buildLoanReceiptTx. Nothing that computes a balance reads it: the pool gains
  // through the TRANSFER like any other, and derivedDebtBalance reads `debtId` only, so the debt keeps its full
  // opening balance. A receipt NEVER carries `debtId`: that would count it as a payment and pay the debt off.
  // Optional and additive, like goalId: no schema bump, absent means "not a loan received". An older build sees an
  // ordinary gained Transfer and keeps the field on edit ({...t}); a purge drops it with the rest.
  borrowedForDebtId?: string;
  // Schema v7 (plan H 5a): this row's amount IN ITS GOAL'S CURRENCY, frozen.
  // Set by the v7 migration on a contribution whose currency differs from
  // its goal's and that has no stored rate, and by a goal balance correction
  // (amount 0, this carries the difference). goalProgress reads it first.
  goalAmount?: number;
  /**
   * Phase 2.8.5a (owner-approved, session 42): on a correction row, what the
   * person stated the balance is (`stated`) and the balance ESSA showed when
   * they did (`base`), both in the ACCOUNT's own unit: an emergency-fund
   * correction in USD, a debt's in the debt's currency, a goal's in the goal's
   * currency. The row's own difference (efAmount / debtAdjustment / goalAmount)
   * is what these imply: stated - base for EF and a goal, base - stated for a
   * debt (derivedDebtBalance subtracts). Written once, by the builders below;
   * read by the merge to tell two devices' statements apart (2.8.5c). Absent on
   * rows written before it, and older code ignores it.
   */
  correction?: CorrectionStatement;
  // Added in schema v4 (Phase 2.6.1) -- signed: positive means this
  // transaction also added to the emergency fund, negative means it also
  // drew from it, for derivedEfBalance (2.6.2). Deliberately independent
  // of `amount`/`debtId` -- `|efAmount|` can be LESS than `amount`, which
  // is what makes "$300 of this $325 payment came from EF" representable
  // on one real transaction instead of forcing a choice (2.4.27's exact
  // bug). Widened to `| null` in 2.6.3c, mirroring `cycleDate`'s own
  // undefined-vs-null distinction: undefined = never linked to EF, explicit
  // null = deliberately detached (owner's instruction) -- 0 is a legitimate
  // amount someone might genuinely mean and can't double as "not linked."
  efAmount?: number | null;
  // Added in schema v4 (Phase 2.6.3c) -- stamped on every write (create,
  // edit, confirm, restore, soft-delete). What makes edit-vs-edit sync
  // conflicts resolvable at all (Phase 2.7): with no way to tell which of
  // two devices' copies of the same transaction is newer, a merge has
  // nothing to arbitrate with. Absent on every transaction that predates
  // this field, and never backfilled -- there's no real value to recover
  // for one that already existed, matching createdAt's own precedent.
  updatedAt?: string;
  // Added in Phase 2.6.4 (step 3) -- a debt-total correction, independent
  // of `amount`, for derivedDebtBalance. Same undefined/null/number
  // discipline as `efAmount` (owner's explicit instruction: all three
  // carrier fields -- cycleDate, efAmount, debtAdjustment -- behave
  // identically): undefined = this transaction has never carried a
  // correction (the default/absent state for every transaction that isn't
  // specifically one); explicit null = a correction WAS attached and has
  // been deliberately detached; a real number, including 0, = a correction
  // of that magnitude is attached (0 is legitimate -- e.g. confirming a
  // balance is already exactly right, same reasoning efAmount: 0 is
  // legitimate). Only meaningful paired with `debtId`, same dependency
  // cycleDate has on recurringId. Unlike efAmount, NOT converted to USD --
  // it's in the debt's own currency, matching how derivedDebtBalance
  // already treats `amount` for a debt-linked transaction (no conversion,
  // assumed to already be in the debt's own terms).
  debtAdjustment?: number | null;
  // Added for the dual-currency-single-transaction backlog item (Batch C,
  // 2026-08-31 design decision) -- groups two transactions created together
  // as one split-currency payment ($10 USD + L£200,000 as one real bill),
  // purely for DISPLAY: adjacent placement and a "split payment" tag ("transfer" for a transfer's two legs, session 15) in
  // TransactionsScreen. Nothing in computeDashboard.ts or any other
  // derivation may read this field. Every total, category breakdown,
  // search match, and dedup check already treats each leg as its own
  // complete, ordinary transaction -- that's what keeps a currency split
  // from becoming a fifth carrier field (amount/currency/efAmount/
  // debtAdjustment are the first four) that every read site has to
  // understand. If a future need makes this field affect a number, the two
  // legs should have been one transaction with a real second-currency
  // field instead -- see the Batch C design decision for the full argument
  // against that shape today.
  linkedPaymentId?: string;
  // Added 2026-09-01 (permanent delete, deferred at 2.6.3b's soft-delete
  // launch -- "retention is undecided"). A soft-deleted row (deletedAt set)
  // still carries its full payload, filtered from every read but not
  // removed -- that's what made it recoverable, and what left it in every
  // sync push and (until the same-day fix) the JSON export.
  //
  // Purging does NOT remove the row -- it scrubs the sensitive payload
  // (description/amount/category/paymentNote/card fields) and stamps this
  // field. The row's bare skeleton (id, deletedAt, bucket, currency, date)
  // stays. This is deliberate, not a half-measure: mergeTransactions
  // (Phase 2.7, docs/ROADMAP.md) unions transactions by id and keeps
  // anything "present on one side only" -- a TRUE row removal would be
  // silently resurrected the next time this device merges with another
  // that hadn't seen the purge yet. A row that still exists, just emptied,
  // can never be mistaken for "new" by that rule. `purgedAt` set outranks
  // `deletedAt` outranks active, unconditionally (no timestamp
  // comparison) -- same "tombstone always wins" convention deletedAt
  // already uses one level down.
  //
  // Set by a manual "Delete permanently" action, or the 30-day auto-purge
  // on load. Once set, restoreTransaction no longer applies -- there's
  // nothing left to restore.
  purgedAt?: string;
  // Foreign cash, model 2 (lib/foreignCash.ts): on an exchange row (the
  // euros received) or a change-back row (the euros given back). Dropped by
  // a purge, like every other payload field.
  fx?: ForeignCashNote;
  // Travel slice 2 (merged in session 19, 15d791f): the trip this row belongs to (lib/trips.ts). An
  // exchange's two rows carry it together. A tag whose trip was deleted is
  // kept, and counts nowhere.
  tripId?: string;
  /**
   * DI-20 (owner, session 30): the statement import this row came from. A tracked balance re-anchored
   * (or started) by that same import carries the id as startingImportId, and isAfterBalanceBaseline
   * puts the statement's own rows inside its closing balance, whenever they were imported.
   */
  statementImportId?: string;
}

/** Phase 2.8.5a: a correction row's statement. Units: the account's own (see StoredTransaction.correction). */
export interface CorrectionStatement { account: "ef" | "debt" | "goal"; stated: number; base: number }

export interface StoredGoal {
  id: string;
  name: string;
  emoji: string;
  targetAmount: number | null; // TODO 152: null when stored as not-a-number (a missing amount)
  // LEGACY since schema v7 (plan H 5a, session 5): no longer written after
  // a goal is created, and read only by older clients. Progress is
  // goalProgress(): openingAmount + the goal's live contributions.
  currentAmount: number | null; // TODO 152: null when stored as not-a-number (a missing amount)
  // Schema v7: progress the ledger doesn't hold -- the stored total minus the
  // goal's live contributions at the migration, or what a new goal starts
  // with. Can be negative (a stored total smaller than its contributions);
  // the migration never corrects that (negativeGoalOpenings lists them).
  openingAmount?: number;
  // Added in schema v2 (docs/ROADMAP.md Phase 1.2) -- every goal before
  // this defaulted to USD implicitly (the only currency goals ever
  // supported), so migrateFinancials backfills "USD" rather than leaving
  // this optional. See localData.ts's StoredTransaction.currency comment
  // for why lbpRateAtEntry is optional even though currency isn't.
  currency: Currency;
  lbpRateAtEntry?: number;
  targetDate: string;   // YYYY-MM-DD
  createdAt: string;    // ISO — when added to ESSA
  achievedAt?: string;  // ISO — when goal was completed
  pausedAt?: string;    // ISO — when goal was paused/archived; stops counting toward pace/score until resumed (cleared)
  /** The tracked balance its money sits in, by id; null when in none; absent until it's said (lib/keptIn.ts). */
  keptIn?: string | null;
  // Plan H 5b: when a person last edited this record. Stamped by every user edit, never by an automatic write; it orders only a two-sided clash (the fingerprint rule decides everything else).
  updatedAt?: string;
}

export interface WishlistItem {
  id: string;
  name: string;
  emoji: string;
  price: number | null; // TODO 152, PR B: null when stored as not-a-number (a missing amount)
  currency: Currency;
  lbpRateAtEntry?: number;
  priority: "low" | "medium" | "high";
  notes?: string;
  createdAt: string;  // ISO — when added
  boughtAt?: string;  // ISO — when checked off as bought
  /** ISO, stamped on every edit (SYNC-1 step 2): the later edit wins a merge. Absent on items from before v6 until migrated. */
  updatedAt?: string;
}

/**
 * Reconciliation between what the app thinks you have (starting balance
 * minus every logged transaction on this payment method) and what you
 * actually see when you check your wallet/bank — a mismatch usually
 * means a payment never got logged. Only sees transactions, so debt
 * payments and un-"extra"'d recurring charges won't show up in the
 * expected figure — a known gap, not a bug.
 */
export interface TrackedBalance {
  id: string;
  name: string;             // "Cash", "Chase Checking"…
  paymentMethod: PaymentMethod;
  cardId?: string;          // set when paymentMethod === "card" — which saved card this tracks
  startingBalance: number | null; // TODO 152: null when stored as not-a-number (a missing amount)
  startingDate: string;     // YYYY-MM-DD
  currency: Currency;
  // Rate at startingDate only. A TrackedBalance actually has TWO
  // independent points in time that could each want their own rate --
  // this one, and whatever rate was in effect when actualBalance was
  // later confirmed -- but there's only one field. Known, deliberate
  // limitation for schema v2: nothing reads this yet (stop-safe), so it's
  // not a live correctness gap, just a modeling decision to revisit if a
  // later phase needs actualBalance's own rate specifically.
  lbpRateAtEntry?: number;
  actualBalance?: number;   // last balance you told it you actually have
  actualBalanceDate?: string; // ISO — when you last confirmed it
  // 2.4.65: the INSTANT the baseline was set, where startingDate is only a
  // day. A check-in stamps both from the same moment; they differ in
  // precision, and that difference is the whole point -- a transaction
  // dated the same day can only be ordered against the check by a
  // timestamp. Absent on every balance re-anchored before this field
  // existed, and NOT backfilled: actualBalanceDate is the check instant,
  // not the baseline instant, and inferring one from the other bakes in an
  // assumption a boundary-pinned period close would break. See
  // isAfterBalanceBaseline for how absence is handled.
  startingAt?: string;
  // The live, computed "expected" total (USD) at the exact moment
  // actualBalance was confirmed -- captured directly rather than
  // reconstructed later from transaction dates, since a transaction only
  // stores a date (no time of day) and can't be reliably ordered against
  // an actualBalanceDate timestamp when both land on the same calendar
  // day. Falls back to the live expected total when absent (data from
  // before this field existed).
  expectedAtCheckUSD?: number;
  // DI-20 (owner, session 30): the statement import that set this baseline, when one did. Its own rows
  // (statementImportId) are inside the baseline. A later re-anchor (a check-in, a close, the next
  // statement) replaces or clears it.
  startingImportId?: string;
}

export interface StoredAsset {
  id: string;
  name: string;      // e.g. "Car", "Brokerage account"
  value: number | null; // TODO 152: null when stored as not-a-number (a missing amount)
  currency: Currency;
  lbpRateAtEntry?: number;
  createdAt: string; // ISO
  // Plan H 5b: when a person last edited this record. Stamped by every user edit, never by an automatic write; it orders only a two-sided clash (the fingerprint rule decides everything else).
  updatedAt?: string;
}

export interface StoredDebt {
  id: string;
  name: string;
  balance: number | null; // TODO 152: null when stored as not-a-number (a missing amount)
  apr: number | null; // TODO 152: null when stored as not-a-number (a missing amount)
  minPayment: number | null; // TODO 152: null when stored as not-a-number (a missing amount)
  // Added in schema v2 -- see StoredGoal.currency's comment, same reasoning.
  currency: Currency;
  lbpRateAtEntry?: number;
  createdAt: string;     // ISO — when added to ESSA
  openedDate?: string;   // YYYY-MM-DD — when the debt was originally opened
  // DI-01 (owner, session 30): "paid off" is derived (debtPayoff), not stored. The old
  // paidOffAt flag was migrated away (v9 -> v10); its instant is kept here only for a debt
  // whose opening balance is already zero -- paid off before the ledger existed, so no
  // payment can date it. ISO instant; debtPayoff reads it as its local day.
  paidOffBeforeLedger?: string;
  // Added in schema v4 (Phase 2.6.1) -- required, same reasoning as
  // `currency` above: once migrated (or created fresh), every debt has
  // one, so derivedDebtBalance (2.6.2) can read it without a fallback.
  // The real starting point derivedDebtBalance builds from: this value
  // minus every linked (debtId-matching) transaction since. Migration
  // snapshots the CURRENT `balance` into this, once, non-clobbering --
  // nothing retroactive, the balance a user already saw doesn't change.
  openingBalance: number | null; // TODO 152: null when stored as not-a-number (a missing amount)
  // Plan H 5b: when a person last edited this record. Stamped by every user edit, never by an automatic write; it orders only a two-sided clash (the fingerprint rule decides everything else).
  updatedAt?: string;
}

export type RecurringFrequency =
  | "weekly"       // ×4.333 /month
  | "biweekly"     // ×2.167 /month
  | "monthly"      // ×1 /month
  | "every2months" // ×0.5 /month
  | "quarterly"    // ×0.333 /month
  | "biannually"   // ×0.167 /month
  | "yearly";      // ×0.083 /month

export const FREQ_LABELS: Record<RecurringFrequency, string> = {
  get weekly() { return t("Weekly"); },
  get biweekly() { return t("Every 2 weeks"); },
  get monthly() { return t("Monthly"); },
  get every2months() { return t("Every 2 months"); },
  get quarterly() { return t("Quarterly"); },
  get biannually() { return t("Every 6 months"); },
  get yearly() { return t("Yearly"); },
};

export const FREQ_MONTHLY: Record<RecurringFrequency, number> = {
  weekly:       52 / 12,
  biweekly:     26 / 12,
  monthly:      1,
  every2months: 1 / 2,
  quarterly:    1 / 3,
  biannually:   1 / 6,
  yearly:       1 / 12,
};

export interface StoredRecurring {
  id: string;
  name: string;
  emoji: string;
  amount: number | null; // TODO 152: null when stored as not-a-number (a missing amount)
  currency: Currency;
  // Deliberately NEVER populated, unlike every other currency-bearing type
  // -- kept only for structural consistency across the monetary-record
  // types. A recurring item is an open-ended template, not a settled
  // event: every accrual is already, correctly, resolved at its OWN
  // accrual month via valueForMonth (computeDashboard.ts), and freezing a
  // rate at the template's startDate would be wrong the moment anything
  // read it as governing a later month. "The rate at which this was
  // entered" means something for the real, dated transactions this item
  // eventually produces (buildRecurringPaymentLog, InputPanel's "+extra"),
  // not for the template itself -- those get their own rate instead.
  lbpRateAtEntry?: number;
  frequency: RecurringFrequency;
  bucket: "NEEDS" | "WANTS" | "SAVINGS";
  // Same optional, display-only role as StoredTransaction.category (plain
  // string, not CategoryKey -- see that field's comment).
  category?: string;
  startDate: string;      // YYYY-MM-DD
  endDate: string | null; // null = infinite (unless totalAmount is set)
  totalAmount: number | null; // ends once this cumulative amount has been paid
  createdAt: string;      // ISO — when added to ESSA
  // YYYY-MM of the most recent cycle confirmed paid via a real logged
  // transaction (the "due" reminder's "Log payment" action) -- lets
  // monthlyEquivalent stop ALSO accruing its automatic pro-rated estimate
  // for that same month, so a confirmed payment doesn't count twice.
  // Superseded by confirmCutoverDate/recurringId below (Phase 2.5) -- kept
  // on the type, unread by anything new, until 2.5.4 removes it once
  // nothing depends on it anymore.
  lastPaidCycle?: string;
  // Added in schema v3 (Phase 2.5, docs/ROADMAP.md) -- an ISO date, set
  // ONLY by the v2->v3 migration, only for recurring items that already
  // existed at migration time. Cycles due BEFORE this date are
  // grandfathered: settled without confirmation, never shown overdue, and
  // historical months before it keep computing spend the OLD (live
  // pro-rated estimate) way -- exactly like incomeHistory/lbpRateHistory
  // already judge a past month against what was true then, not today.
  // Cycles due ON OR AFTER it require an explicit confirmation (a real
  // StoredTransaction with recurringId === this item's id) or they read
  // OVERDUE. A recurring item created AFTER the account is already on
  // schema v3 never gets this field at all -- there's no history to
  // grandfather, so every one of its cycles needs confirmation from its
  // own startDate onward.
  confirmCutoverDate?: string;
  // How this bill is paid (docs/plans/bill-paid-with.md): its payments are logged with it, so each comes off the balance it
  // was paid from. Absent until the person chooses (lib/paidWith.ts asks at the first payment when there's a card saved).
  paymentMethod?: PaymentMethod;
  cardId?: string;    // with "card": which saved card
  cardLabel?: string; // and its label, as an entry keeps it
  // Plan H 5b: when a person last edited this record. Stamped by every user edit, never by an automatic write; it orders only a two-sided clash (the fingerprint rule decides everything else).
  updatedAt?: string;
}

// Finer-grained than the NEEDS/WANTS/SAVINGS/INCOME bucket -- one flat list
// (not scoped per bucket) since a category like "Other" or "Gifts" can
// reasonably apply under more than one bucket, and a single list is far
// simpler to pick from and to chart than a bucket-conditional one.
export const CATEGORIES = [
  { value: "groceries",    get label() { return t("Groceries"); },         icon: "🛒" },
  { value: "rent",         get label() { return t("Rent / Mortgage"); },   icon: "🏠" },
  { value: "utilities",    get label() { return t("Utilities"); },         icon: "💡" },
  { value: "transport",    get label() { return t("Transport"); },         icon: "🚗" },
  { value: "dining",       get label() { return t("Dining out"); },        icon: "🍽️" },
  { value: "entertainment",get label() { return t("Entertainment"); },     icon: "🎬" },
  { value: "shopping",     get label() { return t("Shopping"); },          icon: "🛍️" },
  { value: "health",       get label() { return t("Health"); },            icon: "💊" },
  { value: "insurance",    get label() { return t("Insurance"); },         icon: "🛡️" },
  { value: "subscriptions",get label() { return t("Subscriptions"); },     icon: "🔁" },
  { value: "travel",       get label() { return t("Travel"); },            icon: "✈️" },
  { value: "education",    get label() { return t("Education"); },         icon: "📚" },
  { value: "gifts",        get label() { return t("Gifts & donations"); }, icon: "🎁" },
  { value: "other",        get label() { return t("Other"); },             icon: "📦" },
  // Session 22, item 1a (owner; approved and merged in session 23, 2f5d30c): travel categories, built in (not seeded into anyone's data), shown in
  // every picker grouped as "Travel" (components/form/CategoryOptions). "travel" above stays the exchange row's.
  { value: "travel-flights",         get label() { return t("Flights"); },           icon: "🛫" },
  { value: "travel-accommodation",   get label() { return t("Accommodation"); },     icon: "🏨" },
  { value: "travel-local-transport", get label() { return t("Local transport"); },   icon: "🚕" },
  { value: "travel-food",            get label() { return t("Food & dining"); },     icon: "🍝" },
  { value: "travel-activities",      get label() { return t("Activities"); },        icon: "🎟️" },
  { value: "travel-shopping",        get label() { return t("Souvenirs & shopping"); }, icon: "🏪" }, // owner's wording, session 22: not "Shopping", which the ordinary one is
  { value: "travel-insurance-visas", get label() { return t("Insurance & visas"); }, icon: "🛂" },
  { value: "travel-other",           get label() { return t("Other travel"); },      icon: "🌍" },
] as const;
/** The travel categories, in picker order (session 22, item 1a). */
export const TRAVEL_CATEGORY_KEYS = ["travel-flights", "travel-accommodation", "travel-local-transport", "travel-food", "travel-activities", "travel-shopping", "travel-insurance-visas", "travel-other"] as const;
export type CategoryKey = (typeof CATEGORIES)[number]["value"];
export const CATEGORY_ICON: Record<CategoryKey, string> = Object.fromEntries(
  CATEGORIES.map((c) => [c.value, c.icon]),
) as Record<CategoryKey, string>;

/** `updatedAt` (ISO) is stamped on every edit (SYNC-1 step 2): the later edit wins a merge. */
export interface CustomCategory {
  value: string; label: string; icon: string; updatedAt?: string;
  /** T9 (owner, session 33, DECISIONS_PENDING 21 (a)): the type an entry in this category usually is ("Usually"). Absent means none. */
  usualBucket?: "NEEDS" | "WANTS" | "SAVINGS";
}

/** Built-in categories plus this account's user-created ones, in one combined
 * list -- feeds every category picker so a custom category shows up right
 * alongside the built-ins instead of a separate, easy-to-miss section. */
export function allCategories(customCategories?: CustomCategory[]): readonly { value: string; label: string; icon: string }[] {
  return customCategories && customCategories.length ? [...CATEGORIES, ...customCategories] : CATEGORIES;
}

/**
 * Label/icon for any category key -- built-in, custom, or an orphaned key
 * left on an old transaction/recurring item after its custom category was
 * deleted (falls back to the raw key/a generic icon rather than crashing).
 * "uncategorized" is the synthetic grouping key TransactionsScreen/
 * CategoriesScreen use for spend with no category set, not a real value.
 */
// Session 22 (owner): no two categories in a picker may share a label. A custom category
// from before that rule can still carry a built-in's label; its stored data stays as it
// is, and on screen it reads "Shopping (custom)" (owner's wording). Labels compared
// ignoring case and surrounding spaces.
const isBuiltInLabel = (label: string) => CATEGORIES.some((c) => c.label.trim().toLowerCase() === label.trim().toLowerCase());
export function categoryLabel(key: string | undefined, customCategories?: CustomCategory[]): string {
  if (!key || key === "uncategorized") return t("Uncategorized");
  const builtIn = CATEGORIES.find((c) => c.value === key)?.label;
  if (builtIn !== undefined) return builtIn;
  const custom = customCategories?.find((c) => c.value === key)?.label;
  if (custom === undefined) return key;
  return isBuiltInLabel(custom) ? t("{name} (custom)", { name: custom.trim() }) : custom;
}
export function categoryIcon(key: string | undefined, customCategories?: CustomCategory[]): string {
  if (!key || key === "uncategorized") return "❔";
  return (CATEGORY_ICON as Record<string, string>)[key] ?? customCategories?.find((c) => c.value === key)?.icon ?? "•";
}

/** T9 (owner, session 33, DECISIONS_PENDING 21 (a)): each built-in category's usual type; "other" has none. */
const BUILT_IN_USUAL: Record<string, "NEEDS" | "WANTS"> = {
  groceries: "NEEDS", rent: "NEEDS", utilities: "NEEDS", transport: "NEEDS", health: "NEEDS", insurance: "NEEDS", education: "NEEDS",
  dining: "WANTS", entertainment: "WANTS", shopping: "WANTS", subscriptions: "WANTS", travel: "WANTS", gifts: "WANTS",
  ...Object.fromEntries(TRAVEL_CATEGORY_KEYS.map((k) => [k, "WANTS" as const])),
};
/** A category's usual type: a built-in's from BUILT_IN_USUAL, a custom one's own `usualBucket`. */
export function usualBucketOf(key: string | undefined, customCategories?: CustomCategory[]): "NEEDS" | "WANTS" | "SAVINGS" | undefined {
  if (!key) return undefined;
  return BUILT_IN_USUAL[key] ?? customCategories?.find((c) => c.value === key)?.usualBucket;
}

/** `updatedAt` (ISO) is stamped on every edit (SYNC-1 step 2): the later edit wins a merge. */
export interface CategoryRule { id: string; keyword: string; category: string; updatedAt?: string }

/**
 * Finds the first rule whose keyword appears in the description
 * (case-insensitive substring match, first-match-in-order wins), or
 * undefined if none match. Never decides on its own whether to override an
 * existing category -- "if null only" is enforced by callers (InputPanel's
 * commitTransaction, ImportStatement's row builder), which only call this
 * when the transaction/row doesn't already have a category, matching the
 * same principle as the "if null only" phrasing.
 */
export function matchCategoryRule(description: string, rules: CategoryRule[] | undefined): string | undefined {
  if (!rules || !description) return undefined;
  const lower = description.toLowerCase();
  return rules.find((r) => r.keyword.trim() && lower.includes(r.keyword.trim().toLowerCase()))?.category;
}

export type BudgetRuleKey = "40-30-30" | "50-30-20" | "60-20-20" | "70-20-10" | "80-15-5" | "custom";

export const BUDGET_RULES: Record<BudgetRuleKey, { label: string; desc: string; needs: number; wants: number; savings: number }> = {
  "40-30-30": { label: "40 / 30 / 30", get desc() { return t("Aggressive saver: maximize wealth"); },        needs: 40, wants: 30, savings: 30 },
  "50-30-20": { label: "50 / 30 / 20", get desc() { return t("Standard, balanced lifestyle"); },              needs: 50, wants: 30, savings: 20 },
  "60-20-20": { label: "60 / 20 / 20", get desc() { return t("Balanced, higher essential spending"); },       needs: 60, wants: 20, savings: 20 },
  "70-20-10": { label: "70 / 20 / 10", get desc() { return t("Tight budget, high-cost or lower income"); },  needs: 70, wants: 20, savings: 10 },
  "80-15-5":  { label: "80 / 15 / 5",  get desc() { return t("Survival: when every dollar counts"); },       needs: 80, wants: 15, savings: 5  },
  "custom":   { get label() { return t("Custom"); },       get desc() { return t("Set your own percentages"); },                   needs: 50, wants: 30, savings: 20 },
};

// Below this, a bucket reads as "not really part of the budget" rather than
// "a small share of it" -- and at exactly 0%, every downstream calculation
// that divides by or targets a percentage of this bucket breaks (an
// impossible "target <=0%", a 100%-over Budget card, an inflated Savings
// target absorbing the difference). No preset BUDGET_RULES value goes below
// this (the lowest is 5, in "80-15-5"'s savings), so flooring here never
// perturbs a non-custom rule -- only ever the user-editable custom split.
export const MIN_SPLIT_PCT = 5;

/** Clamps a custom Needs/Wants split so no bucket, Savings included, goes
 * below MIN_SPLIT_PCT (Needs first, leaving room for the other two; then
 * Wants against the clamped Needs, leaving Savings its share) -- the single
 * source of truth for this invariant, applied both to live input
 * (BudgetScreen's slider heal) and to every computed/historized read of the
 * split (computeDashboard.ts), so a bad stored value can't leak into any
 * screen the user happens to open first. */
export function floorCustomSplit(needs: number, wants: number): { needs: number; wants: number; savings: number } {
  const flooredNeeds = Math.max(MIN_SPLIT_PCT, Math.min(needs, 100 - 2 * MIN_SPLIT_PCT));
  const flooredWants = Math.max(MIN_SPLIT_PCT, Math.min(wants, 100 - MIN_SPLIT_PCT - flooredNeeds));
  return { needs: flooredNeeds, wants: flooredWants, savings: 100 - flooredNeeds - flooredWants };
}

export interface LocalFinancials {
  // Required, not optional -- the migration harness (migrateFinancials,
  // below) guarantees this is always present on anything that's passed
  // through loadData/saveData, so a call site that somehow bypasses both
  // and hands back raw, unmigrated data fails a real type check instead
  // of silently compiling. See docs/ROADMAP.md Phase 1.1.
  schemaVersion: number;
  userName: string;
  income: number;
  lbpRate: number;
  emergencyFundTargetMonths: number;
  emergencyFundBalance: number;
  // Added in schema v4 (Phase 2.6.1) -- required, same reasoning as
  // StoredDebt.openingBalance above. The real starting point
  // derivedEfBalance (2.6.2) builds from: this value plus every
  // transaction's `efAmount` since. Migration snapshots the CURRENT
  // emergencyFundBalance into this, once, non-clobbering.
  emergencyFundOpeningBalance: number;
  transactions: StoredTransaction[];
  goals: StoredGoal[];
  debts: StoredDebt[];
  recurring: StoredRecurring[];
  cards: StoredCard[];
  assets: StoredAsset[];
  trackedBalances: TrackedBalance[];
  /** One entry per calendar month (YYYY-MM), appended/updated as the dashboard is computed — powers the net worth trend chart. */
  // TODO 152: a month stored without a figure stays stored, and is skipped where months are read. PR B3a reads `leftOut` (the
  // entries a month's figure left out, by name): such a month is never a comparison's base (N5). Written from PR B3b.
  netWorthHistory: CalendarHistory<{ value: number | null; leftOut?: string[] }>;
  /** One entry per calendar month (YYYY-MM) that `income` actually changed in — lets past months be judged against what income was *then*, not whatever it is today. Absent/empty on accounts predating this field. */
  incomeHistory?: CycleHistory;
  /** Same idea as incomeHistory, for `lbpRate` — LBP is volatile enough that using today's rate to re-convert a past month's LBP transactions silently rewrites history every time the rate is updated. */
  lbpRateHistory?: CycleHistory;
  /**
   * Plan J (session 22; merged in session 23, bafa688): the rate as edited, dated by the local day of the edit. Appended at the edit, a
   * second edit the same day replacing that day's entry; never rewritten otherwise. rateOn reads it. `at` is
   * the edit's instant, for a two-sided clash in a merge. lbpRateHistory above is still written (each cycle's
   * last value), so older readers read what they did.
   */
  lbpRateLog?: { from: string; value: number; at?: string }[];
  /** Same idea as incomeHistory/lbpRateHistory, for the resolved budget-rule percentages — otherwise switching budget rules silently rewrites what every past month "should have saved" (budgetRollover) and which past months count toward a savings streak. */
  budgetRuleHistory?: CycleHistory<{ needs: number; wants: number; savings: number }>;
  /** ISO timestamp of the last time `lbpRate` was edited (recordRateEdit) or confirmed unchanged (confirmRate) — powers the staleness indicator on CurrencyScreen and the `rate-stale` alert (day-level precision; lbpRateHistory above only tracks month granularity). Absent on accounts predating this field, or if the rate has never been edited since. */
  lbpRateUpdatedAt?: string;
  /**
   * Plan H 5b: when a person last changed each setting (SETTING_KEYS). Stamped
   * by the setting's editor, never by an automatic write (the budget split's
   * heal, migrations); it orders only a two-sided clash.
   */
  settingsUpdatedAt?: Partial<Record<SettingKey, string>>;
  /**
   * Day of the month the budget cycle starts on -- the user's payday. 1..31,
   * clamped to a short month's last day (a 31st payday runs to the 30th in
   * September), matching nextOccurrence's own convention.
   *
   * ABSENT MEANS 1, i.e. calendar months. Deploying this changes nothing for
   * any existing account; behaviour changes only when a payday is actually
   * set. That is why there is no migration and no release-wide notice --
   * the flip is per-account and user-initiated.
   */
  cycleStartDay?: number;
  /**
   * ISO timestamp of the last cycleStartDay change. Powers the one-cycle
   * Overview banner after a change.
   *
   * A stamp rather than a seen-flag on purpose: the banner should expire when
   * the affected cycle ends, not when the user happens to dismiss it, and it
   * should re-arm if the payday is changed again. A boolean does neither.
   */
  cycleStartDayChangedAt?: string;
  /**
   * TODO 171 (A, owner, 2026-12-11; schema 13): the payday as a log, each entry the day in force from the period keyed
   * `fromKey` on, so a change applies from a period on and past periods keep their dates. The migration writes one entry
   * from 1970-01 with cycleStartDay, so nothing re-slices; periods before the first entry read day 1. `cycleStartDay`
   * stays the payday in force now. Merged with the payday setting (SETTING_FIELDS).
   */
  paydayLog?: PaydayEntry[];
  /**
   * T2 (owner, session 33, DECISIONS_PENDING 13 (b)): the tracked balance the salary is paid into, by id.
   * Each payday after that balance's baseline day adds the cycle's Setup income to its expected figure
   * (salaryCreditUSD in computeDashboard.ts); no transaction is written and no income figure moves.
   * Absent means none. Synced as part of the income setting (SETTING_FIELDS).
   */
  salaryIntoBalanceId?: string;
  /**
   * The tracked balance the safety net sits in, by id; null when in none; absent until it's said (lib/keptIn.ts,
   * docs/plans/savings-kept-in.md). Synced as part of the safety net's target setting (SETTING_FIELDS).
   */
  safetyNetKeptIn?: string | null;
  /**
   * TODO 171, A, PR 3 (A2; owner, 2026-12-11; schema 14): a salary that came before its payday, per period: `key` is
   * the period it starts (its income stays that period's), `day` the local day it came. Counted only 1 to
   * SALARY_EARLY_MAX_DAYS days before that period's first day (salaryDayFor); it moves the day "Salary paid into"
   * credits it, and nothing else. Synced as its own setting, "earlySalary" (SETTING_FIELDS; review of 12 Dec).
   */
  salaryArrivals?: SalaryArrival[];
  /** The year plan (docs/plans/year-plan.md): absent until the person saves one. Its own setting, "yearPlan", saved whole (yearPlanPatch). */
  yearPlan?: YearPlanSettings;
  /**
   * Approved in session 34 (owner, session 33, P3-B): where the plan puts money freed when a bounded obligation ends.
   * Absent or "goals": to the goals stage, from the month it frees up; "none": kept out (the plan as before).
   * Synced with the budget setting (SETTING_FIELDS).
   */
  freedMoneyTo?: "goals" | "none";
  /**
   * Session 62 ("Bills you log by hand", lib/billHints.ts): the hints set aside with "Not a bill", each by its key
   * (description and currency). Kept in the data, so inside the encrypted copy and synced (per device would hold
   * merchant names in plain text); merged by the fingerprint rule as one record (syncMerge).
   */
  billHintsSetAside?: string[];
  /**
   * Plan D (approved by the owner, 2026-12-11; lib/plannedCategories.ts): the categories the person marks as planned
   * payments (rent, university fees), by key. The daily spend page keeps them apart from day-to-day spending. Its own
   * list because a built-in category can't carry a flag. Kept in the data, so synced; merged by the fingerprint rule
   * as one record, like billHintsSetAside (syncMerge). An empty list is an undo, not "never chosen". Schema 16.
   */
  plannedCategories?: string[];
  budgetRule?: BudgetRuleKey;
  budgetCustomNeeds?: number;
  // 2.4.106: set when BudgetScreen's heal effect floors an out-of-range
  // custom split, so the rewrite can be explained instead of happening in
  // silence. A STAMP plus the prior pair, not a boolean -- the same
  // reasoning as cycleStartDayChangedAt: it carries enough to say WHAT
  // changed, and it is cleared on dismissal or on the next real edit rather
  // than persisting as a seen-flag nobody cleans up.
  //
  // Reachable from any of saveData's nine callers, not just import: they
  // all migrate through the same path and converge on the same heal, which
  // is why this lives here and not in handleImportFile.
  budgetSplitHealedAt?: string;
  budgetSplitHealedFrom?: { needs: number; wants: number };
  budgetCustomWants?: number;
  /** User-created categories, alongside the built-in CATEGORIES -- see allCategories/categoryLabel/categoryIcon. */
  customCategories?: CustomCategory[];
  /** Keyword -> category auto-assignment rules -- see matchCategoryRule. Only ever applied when a transaction/imported row has no category yet ("if null only"), never overriding a manual choice. */
  categoryRules?: CategoryRule[];
  wishlist?: WishlistItem[];
  /** Whether the one-time "recurring bills now count once you confirm them" notice has been dismissed (Phase 2.5.3). Optional, defaults falsy -- no migration needed, matches the existing "absent means not yet seen" pattern. */
  recurringModelNoticeSeen?: boolean;
  /**
   * The account's choice about backing up to ESSA's server (audit 2.4.153).
   * ABSENT MEANS UNDECIDED, and undecided means PAUSED: nothing uploads
   * automatically until the owner has chosen. Never defaulted, never
   * backfilled -- an account that has made no choice must not be recorded
   * as having made one. `decidedAt` is a UTC instant.
   */
  syncChoice?: { enabled: boolean; decidedAt: string };
  /**
   * Phase 1 of the period close. One PeriodClose per cycle the owner has
   * closed, newest-last (cycleClosesFor sorts rather than relying on it).
   *
   * Written by Balance Check's close; read by the dashboard, reopen and the
   * sync merge. Optional and additive; absent means "no cycle has been
   * closed". (CODE-04: this said "INERT" long after it wasn't.)
   */
  periodCloses?: PeriodClose[];
  /**
   * SYNC-1 step 2 (DI-08, 2026-10-06): what this account deleted, by key, so
   * a sync merge can tell a deletion from an item the other device simply
   * has. Without it, the merge's union would bring a deleted item back,
   * which is why Phase 2.7 didn't merge these lists at all. Deleted items are
   * still REMOVED from their lists; screens never read this. Keys only (no
   * content), kept for good: a device that was offline for months must not
   * resurrect anything when it comes back.
   */
  deletedKeys?: DeletedKeys;
  /**
   * Session 10, item 2: when "Reset all data" last ran on this
   * account, from any device. Its deletion records carry the same moment, so
   * a merge can tell what another device's reset cleared here, and say so.
   * The later of both copies is kept.
   */
  resetAt?: string;
  /**
   * DI-13 follow-up (sessions 3-4): every live key a restore from a file
   * brought back, by collection, with that restore's generation. Per key, a
   * revival with a later generation than the key's deletion (a record here,
   * or a soft-deleted transaction) wins; at the same generation the deletion
   * wins. Kept apart from deletedKeys on purpose: code that predates it reads
   * every deletedKeys entry as a deletion, and ignores this field.
   */
  revivedKeys?: RevivedKeys;
  /**
   * Plan H 5d (owner, session 6): each change both devices made that a merge
   * settled, kept in the copy so every device can say it once, including
   * the one whose change was overridden. An asset's record keeps its two values and currency when they differ (TODO 145's
   * E3, schema v11). Pruned 30 days after the merge that
   * made it (lib/syncMerge.ts). What each device has already shown lives on
   * that device only (lib/clashNotice.ts). Older code ignores the field.
   */
  clashRecords?: ClashRecord[];
  /**
   * Item 7 (owner, session 8): the same, for transactions both devices
   * changed. Kept apart from clashRecords because older code words every
   * clashRecords entry and has no sentence for a transaction; it ignores this
   * field. Pruned the same way (lib/syncMerge.ts); read with clashRecords
   * (lib/clashNotice.ts).
   */
  transactionClashRecords?: ClashRecord[];
  /**
   * Session 38 (approved, session 39): the same, for tracked balances both
   * devices checked in. Kept apart from clashRecords for the reason
   * transactions' are: older code words every clashRecords entry and has no
   * noun for a tracked balance; it ignores this field. Pruned the same way
   * (lib/syncMerge.ts); read with clashRecords (lib/clashNotice.ts).
   */
  balanceClashRecords?: ClashRecord[];
  /**
   * Phase 2.8.5d (owner-approved, session 42): two devices' corrections to one
   * account (safety net, a debt, a goal) that a merge settled or reported
   * (lib/concurrentCorrections.ts). Kept apart from clashRecords for the
   * reason transactions' and tracked balances' are: older code words every
   * clashRecords entry and has no sentence for a correction; it ignores this
   * field. Pruned the same way (lib/syncMerge.ts); read with clashRecords
   * (lib/clashNotice.ts).
   */
  correctionClashRecords?: ClashRecord[];
  // Travel slice 2 (merged in session 19, 15d791f): trips (lib/trips.ts), merged like the wishlist.
  trips?: StoredTrip[];
  // Foreign cash, model 2 (merged in session 19, 15d791f): the sheets' entries that aren't ledger
  // rows (lib/foreignCash.ts), merged like trips.
  foreignEntries?: StoredForeignEntry[];
  // Money you lent (docs/plans/money-lent.md; schema 19): who owes you (lib/lent.ts), merged like trips.
  moneyLent?: StoredLent[];
  /**
   * docs/plans/four-from-the-audit.md, 4: what was deleted in the last 30 days, in full, so it can be put back
   * (lib/recentlyDeleted.ts). Beside deletedKeys, which alone says an item is deleted and is kept for good. Schema 20.
   */
  recentlyDeleted?: DeletedItem[];
  /**
   * Phase 9-N, phase 1 (schema 15): every currency the account uses, USD and LBP as ledger currencies and each foreign
   * cash code as a cash currency (lib/currencyBook.ts). Nothing reads it yet.
   */
  currencies?: CurrencyEntry[];
  /**
   * Phase 9-N, phase 1 (schema 15): each currency's rates, units per 1 USD. Holds only LBP for now, a copy of
   * lbpRate, lbpRateUpdatedAt, lbpRateLog and lbpRateHistory, rebuilt from them at every migration (every load and
   * every write), so the four fields stay the source of truth. Nothing reads it yet.
   */
  rates?: Record<string, RateBook>;
}

/** Keys a restore brought back, per collection, each with its restore generation. */
export type RevivedKeys = Partial<Record<(typeof DELETED_COLLECTIONS)[number], Record<string, number>>>;

/** The collections whose deleted items are kept 30 days (lib/recentlyDeleted.ts). Entries keep themselves (`deletedAt`). */
export type KeptCollection = "goals" | "debts" | "recurring" | "trips" | "assets" | "trackedBalances" | "moneyLent";
/** A deleted item kept so it can be put back. */
export interface DeletedItem {
  collection: KeptCollection;
  key: string;
  deletedAt: string; // UTC instant
  /** The item as it was. Absent once "Delete permanently" removed it. */
  item?: { id: string; [field: string]: unknown };
  /** A recurring bill's: the entries its deletion detached. `paid`: linked as a payment, with the cycle it had, if any. */
  payments?: { id: string; paid?: true; cycleDate?: string | null; extra?: true }[];
  forgottenAt?: string;
}

/** A deleted item's key and when it was deleted (SYNC-1 step 2). */
export interface Tombstone {
  key: string;
  deletedAt: string;
  /**
   * DI-13 follow-up (session 3): the restore generation this record was
   * written in; absent = 0. A restore starts the next generation, and per key
   * the later generation wins -- no clock is compared.
   */
  gen?: number;
}
export interface DeletedKeys {
  wishlist?: Tombstone[];
  customCategories?: Tombstone[];
  categoryRules?: Tombstone[];
  trackedBalances?: Tombstone[];
  /**
   * DI-13 (2026-10-07): "Reset all data" records a deletion for every item it
   * clears, so another device's merge can't bring it back. Transactions are
   * keyed by id, closes by `periodCloseKey`, the five lists that still keep
   * this device's copy (goals, debts, recurring items, assets, cards) by id.
   * Today only the reset writes these; item 1 adds the per-item delete sites.
   */
  transactions?: Tombstone[];
  periodCloses?: Tombstone[];
  goals?: Tombstone[];
  debts?: Tombstone[];
  recurring?: Tombstone[];
  assets?: Tombstone[];
  cards?: Tombstone[];
  trips?: Tombstone[];
  foreignEntries?: Tombstone[];
  moneyLent?: Tombstone[];
}

/** The settings the fingerprint rule merges (plan H 5b), each as one key: the budget split is its rule and custom figures together. */
// Review of 12 Dec: "earlySalary" (A2's salaryArrivals) is its own setting, so recording an early salary on one device
// and changing the income on another don't overwrite each other.
export const SETTING_KEYS = ["income", "lbpRate", "budget", "payday", "efTarget", "earlySalary", "yearPlan"] as const;
export type SettingKey = (typeof SETTING_KEYS)[number];

/**
 * Plan H 5b: a person's edit to a goal, debt, recurring item or asset, stamped
 * with when. Only user edits call this -- never a migration, a heal or a
 * snapshot -- because the stamp orders a two-sided clash, and an automatic
 * write must not look like a newer edit.
 */
export function edited<T extends object>(record: T, at: string = new Date().toISOString()): T & { updatedAt: string } {
  return { ...record, updatedAt: at };
}

/** Plan H 5b: a person's change to settings, as the patch that stamps them. Only setting editors call this. */
export function settingsEdited(d: Pick<LocalFinancials, "settingsUpdatedAt">, keys: readonly SettingKey[], at: string = new Date().toISOString()): Pick<LocalFinancials, "settingsUpdatedAt"> {
  return { settingsUpdatedAt: { ...(d.settingsUpdatedAt ?? {}), ...Object.fromEntries(keys.map((k) => [k, at])) } };
}

/** "Visa •••• 4242": how a card is shown unless it was given its own label. */
export function defaultCardLabel(type: StoredCard["type"], last4: string): string {
  return `${type} •••• ${last4}`;
}

/**
 * Plan H 5c: the one way a card is saved, for every screen that saves one.
 * A card with the same type and last four digits as one already held IS that
 * card: it comes back, and nothing is added. Anything but four digits is
 * refused (null). `label` is for a statement import's own name for the card.
 */
export function saveCard(
  cards: StoredCard[], type: StoredCard["type"], last4: string, now: Date = new Date(), label?: string,
): { cards: StoredCard[]; card: StoredCard } | null {
  if (!/^\d{4}$/.test(last4)) return null;
  const held = cards.find((c) => c.type === type && c.last4 === last4);
  if (held) return { cards, card: held };
  const card: StoredCard = { id: uid(), type, last4, label: label?.trim() || defaultCardLabel(type, last4), createdAt: now.toISOString() };
  return { cards: [...cards, card], card };
}

/** Every collection the deletion registry covers, for code that walks them all. */
export const DELETED_COLLECTIONS = [
  "wishlist", "customCategories", "categoryRules", "trackedBalances",
  "transactions", "periodCloses", "goals", "debts", "recurring", "assets", "cards", "trips", "foreignEntries", "moneyLent",
] as const satisfies readonly (keyof DeletedKeys)[];

/** A period close's identity: its cycle and the instant it was made. */
export function periodCloseKey(c: Pick<PeriodClose, "cycleKey" | "closedAt">): string {
  return `${c.cycleKey}|${c.closedAt}`;
}

/** Each collection's item keys, as the deletion registry names them. */
export function itemKeysByCollection(d: LocalFinancials): Record<(typeof DELETED_COLLECTIONS)[number], string[]> {
  return {
    transactions: (d.transactions ?? []).map((t) => t.id),
    wishlist: (d.wishlist ?? []).map((w) => w.id),
    customCategories: (d.customCategories ?? []).map((c) => c.value),
    categoryRules: (d.categoryRules ?? []).map((r) => r.id),
    trackedBalances: (d.trackedBalances ?? []).map((t) => t.id),
    periodCloses: (d.periodCloses ?? []).map(periodCloseKey),
    goals: (d.goals ?? []).map((g) => g.id),
    debts: (d.debts ?? []).map((x) => x.id),
    recurring: (d.recurring ?? []).map((r) => r.id),
    assets: (d.assets ?? []).map((a) => a.id),
    cards: (d.cards ?? []).map((c) => c.id),
    trips: (d.trips ?? []).map((t) => t.id),
    foreignEntries: (d.foreignEntries ?? []).map((e) => e.id),
    moneyLent: (d.moneyLent ?? []).map((l) => l.id),
  };
}

/**
 * The account's restore generation: the highest generation among its
 * deletion records and revivals (0 when none has one). Derived, not stored
 * separately, so there is no counter for a merge to drop on its own.
 */
export function restoreGeneration(d: Pick<LocalFinancials, "deletedKeys" | "revivedKeys">): number {
  let gen = 0;
  for (const c of DELETED_COLLECTIONS) {
    for (const t of d.deletedKeys?.[c] ?? []) gen = Math.max(gen, t.gen ?? 0);
    for (const g of Object.values(d.revivedKeys?.[c] ?? {})) gen = Math.max(gen, g);
  }
  return gen;
}

/** Does a revival at `revivedGen` (if any) beat a deletion made at `deletedGen`? Only a strictly later generation does. */
export function revivalWins(revivedGen: number | undefined, deletedGen: number | undefined): boolean {
  return revivedGen !== undefined && revivedGen > (deletedGen ?? 0);
}

/** The keys a collection's records still delete: not those a later restore revived. */
export function deletedKeySet(list: Tombstone[] | undefined, revived?: Record<string, number>): Set<string> {
  return new Set((list ?? []).filter((t) => !revivalWins(revived?.[t.key], t.gen)).map((t) => t.key));
}

/**
 * Records a deletion (SYNC-1 step 2). Every screen that deletes a wishlist
 * item, custom category, category rule or tracked balance calls this beside
 * removing it, so the deletion travels to the other devices. It is written in
 * the current restore generation, so a deletion after a restore beats that
 * restore's revival of the key (same generation: the deletion wins).
 */
export function recordDeletion(
  d: Pick<LocalFinancials, "deletedKeys" | "revivedKeys">,
  collection: keyof DeletedKeys,
  key: string,
  now: Date = new Date(),
): DeletedKeys {
  const existing = d.deletedKeys ?? {};
  const list = existing[collection] ?? [];
  const prior = list.find((t) => t.key === key);
  if (prior && !revivalWins(d.revivedKeys?.[collection]?.[key], prior.gen)) return existing;
  const gen = restoreGeneration(d);
  const record: Tombstone = { key, deletedAt: now.toISOString(), ...(gen ? { gen } : {}) };
  return { ...existing, [collection]: [...list.filter((t) => t.key !== key), record] };
}

// Bumped whenever a stored-shape migration step is added to MIGRATIONS
// below. v2 (docs/ROADMAP.md Phase 1.2) adds currency to Goal/Debt and a
// captured lbpRateAtEntry to every LBP-currency record. v3 (Phase 2.5.1)
// adds confirmCutoverDate to recurring items. v4 (Phase 2.6.1) adds
// emergencyFundOpeningBalance and StoredDebt.openingBalance. v5 (period
// close Phase 1) adds periodCloses. v6 (SYNC-1 step 2) adds edit times and
// the deletion registry a sync merge needs. v7 (plan H 5a) adds goal opening
// amounts. v8 (foreign cash, model 2) converts slice 1's pocket rows.
// v11 (TODO 145's E3, 2026-12-05): an asset's clash record can carry the two values and the currency. The owner's rule
// (2026-12-04): every change to how data is stored bumps this, even before the server reads it (TODO 154).
// v12 (the owner's clearing, 2026-12-07): clash records older than CLASH_RECORD_DAYS are dropped at every open, not only
// at a merge (loadData), which changes stored data.
// v13 (TODO 171, A, PR 1, 2026-12-11): the payday log. v14 (TODO 171, A, PR 3, A2): the early salary (salaryArrivals).
// v15 (Phase 9-N, phase 1, 2026-12-12): the currency list and the rates map (lib/currencyBook.ts).
// v16 (plan D, 2026-12-12): the planned categories (plannedCategories, lib/plannedCategories.ts).
// v19 (docs/plans/money-lent.md, 2026-12-21): money you lent (moneyLent, lib/lent.ts).
// v20 (docs/plans/four-from-the-audit.md, 2026-12-27): deleted items kept 30 days (recentlyDeleted, lib/recentlyDeleted.ts).
// v21 (docs/plans/year-plan.md, 2027-01-02): the year plan (yearPlan, lib/yearPlan.ts).
export const CURRENT_SCHEMA_VERSION = 21;

// The reference rate a new account starts with, and the fallback used
// anywhere financials.lbpRate is momentarily absent. Single source of
// truth -- see docs/ROADMAP.md Phase 1.3.
export const DEFAULT_LBP_RATE = 89500;

/**
 * Ceiling on any single money amount entered through MoneyInput, in USD.
 *
 * The defect this bounds is magnitude absurdity, not implausibility: 2.4.78's
 * live case was an INCOME transaction of ~10^15 that inflated `month.income`
 * and every figure multiplied by it. $100,000,000 catches that by twenty-odd
 * orders of magnitude while never obstructing a real entry -- MoneyInput backs
 * asset values, debt balances and goal targets as well as day-to-day amounts,
 * so a tighter cap (income's own $1,000,000, say) would block a legitimate
 * property value or mortgage.
 *
 * Deliberately ONE ceiling rather than per-field semantic limits. A $1,000,000
 * grocery transaction is absurd and a $1,000,000 mortgage is not, but telling
 * those apart is a plausibility feature -- better served later by a soft
 * warning than by a hard bound, and not what this closes.
 */
export const MONEY_MAX_USD = 100_000_000;

/**
 * The same ceiling expressed in whichever currency the field is holding.
 *
 * MoneyInput is currency-blind by design (it takes a string and never learns
 * what it represents), so the caller resolves this and passes the result. A
 * single fixed number cannot work: at 89,500 LBP/USD the same figure is either
 * useless for USD or blocks legitimate LBP entry, a factor of ~10^5.
 *
 * Guarded by rateOrDefault so a 0/negative/NaN rate cannot collapse the LBP
 * ceiling to 0 (or NaN) and lock the field -- the same reasoning as 2.4.72,
 * which found seven places dividing by an unguarded rate.
 */
/**
 * Days without a rate edit before the LBP rate counts as stale.
 *
 * Read through rateAge (lib/rateAge.ts), the one function that applies it,
 * by CurrencyScreen's RateStaleness indicator, computeDashboard's
 * `rate-stale` alert and the entry form's RateAgeChip. One constant rather than two 14s, because the alert
 * exists precisely to say the same thing as the indicator on a screen the
 * user is more likely to be looking at -- two literals that mean "the same
 * threshold" and can drift apart is the shape this project keeps logging.
 */
export const LBP_RATE_STALE_DAYS = 14;

/**
 * The one place `cycleStartDay ?? 1` is spelled. Every period call reads the
 * start day through this, so "absent means calendar months" is stated once
 * rather than defaulted independently at 26 call sites -- which is the shape
 * 2.4.85 and Phase 2a were both about.
 */
export function cycleStartDayOf(d: { cycleStartDay?: number }): number {
  return d.cycleStartDay ?? CYCLE_START_DAY;
}

/**
 * TODO 171 (A, owner, 2026-12-11): the payday every period function reads, the log when there is one. A copy from before
 * the log (schema 12 or older, not yet migrated) is its one day, as it always was. `cycleStartDayOf` stays the payday in
 * force now, for what says "your payday is the {day}".
 */
export function paydayOf(d: { cycleStartDay?: number; paydayLog?: readonly PaydayEntry[] }): Payday {
  return d.paydayLog?.length ? d.paydayLog : cycleStartDayOf(d);
}

/** TODO 171, A2: a salary that came early, for the period `key` it starts, on local day `day` (YYYY-MM-DD). */
export type SalaryArrival = { key: CycleKey; day: string };

/** A2 (owner, 2026-12-11; widened by the owner on 2026-12-14: "Allow up to 14 days"): a salary up to this many days
 * early counts in the period it starts. */
export const SALARY_EARLY_MAX_DAYS = 14;

/** A2: after payday, the period's early salary is still shown (and can be undone) for this many days. */
export const EARLY_SALARY_SHOWN_AFTER_PAYDAY_DAYS = 7;

/** A2: a YYYY-MM-DD day moved by n calendar days (addDays: no clock change can skip or repeat one). */
const shiftLocalDay = (day: string, n: number): string => addDays(asCalendarDay(day), n);

/**
 * A2: the day period `key`'s salary reaches the balance it's paid into: the day it came early, when that's 1 to
 * SALARY_EARLY_MAX_DAYS days before the period's first day; otherwise the period's first day (payday), as before.
 */
export function salaryDayFor(d: Pick<LocalFinancials, "cycleStartDay" | "paydayLog" | "salaryArrivals">, key: CycleKey): string {
  const payday = isoLocalDay(cycleBounds(key, paydayOf(d)).start);
  const came = d.salaryArrivals?.find((a) => a.key === key)?.day;
  if (!came || came >= payday || came < shiftLocalDay(payday, -SALARY_EARLY_MAX_DAYS)) return payday;
  return came;
}

/** A2: the period that starts next after `day`, and its first day. */
function comingPeriod(d: Pick<LocalFinancials, "cycleStartDay" | "paydayLog">, day: string): { key: CycleKey; payday: string } {
  const key = periodAfter(cycleKeyForISO(day, paydayOf(d)), paydayOf(d));
  return { key, payday: isoLocalDay(cycleBounds(key, paydayOf(d)).start) };
}

/**
 * A2: "My salary came early" on local day `day`: the patch recording it for the period it starts, stamped as its own
 * setting (earlySalary); null when `day` isn't 1 to SALARY_EARLY_MAX_DAYS days before the next payday. A second day for
 * the same period replaces the first.
 */
export function earlySalaryPatch(d: LocalFinancials, day: string, at: string = new Date().toISOString()): Pick<LocalFinancials, "salaryArrivals" | "settingsUpdatedAt"> | null {
  const { key, payday } = comingPeriod(d, day);
  if (day >= payday || day < shiftLocalDay(payday, -SALARY_EARLY_MAX_DAYS)) return null;
  const others = (d.salaryArrivals ?? []).filter((a) => a.key !== key);
  return { salaryArrivals: [...others, { key, day }], ...settingsEdited(d, ["earlySalary"], at) };
}

/**
 * Owner, 2026-12-20 ("Fix 4, then storage"; docs/plans/payday-gaps.md, fix 4): the days Setup's "My salary came early"
 * offers: from SALARY_EARLY_MAX_DAYS days before the next payday to today, while that payday is 1 to
 * SALARY_EARLY_MAX_DAYS days away; null otherwise. The same window as earlySalaryPatch.
 */
export function earlySalaryRange(
  d: Pick<LocalFinancials, "cycleStartDay" | "paydayLog">, now: Date = new Date(),
): { key: CycleKey; payday: string; min: string; max: string } | null {
  const today = isoLocalDay(now);
  const { key, payday } = comingPeriod(d, today);
  const min = shiftLocalDay(payday, -SALARY_EARLY_MAX_DAYS);
  if (today >= payday || today < min) return null;
  return { key, payday, min, max: today };
}

/** A2: "Not early": the period `key`'s early salary taken off, stamped as its own setting (earlySalary). */
export function notEarlyPatch(d: LocalFinancials, key: CycleKey, at: string = new Date().toISOString()): Pick<LocalFinancials, "salaryArrivals" | "settingsUpdatedAt"> {
  return { salaryArrivals: (d.salaryArrivals ?? []).filter((a) => a.key !== key), ...settingsEdited(d, ["earlySalary"], at) };
}

/**
 * A2: the early salary to show (and undo) now: the coming period's, or the current period's during its first
 * EARLY_SALARY_SHOWN_AFTER_PAYDAY_DAYS days. Only one that salaryDayFor counts.
 */
export function earlySalaryFor(d: LocalFinancials, now: Date = new Date()): SalaryArrival | null {
  const today = isoLocalDay(now);
  const current = cycleKeyForISO(today, paydayOf(d));
  const counted = (key: CycleKey) => {
    const a = d.salaryArrivals?.find((x) => x.key === key);
    return a && salaryDayFor(d, key) === a.day ? a : null;
  };
  const next = counted(comingPeriod(d, today).key);
  if (next) return next;
  const start = isoLocalDay(cycleBounds(current, paydayOf(d)).start);
  return today < shiftLocalDay(start, EARLY_SALARY_SHOWN_AFTER_PAYDAY_DAYS) ? counted(current) : null;
}

/** TODO 171: the migration's first entry applies from here, before any data the app can hold: so nothing re-slices. */
export const PAYDAY_LOG_FROM_START = "1970-01" as CycleKey;

/** PR 2: the first period after `cur` that starts after today under `day`: where a new payday applies from. */
function firstPeriodUnder(cur: CycleKey, day: number, now: Date): CycleKey {
  const today = isoLocalDay(now);
  let key = cycleKeyMinus(cur, -1);
  while (isoLocalDay(cycleBounds(key, day).start) <= today) key = cycleKeyMinus(key, -1);
  return key;
}

/**
 * TODO 171, A, PR 2 (owner, 2026-12-11: "the payday applies from the next period; past periods keep their dates"):
 * moving the payday to `day`. It's an entry in the payday log, from the first period that hasn't started under the new
 * day: next month's, or the one after when the new day has already passed this month. So today stays in its period,
 * and only the period before the entry gets shorter or longer. A change still waiting is replaced; changing back to
 * the day in force removes it. An account with no log gets its day as it was, from 1970-01, first. `cycleStartDay`
 * holds the day chosen (Setup's field); the day in force for a period is the log's (paydayOf).
 */
export function changePaydayPatch(
  d: Pick<LocalFinancials, "cycleStartDay" | "paydayLog" | "settingsUpdatedAt" | "periodCloses"> & Partial<Pick<LocalFinancials, "transactions">>, day: number, now: Date = new Date(),
  opts: { thisCycle?: boolean } = {},
): Pick<LocalFinancials, "paydayLog" | "cycleStartDay" | "cycleStartDayChangedAt" | "settingsUpdatedAt"> {
  const at = now.toISOString();
  const log: PaydayEntry[] = logOf(d);
  const cur = currentCycleKey(now, log);
  const atOnce = atOnceLog(d, day, now);
  if (atOnce) return { paydayLog: atOnce, cycleStartDay: day, cycleStartDayChangedAt: at, ...settingsEdited(d, ["payday"], at) };
  const here = opts.thisCycle ? paydayThisCycle(d, day, now) : null;
  if (here && !here.prevClosed) {
    const before = log.filter((e) => e.fromKey < cur);
    const paydayLog: PaydayEntry[] = here.before
      ? [...before, { fromKey: cur, day, before: true }]
      : paydayFor(before, cur) === day ? before : [...before, { fromKey: cur, day }];
    return { paydayLog, cycleStartDay: day, cycleStartDayChangedAt: at, ...settingsEdited(d, ["payday"], at) };
  }
  const kept = log.filter((e) => e.fromKey <= cur);
  const from = firstPeriodUnder(cur, day, now);
  // PR 2 follow-up (owner, 2026-12-14: "Match the plan"): when the new day has already passed this month, the months
  // between start no period (day 0), so the current period runs on to the day before the new payday.
  const skippedMonths: PaydayEntry[] = [];
  for (let key = cycleKeyMinus(cur, -1); key < from; key = cycleKeyMinus(key, -1)) skippedMonths.push({ fromKey: key, day: 0 });
  const plain = paydayFor(kept, from) === day && !skippedMonths.length ? kept : [...kept, ...skippedMonths, { fromKey: from, day }];
  const paydayLog = monthBeforeMove(kept, cur, day, now, plain) ?? plain;
  return { paydayLog, cycleStartDay: day, cycleStartDayChangedAt: at, ...settingsEdited(d, ["payday"], at) };
}

/** Owner, 2026-12-20 (docs/plans/payday-month-before.md): the longest cycle a payday change leaves before PR B's entry is used. */
const PAYDAY_MOVE_MAX_DAYS = 45;
/** The shortest cycle that entry, or From this cycle with it, may leave. */
const PAYDAY_MOVE_MIN_DAYS = 15;
const daysBetween = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / 86_400_000);

/** How many days a cycle runs under `payday`, when that's longer than a payday change should leave it; null otherwise. */
export function longCycleDays(key: CycleKey, payday: Payday): number | null {
  const b = cycleBounds(key, payday);
  const days = daysBetween(b.start, b.end);
  return days > PAYDAY_MOVE_MAX_DAYS ? days : null;
}

/**
 * Owner, 2026-12-20 ("Plan storage change"; docs/plans/payday-month-before.md, PR B): where the plain change leaves the
 * cycle in force longer than PAYDAY_MOVE_MAX_DAYS (the 1st to the 26th on 19 Dec: 1 Dec to 25 Jan), the next cycle
 * starts the month before its key instead, so this one ends the day before the new payday this month (1 Dec to 25
 * Dec). Only when that day is still ahead, this cycle keeps at least PAYDAY_MOVE_MIN_DAYS and today stays in it.
 */
function monthBeforeMove(kept: PaydayEntry[], cur: CycleKey, day: number, now: Date, plain: PaydayEntry[]): PaydayEntry[] | null {
  if (plain === kept) return null;
  const b = cycleBounds(cur, plain);
  if (daysBetween(b.start, b.end) <= PAYDAY_MOVE_MAX_DAYS) return null;
  const tried: PaydayEntry[] = [...kept, { fromKey: cycleKeyMinus(cur, -1), day, before: true }];
  const t = cycleBounds(cur, tried);
  if (isoLocalDay(t.end) <= isoLocalDay(now) || daysBetween(t.start, t.end) < PAYDAY_MOVE_MIN_DAYS || currentCycleKey(now, tried) !== cur) return null;
  return tried;
}

/**
 * Owner, 2026-12-19 ("Apply at once"): with nothing logged before the cycle in force and no close, a new payday still
 * ahead this month starts the cycle in force at once, from its date last month: a new account on payday 1 moving to
 * the 26th on 14 Dec runs 26 Nov to 25 Dec, not 1 Dec to 25 Jan. Nothing logged is before the new start, so no dates
 * anyone has seen move. A day already passed this month goes through paydayThisCycle instead. Returns the cycle's new
 * first and last day; null when it doesn't apply.
 */
export function paydayAtOnce(
  d: Pick<LocalFinancials, "cycleStartDay" | "paydayLog" | "periodCloses"> & Partial<Pick<LocalFinancials, "transactions">>, day: number, now: Date = new Date(),
): { start: string; end: string } | null {
  const log = atOnceLog(d, day, now);
  if (!log) return null;
  const b = cycleBounds(currentCycleKey(now, log), log);
  return { start: isoLocalDay(b.start), end: isoLocalDay(new Date(b.end.getTime() - 1)) };
}

function atOnceLog(
  d: Pick<LocalFinancials, "cycleStartDay" | "paydayLog" | "periodCloses"> & Partial<Pick<LocalFinancials, "transactions">>, day: number, now: Date,
): PaydayEntry[] | null {
  const log = logOf(d);
  const cur = currentCycleKey(now, log);
  if (paydayFor(log, cur) === day || thisCycleTry(d, day, now, false)) return null;
  if ((d.periodCloses ?? []).length > 0) return null;
  const start = isoLocalDay(cycleBounds(cur, log).start);
  if (activeTransactions(d.transactions ?? []).some((t) => t.date.slice(0, 10) < start)) return null;
  const key = cycleKeyMinus(cur, 1);
  const tried = [...log.filter((e) => e.fromKey < key), { fromKey: key, day }];
  const today = isoLocalDay(now);
  if (currentCycleKey(now, tried) !== key || isoLocalDay(cycleBounds(key, tried).start) > today) return null;
  return tried;
}

/** The payday log as stored, or, for an account with none, its day as it was from 1970-01. */
function logOf(d: Pick<LocalFinancials, "cycleStartDay" | "paydayLog">): PaydayEntry[] {
  return d.paydayLog?.length ? [...d.paydayLog] : [{ fromKey: PAYDAY_LOG_FROM_START, day: cycleStartDayOf(d) }];
}

/**
 * Owner, 2026-12-14 ("I was paid on 26 nov not 27 so I want to update the current cycle not the upcoming one"): can
 * `day` start the cycle in force? Yes when, under it, that cycle starts on or before today, after the cycle before's
 * start, and today stays in it; not for the day already in force. The cycle before is the only one whose length
 * changes, so while it's closed (a close pins balances on its old last day) the change is offered as closed, to be
 * reopened first. Returns this cycle's new first and last day; null when it isn't offered.
 */
export function paydayThisCycle(
  d: Pick<LocalFinancials, "cycleStartDay" | "paydayLog" | "periodCloses">, day: number, now: Date = new Date(),
): { start: string; end: string; prevKey: CycleKey; prevClosed: boolean; before?: true } | null {
  return thisCycleTry(d, day, now, true);
}

/**
 * paydayThisCycle. Owner, 2026-12-20 (docs/plans/payday-month-before.md, PR B): where the new day hasn't come yet this
 * month (the 1st to the 26th on 19 Dec), it can start this cycle on that day last month, with an entry that has
 * `before`, so the cycle before keeps at least PAYDAY_MOVE_MIN_DAYS. `withBefore` false keeps to plain entries.
 */
function thisCycleTry(
  d: Pick<LocalFinancials, "cycleStartDay" | "paydayLog" | "periodCloses">, day: number, now: Date, withBefore: boolean,
): { start: string; end: string; prevKey: CycleKey; prevClosed: boolean; before?: true } | null {
  const log = logOf(d);
  const cur = currentCycleKey(now, log);
  if (paydayFor(log, cur) === day) return null;
  const before = log.filter((e) => e.fromKey < cur);
  const prevKey = periodBefore(cur, log);
  const prevStart = cycleBounds(prevKey, log).start;
  const today = isoLocalDay(now);
  const fits = (tried: PaydayEntry[]) => {
    const b = cycleBounds(cur, tried);
    return isoLocalDay(b.start) <= today && b.start > prevStart && currentCycleKey(now, tried) === cur ? b : null;
  };
  const prevClosed = (d.periodCloses ?? []).some((c) => c.cycleKey === prevKey && !c.reopenedAt);
  const plain = fits([...before, { fromKey: cur, day }]);
  if (plain) return { start: isoLocalDay(plain.start), end: isoLocalDay(new Date(plain.end.getTime() - 1)), prevKey, prevClosed };
  if (!withBefore) return null;
  const b = fits([...before, { fromKey: cur, day, before: true }]);
  if (!b || daysBetween(prevStart, b.start) < PAYDAY_MOVE_MIN_DAYS) return null;
  return { start: isoLocalDay(b.start), end: isoLocalDay(new Date(b.end.getTime() - 1)), prevKey, prevClosed, before: true };
}

/**
 * Owner, 2026-12-20 (PR B): how many entries already logged change cycle under `tried`: into `key`, or into `prevKey`,
 * the cycle before it. Deleted entries don't count.
 */
export function paydayMoves(
  d: Pick<LocalFinancials, "cycleStartDay" | "paydayLog"> & Partial<Pick<LocalFinancials, "transactions">>, tried: readonly PaydayEntry[], key: CycleKey, prevKey: CycleKey,
): { intoThis: number; intoBefore: number } {
  const log = logOf(d);
  let intoThis = 0, intoBefore = 0;
  for (const t of activeTransactions(d.transactions ?? [])) {
    const iso = t.date.slice(0, 10);
    const was = cycleKeyForISO(iso, log), becomes = cycleKeyForISO(iso, tried);
    if (was === becomes) continue;
    if (becomes === key) intoThis++;
    else if (becomes === prevKey) intoBefore++;
  }
  return { intoThis, intoBefore };
}

/**
 * Owner, 2026-12-17 ("I want each month to have a payday and the cycle begin the payday"; "By default it's last month
 * but the user can update it"): "I got paid today" makes the day picked (today by default; up to 14 days back since
 * 2026-12-20, paidDayRange) the payday of the cycle it starts (paidKey). Null outside paidDayRange, so on the day a
 * cycle starts.
 * `prevClosed`: the cycle before it, which gets shorter or longer, is closed, so nothing is saved.
 */
export function paidToday(
  d: Pick<LocalFinancials, "cycleStartDay" | "paydayLog" | "periodCloses">, now: Date = new Date(), day: string = isoLocalDay(now),
): { key: CycleKey; start: string; end: string; prevKey: CycleKey; prevClosed: boolean } | null {
  const log = logOf(d);
  const range = paidDayRange(d, now);
  if (day < range.min || day > range.max) return null;
  const key = paidKey(log, day);
  const tried = paidTodayLog(log, key, day);
  const b = cycleBounds(key, tried);
  const prevKey = periodBefore(key, tried);
  if (isoLocalDay(b.start) !== day || cycleBounds(prevKey, tried).start >= b.start || currentCycleKey(now, tried) !== key) return null;
  const prevClosed = (d.periodCloses ?? []).some((c) => c.cycleKey === prevKey && !c.reopenedAt);
  return { key, start: day, end: isoLocalDay(new Date(b.end.getTime() - 1)), prevKey, prevClosed };
}

/**
 * Owner, 2026-12-20 (docs/plans/payday-gaps.md, fix 2): the days "I got paid today" can take. From the day after the
 * cycle in force starts, and at most SALARY_EARLY_MAX_DAYS back, to today. Empty (min after max) on the day a cycle
 * starts.
 */
export function paidDayRange(d: Pick<LocalFinancials, "cycleStartDay" | "paydayLog">, now: Date = new Date()): { min: string; max: string } {
  const log = logOf(d);
  const today = isoLocalDay(now);
  const start = cycleBounds(currentCycleKey(now, log), log).start;
  const afterStart = isoLocalDay(new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1));
  const back = isoLocalDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - SALARY_EARLY_MAX_DAYS));
  return { min: afterStart > back ? afterStart : back, max: today };
}

/**
 * The cycle a salary on `day` (YYYY-MM-DD) starts: the one keyed by its month, or, where the log's cycles start the
 * month before their key (PR B), the next month's. The next month's too when `day` is nearer to its payday than to this
 * month's (docs/plans/four-from-the-list.md, 6): with payday the 5th, a salary on 28 Dec is January's, early, and not
 * December's, 23 days late.
 */
function paidKey(log: PaydayEntry[], day: string): CycleKey {
  const month = day.slice(0, 7) as CycleKey;
  const next = cycleKeyMinus(month, -1);
  if (startsBefore(log, next)) return next;
  if (paydayFor(log, month) < 1 || paydayFor(log, next) < 1) return month; // a month that starts no period
  const [y, m, n] = day.split("-").map(Number);
  const paid = new Date(y, m - 1, n);
  return daysBetween(paid, cycleBounds(next, log).start) < daysBetween(cycleBounds(month, log).start, paid) ? next : month;
}

/**
 * The log with cycle `key` starting on `day` (YYYY-MM-DD): earlier entries kept, later ones (a change still waiting)
 * dropped. The entry has `before` when `day` is in the month before `key`.
 */
function paidTodayLog(log: PaydayEntry[], key: CycleKey, day: string): PaydayEntry[] {
  const before = log.filter((e) => e.fromKey < key);
  const n = Number(day.slice(8, 10));
  const early = day.slice(0, 7) !== key;
  if (paydayFor(before, key) === n && startsBefore(before, key) === early) return before;
  return [...before, early ? { fromKey: key, day: n, before: true } : { fromKey: key, day: n }];
}

/**
 * Owner, 2026-12-20 ("Build, one-off first"; docs/plans/payday-gaps.md, fix 1): "I got paid today" as a one-off. The
 * day picked starts a cycle as with paidToday, and next month goes back to the usual payday (usualPayday): on 15 Dec with
 * payday the 26th, this cycle runs 15 Dec to 25 Jan and the next from 26 Jan. Returns that day and this cycle's last
 * day; null where paidToday offers nothing.
 */
export function paidTodayOneOff(
  d: Pick<LocalFinancials, "cycleStartDay" | "paydayLog" | "periodCloses">, now: Date = new Date(), day: string = isoLocalDay(now),
): { usual: number; end: string } | null {
  const here = paidToday(d, now, day);
  if (!here) return null;
  const log = oneOffLog(logOf(d), here.key, day, now);
  const b = cycleBounds(here.key, log);
  return { usual: usualPayday(logOf(d), now).day, end: isoLocalDay(new Date(b.end.getTime() - 1)) };
}

/**
 * The payday a one-off goes back to: the one in force now, unless the cycle in force was given a first day of its own
 * and later cycles have another ("I got paid today", then back to the usual day). Then it's the later one, or a second
 * one-off would take the first one's day for the usual payday.
 */
function usualPayday(log: PaydayEntry[], now: Date): { day: number; before: boolean } {
  const cur = currentCycleKey(now, log);
  const later = log.some((e) => e.fromKey === cur)
    ? log.filter((e) => e.fromKey > cur && e.day > 0).sort((a, b) => a.fromKey.localeCompare(b.fromKey))[0] : undefined;
  return later ? { day: later.day, before: later.before === true } : { day: paydayFor(log, cur), before: startsBefore(log, cur) };
}

/** paidTodayLog, then next month back at the usual payday, starting in the month it does. */
function oneOffLog(log: PaydayEntry[], key: CycleKey, day: string, now: Date): PaydayEntry[] {
  const base = paidTodayLog(log, key, day);
  const next = cycleKeyMinus(key, -1);
  const { day: usual, before: early } = usualPayday(log, now);
  if (paydayFor(base, next) === usual && startsBefore(base, next) === early) return base;
  return [...base, early ? { fromKey: next, day: usual, before: true } : { fromKey: next, day: usual }];
}

/**
 * Owner, 2026-12-20 (fix 2): how many entries already logged change cycle when a cycle starts on `day`: into the new
 * cycle (a day picked before today), or into the cycle before (a late salary).
 */
export function paidDayMoves(
  d: Pick<LocalFinancials, "cycleStartDay" | "paydayLog" | "periodCloses"> & Partial<Pick<LocalFinancials, "transactions">>, now: Date = new Date(), day: string = isoLocalDay(now),
): { intoThis: number; intoBefore: number } {
  const here = paidToday(d, now, day);
  if (!here) return { intoThis: 0, intoBefore: 0 };
  return paydayMoves(d, paidTodayLog(logOf(d), here.key, day), here.key, here.prevKey);
}

/**
 * The save for "I got paid today" on `opts.day` (today by default), or null where `paidToday` offers none or the cycle
 * before is closed. With `oneOff`, next month goes back to the usual payday and Setup's field shows it.
 */
export function paidTodayPatch(
  d: Pick<LocalFinancials, "cycleStartDay" | "paydayLog" | "settingsUpdatedAt" | "periodCloses">, now: Date = new Date(),
  opts: { oneOff?: boolean; day?: string } = {},
): Pick<LocalFinancials, "paydayLog" | "cycleStartDay" | "cycleStartDayChangedAt" | "settingsUpdatedAt"> | null {
  const picked = opts.day ?? isoLocalDay(now);
  const here = paidToday(d, now, picked);
  if (!here || here.prevClosed) return null;
  const at = now.toISOString();
  const log = logOf(d);
  if (opts.oneOff) {
    return { paydayLog: oneOffLog(log, here.key, picked, now), cycleStartDay: usualPayday(log, now).day, cycleStartDayChangedAt: at, ...settingsEdited(d, ["payday"], at) };
  }
  return { paydayLog: paidTodayLog(log, here.key, picked), cycleStartDay: Number(picked.slice(8, 10)), cycleStartDayChangedAt: at, ...settingsEdited(d, ["payday"], at) };
}

/**
 * Owner, 2026-12-21 ("Plan it", then "Can you work on all"; docs/plans/payday-last-cycle.md): the days Setup's "Change
 * when your last cycle started" offers. Up to SALARY_EARLY_MAX_DAYS either way from the last cycle's first day, within
 * the month of its key or the month before (where a log entry can start it), and so that it and the cycle before keep
 * at least PAYDAY_MOVE_MIN_DAYS. `closedKey`: the last cycle or the one before is closed, so nothing moves. Null when
 * no other day fits.
 */
export function lastCycleRange(
  d: Pick<LocalFinancials, "cycleStartDay" | "paydayLog" | "periodCloses">, now: Date = new Date(),
): { key: CycleKey; prevKey: CycleKey; start: string; min: string; max: string; closedKey: CycleKey | null } | null {
  const log = logOf(d);
  const cur = currentCycleKey(now, log);
  const key = periodBefore(cur, log);
  const prevKey = periodBefore(key, log);
  const start = isoLocalDay(cycleBounds(key, log).start);
  const curStart = isoLocalDay(cycleBounds(cur, log).start);
  const prevStart = isoLocalDay(cycleBounds(prevKey, log).start);
  const [y, m] = key.split("-").map(Number);
  const monthBefore = isoLocalDay(new Date(y, m - 2, 1));
  const monthEnd = isoLocalDay(new Date(y, m, 0));
  const latest = (...days: string[]) => days.reduce((a, b) => (a > b ? a : b));
  const earliest = (...days: string[]) => days.reduce((a, b) => (a < b ? a : b));
  const min = latest(shiftLocalDay(start, -SALARY_EARLY_MAX_DAYS), shiftLocalDay(prevStart, PAYDAY_MOVE_MIN_DAYS), monthBefore);
  const max = earliest(shiftLocalDay(start, SALARY_EARLY_MAX_DAYS), shiftLocalDay(curStart, -PAYDAY_MOVE_MIN_DAYS), monthEnd);
  if (min > max || (min === start && max === start)) return null;
  const closes = (d.periodCloses ?? []).filter((c) => !c.reopenedAt);
  const closedKey = [key, prevKey].find((x) => closes.some((c) => c.cycleKey === x)) ?? null;
  return { key, prevKey, start, min, max, closedKey };
}

/**
 * The payday log with the last cycle starting on `day` (YYYY-MM-DD): one entry for its key, with `before` when `day`
 * is in the month before. The cycle you're in gets an entry of its own when it took its day from an earlier one, so
 * its dates don't move. Null outside lastCycleRange, on the day it starts now, or while a cycle that moves is closed.
 */
export function lastCycleLog(
  d: Pick<LocalFinancials, "cycleStartDay" | "paydayLog" | "periodCloses">, day: string, now: Date = new Date(),
): PaydayEntry[] | null {
  const r = lastCycleRange(d, now);
  if (!r || r.closedKey || day === r.start || day < r.min || day > r.max) return null;
  const log = logOf(d);
  const cur = currentCycleKey(now, log);
  const n = Number(day.slice(8, 10));
  const entry: PaydayEntry = day.slice(0, 7) < r.key ? { fromKey: r.key, day: n, before: true } : { fromKey: r.key, day: n };
  const pin: PaydayEntry[] = log.some((e) => e.fromKey === cur) ? []
    : [startsBefore(log, cur) ? { fromKey: cur, day: paydayFor(log, cur), before: true } : { fromKey: cur, day: paydayFor(log, cur) }];
  const tried = [...log.filter((e) => e.fromKey !== r.key), entry, ...pin].sort((a, b) => a.fromKey.localeCompare(b.fromKey));
  const was = cycleBounds(cur, log), after = cycleBounds(cur, tried);
  if (isoLocalDay(cycleBounds(r.key, tried).start) !== day || after.start.getTime() !== was.start.getTime() || after.end.getTime() !== was.end.getTime()) return null;
  if (currentCycleKey(now, tried) !== cur || periodBefore(r.key, tried) !== r.prevKey) return null;
  return tried;
}

/** The save for "Change when your last cycle started", or null where lastCycleLog gives none. Setup's payday field keeps its day. */
export function lastCyclePatch(
  d: Pick<LocalFinancials, "cycleStartDay" | "paydayLog" | "settingsUpdatedAt" | "periodCloses">, day: string, now: Date = new Date(),
): Pick<LocalFinancials, "paydayLog" | "settingsUpdatedAt"> | null {
  const paydayLog = lastCycleLog(d, day, now);
  if (!paydayLog) return null;
  const at = now.toISOString();
  return { paydayLog, ...settingsEdited(d, ["payday"], at) };
}

/**
 * docs/plans/four-from-the-list.md, 4: the cycle an early salary is for, started on the day it came. Only that cycle's
 * first day moves: the one before ends the day before, and the cycles after keep their dates, a change still waiting
 * included. `prevClosed`: the cycle before is closed, so nothing is saved. Null with no early salary counted now
 * (earlySalaryFor), and at calendar months, which have no payday to move.
 */
export function earlySalaryCycle(
  d: LocalFinancials, now: Date = new Date(),
): { key: CycleKey; day: string; prevKey: CycleKey; prevClosed: boolean; log: PaydayEntry[] } | null {
  const early = earlySalaryFor(d, now);
  const today = isoLocalDay(now);
  if (!early || early.day > today) return null;
  const { key, day } = early;
  const log = logOf(d);
  if (paydayFor(log, key) <= 1) return null;
  const entry = (fromKey: CycleKey, n: number, before: boolean): PaydayEntry => (before ? { fromKey, day: n, before: true } : { fromKey, day: n });
  const next = cycleKeyMinus(key, -1);
  const usual = log.some((e) => e.fromKey === next) ? [] : [entry(next, paydayFor(log, next), startsBefore(log, next))];
  const tried = [...log.filter((e) => e.fromKey !== key), entry(key, Number(day.slice(8, 10)), day.slice(0, 7) < key), ...usual]
    .sort((a, b) => a.fromKey.localeCompare(b.fromKey));
  const prevKey = periodBefore(key, tried);
  const start = cycleBounds(key, tried).start;
  if (isoLocalDay(start) !== day || cycleBounds(prevKey, tried).start >= start || currentCycleKey(now, tried) !== key) return null;
  const prevClosed = (d.periodCloses ?? []).some((c) => c.cycleKey === prevKey && !c.reopenedAt);
  return { key, day, prevKey, prevClosed, log: tried };
}

/** The save for earlySalaryCycle: the day becomes that cycle's payday, so it's no longer early. Setup's payday field keeps its day. */
export function earlySalaryCyclePatch(
  d: LocalFinancials, now: Date = new Date(),
): Pick<LocalFinancials, "paydayLog" | "cycleStartDayChangedAt" | "salaryArrivals" | "settingsUpdatedAt"> | null {
  const c = earlySalaryCycle(d, now);
  if (!c || c.prevClosed) return null;
  const at = now.toISOString();
  return {
    paydayLog: c.log, cycleStartDayChangedAt: at, salaryArrivals: (d.salaryArrivals ?? []).filter((a) => a.key !== c.key),
    ...settingsEdited(d, ["payday", "earlySalary"], at),
  };
}

/** PR 2: a payday change still waiting to apply: the new day, the day its first period starts, and the day until then. */
export function pendingPayday(
  d: Pick<LocalFinancials, "cycleStartDay" | "paydayLog">, now: Date = new Date(),
): { day: number; from: string; was: number } | null {
  const log = d.paydayLog;
  if (!log?.length) return null;
  const cur = currentCycleKey(now, log);
  const next = log.filter((e) => e.fromKey > cur && e.day > 0).sort((a, b) => a.fromKey.localeCompare(b.fromKey))[0];
  return next ? { day: next.day, from: isoLocalDay(cycleBounds(next.fromKey, log).start), was: paydayFor(log, cur) } : null;
}

/**
 * docs/plans/four-from-the-list.md, 3: the day of a payday change still waiting, when it can start the cycle you're in
 * instead (paydayThisCycle); null otherwise. Null too when this cycle's own first day was picked ("I got paid today",
 * then back to the usual day): starting it here would undo that day.
 */
export function waitingPaydayHere(
  d: Pick<LocalFinancials, "cycleStartDay" | "paydayLog" | "periodCloses"> & Partial<Pick<LocalFinancials, "transactions">>, now: Date = new Date(),
): number | null {
  const waiting = pendingPayday(d, now);
  if (!waiting) return null;
  const log = logOf(d);
  const cur = currentCycleKey(now, log);
  if (log.some((e) => e.fromKey === cur)) return null;
  return paydayThisCycle(d, waiting.day, now) && !paydayAtOnce(d, waiting.day, now) ? waiting.day : null;
}

/**
 * PR 2: the last instant of a close's own stored range (its rangeEnd's last moment, local), the instant a close pins a
 * balance to. Read from the record, not again from its key and day: a period that ended early or late under a payday
 * change keeps its real end. For any other close it's the instant cycleCloseInstant gave, which is also the fallback
 * for a record whose rangeEnd isn't a plain day (never written so; it must not throw in an undo during sync).
 */
export function closeEndInstant(close: Pick<PeriodClose, "rangeEnd" | "cycleKey" | "startDayAtClose">): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(close.rangeEnd ?? "")) return cycleCloseInstant(close.cycleKey, close.startDayAtClose);
  const [y, m, day] = addDays(asCalendarDay(close.rangeEnd), 1).split("-").map(Number);
  return new Date(new Date(y, m - 1, day).getTime() - 1).toISOString();
}

export function moneyMaxFor(currency: string | undefined, lbpRate: number, rates?: LocalFinancials["rates"]): number {
  // 9-N phase 3: $100,000,000 in the currency's own units, at its live rate. USD and LBP exactly as before; a
  // currency with no rate (or `rates` not passed) keeps the dollar figure, never LBP's.
  if (currency === "LBP") return MONEY_MAX_USD * rateOrDefault(lbpRate);
  if (!currency || currency === "USD") return MONEY_MAX_USD;
  return MONEY_MAX_USD * (liveRateFor({ rates }, currency) ?? 1);
}

export const DEFAULT_DATA: LocalFinancials = {
  schemaVersion: CURRENT_SCHEMA_VERSION,
  userName: "You",
  income: 0,
  lbpRate: DEFAULT_LBP_RATE,
  emergencyFundTargetMonths: 6,
  emergencyFundBalance: 0,
  emergencyFundOpeningBalance: 0,
  transactions: [],
  goals: [],
  debts: [],
  recurring: [],
  cards: [],
  assets: [],
  trackedBalances: [],
  customCategories: [],
  categoryRules: [],
  wishlist: [],
  netWorthHistory: [],
  incomeHistory: [],
  lbpRateHistory: [],
  budgetRuleHistory: [],
  // Present and empty, like every other collection here, so
  // migrateFinancials(undefined) still deep-equals DEFAULT_DATA. Caught by
  // that existing test rather than by design -- worth the line.
  periodCloses: [],
  budgetRule: "50-30-20",
  // Phase 9-N, phase 1: the same list and rates a migrated account gets.
  currencies: defaultCurrencies(),
  rates: { LBP: { live: DEFAULT_LBP_RATE, log: [], history: [] } },
};

/**
 * Ordered migration steps, each moving data from exactly `fromVersion` to
 * `fromVersion + 1`. migrateFinancials walks this in a single pass,
 * advancing one step whenever the data's current version exactly matches
 * a step's fromVersion -- which means the array must be a CONTIGUOUS chain
 * with no gaps, or a record several versions behind silently stops partway
 * through and gets stamped current anyway (see the 0->1 entry below).
 *
 * The 0->1 entry exists purely to close that gap. Phase 1.1 shipped with
 * this table empty -- harmless at the time, since CURRENT_SCHEMA_VERSION
 * was 1 and a v0 record just fell through to the unconditional final stamp
 * with nothing to apply. The gap became load-bearing the moment a real
 * fromVersion:1 step was going to be added for Phase 1.2's currency/rate
 * transform: every real account in production is v0 (no schemaVersion
 * field at all), so without this bridge, EVERY one of them would match
 * neither the (absent) v0 step nor the v1 step, fall through untouched,
 * and get silently stamped to the current version anyway -- the version
 * marker lying about a transform that never ran, permanently, with no
 * self-healing path once loadData's write-back (also Phase 1.2) persists
 * that wrong stamp to disk. Closing it now, on its own, independent of
 * Phase 1.2 itself, since it's a real defect in already-merged, already-
 * deployed code -- not something to leave latent until the next version
 * bump trips over it.
 */
/**
 * v1 -> v2 (Phase 1.2): currency + rate on every monetary record.
 * "App behaves identically, model is richer" (docs/ROADMAP.md) -- this
 * only adds and backfills fields; nothing anywhere reads them yet, so
 * this transform cannot change a single displayed number.
 *
 * Goals/debts had no currency at all before v2 -- every one that predates
 * this defaults to "USD" (every goal/debt this app has ever supported was
 * implicitly USD; the migration is additive, not interpretive, per the
 * roadmap's explicit instruction). Records that already have a value
 * (idempotency, or -- once 1.4 ships -- a genuinely non-USD goal/debt)
 * pass through via `??`, never overwritten.
 *
 * LBP-currency transactions/wishlist items/tracked balances/assets get
 * lbpRateAtEntry backfilled from the exact rate the app already,
 * effectively, uses for that record today -- valueForMonth over
 * lbpRateHistory, anchored on the record's own date, falling back to the
 * live lbpRate exactly like every existing call site does. This is
 * provably value-neutral: it captures what toUSDForMonth would already
 * compute, not a new number. Untouched if already present (idempotent),
 * and skipped entirely for USD records (rate-free by definition).
 *
 * Recurring items are deliberately excluded -- see StoredRecurring's own
 * lbpRateAtEntry comment for why a template shouldn't get one at all.
 */
function addCurrencyAndRate(d: LocalFinancials): LocalFinancials {
  const rateForDate = (dateOrIso: string) => valueForMonth(d.lbpRateHistory, cycleKeyForISO(dateOrIso, CYCLE_START_DAY), d.lbpRate);
  return {
    ...d,
    schemaVersion: 2,
    goals: d.goals.map((g) => ({ ...g, currency: (g as Partial<StoredGoal>).currency ?? "USD" })),
    debts: d.debts.map((deb) => ({ ...deb, currency: (deb as Partial<StoredDebt>).currency ?? "USD" })),
    transactions: d.transactions.map((t) =>
      t.currency === "LBP" && t.lbpRateAtEntry == null ? { ...t, lbpRateAtEntry: rateForDate(t.date) } : t,
    ),
    wishlist: (d.wishlist ?? []).map((w) =>
      w.currency === "LBP" && w.lbpRateAtEntry == null ? { ...w, lbpRateAtEntry: rateForDate(w.createdAt) } : w,
    ),
    trackedBalances: d.trackedBalances.map((tb) =>
      tb.currency === "LBP" && tb.lbpRateAtEntry == null ? { ...tb, lbpRateAtEntry: rateForDate(tb.startingDate) } : tb,
    ),
    assets: d.assets.map((a) =>
      a.currency === "LBP" && a.lbpRateAtEntry == null ? { ...a, lbpRateAtEntry: rateForDate(a.createdAt) } : a,
    ),
  };
}

/**
 * v2 -> v3 (Phase 2.5, sub-phase 2.5.1 -- data model only, nothing reads
 * this yet). Stamps every EXISTING recurring item with confirmCutoverDate
 * = today (the device's own migration moment) -- grandfathering every
 * cycle due before today as settled, matching this migration's own
 * "app behaves identically, model is richer" bar. A recurring item added
 * AFTER this migration has already run (on an already-v3 account) never
 * gets this field at all, by construction -- addRecurring's own creation
 * path doesn't set it, only this migration does, and this migration only
 * ever runs once per record's lifetime (the non-clobber check below).
 * Nothing downstream reads confirmCutoverDate yet -- see StoredRecurring's
 * own doc comment for what it means once 2.5.3 does.
 *
 * Non-clobbering, same idiom as addCurrencyAndRate above: a record that
 * already has confirmCutoverDate (a second migration pass, or a device
 * that already migrated) passes through untouched, so re-running this is
 * a no-op -- required for double-migration idempotency.
 */
function addRecurringConfirmModel(d: LocalFinancials): LocalFinancials {
  const today = todayISO();
  return {
    ...d,
    schemaVersion: 3,
    recurring: d.recurring.map((r) => r.confirmCutoverDate ? r : { ...r, confirmCutoverDate: today }),
  };
}

/**
 * v3 -> v4 (Phase 2.6.1 -- data model only, nothing reads these yet).
 * Snapshots the current emergencyFundBalance and each debt's current
 * balance into new opening-balance fields -- the real starting point
 * sub-phase 2.6.2's derivation functions (derivedEfBalance/
 * derivedDebtBalance) will build from. Non-clobbering, same idiom as every
 * migration step above: a record that already has
 * emergencyFundOpeningBalance/a debt's openingBalance (a second migration
 * pass, or a device that already migrated) passes through untouched.
 *
 * StoredTransaction's new createdAt/deletedAt/debtId/efAmount fields need
 * NO migration action at all -- unlike an opening balance, there's no
 * historical value to snapshot for them (the app has never tracked which
 * past transaction represented a debt payment or an EF movement), so they
 * simply stay absent on every pre-existing transaction, exactly like
 * cycleDate stayed absent on transactions confirmed before IT existed.
 * They're set going forward by the transaction-creation paths 2.6.3 added
 * (the emergency-fund fields, debt payments, Setup's fund correction).
 */
function addLedgerDerivedFields(d: LocalFinancials): LocalFinancials {
  return {
    ...d,
    schemaVersion: 4,
    emergencyFundOpeningBalance: d.emergencyFundOpeningBalance ?? d.emergencyFundBalance,
    debts: d.debts.map((deb) => ({ ...deb, openingBalance: deb.openingBalance ?? deb.balance })),
  };
}

/**
 * v4 -> v5. Adds the (empty) period-close record.
 *
 * Deliberately NON-CLOBBERING via `?? []` rather than an unconditional
 * assignment: a device that migrates a second time, or one that pulls a
 * snapshot already carrying closes, must not have them erased. Same idiom
 * addRecurringConfirmModel uses for confirmCutoverDate.
 *
 * Nothing else moves. The array is empty on every existing account, so this
 * is a schema bump with no behavioural surface at all -- which is what the
 * zero-diff gate asserts.
 */
function addPeriodCloseRecord(d: LocalFinancials): LocalFinancials {
  return { ...d, schemaVersion: 5, periodCloses: d.periodCloses ?? [] };
}
/**
 * v5 -> v6 (SYNC-1 step 2, 2026-10-06). Gives every wishlist item an edit
 * time from what it already knows (when it was marked bought, else when it
 * was added), so a merge can order two devices' copies. Non-clobbering: an
 * item that has one keeps it. Categories and rules carry no instant to
 * derive from; theirs stays absent, which a merge reads as "older than any
 * edit". Everything else v6 adds (deletedKeys, supersededAt) is absent until
 * first used.
 */
function addMergeStamps(d: LocalFinancials): LocalFinancials {
  return {
    ...d,
    schemaVersion: 6,
    wishlist: (d.wishlist ?? []).map((w) => (w.updatedAt ? w : { ...w, updatedAt: w.boughtAt ?? w.createdAt })),
  };
}
/**
 * v6 -> v7 (plan H 5a, owner-approved, session 5). Goal progress becomes
 * computed: openingAmount + the goal's live contributions. Each goal's
 * openingAmount = its stored currentAmount minus its LIVE contributions, so
 * progress equals the stored total on the day of the upgrade -- nothing
 * jumps. (A deleted contribution never reduced the stored total, so it stays
 * folded into the opening amount.) A contribution in another currency with
 * no stored rate gets its converted amount frozen (goalAmount), at its own
 * cycle's rate, so a later rate change can't move it. Non-clobbering: a goal
 * that already has an openingAmount keeps it. A negative result is kept,
 * never corrected (negativeGoalOpenings lists it for the owner).
 */
function addGoalOpenings(d: LocalFinancials): LocalFinancials {
  const frozen = (d.transactions ?? []).map((t) => {
    if (!t.goalId || t.goalAmount != null) return t;
    const g = (d.goals ?? []).find((x) => x.id === t.goalId);
    if (!g || t.currency === g.currency || t.lbpRateAtEntry || t.amount === null) return t; // TODO 152, PR B: nothing frozen from a missing amount
    const rate = rateForMonth(d.lbpRateHistory, cycleKeyForISO(t.date, cycleStartDayOf(d)), d.lbpRate);
    return { ...t, goalAmount: roundMoney(g.currency === "LBP" ? t.amount * rate : t.amount / rate) };
  });
  const withFrozen = { ...d, transactions: frozen } as LocalFinancials;
  return {
    ...withFrozen,
    schemaVersion: 7,
    // TODO 152: a goal whose stored total is missing gets no opening made up for it.
    goals: (d.goals ?? []).map((g) => (g.openingAmount != null || g.currentAmount === null ? g : { ...g, openingAmount: roundMoney(g.currentAmount - goalContributions(g, withFrozen)) })),
  };
}
/**
 * v7 -> v8 (foreign cash, model 2; owner, session 18: convert whatever slice 1
 * rows a copy holds). Slice 1 kept euros in a pocket at cost: an exchange was
 * two TRANSFER rows (the source leg on its pool, and a pocket leg with
 * `fx.kind: "in"` and no pool) and a spend was a USD row at its frozen cost
 * (`fx.kind: "spend"`). Model 2 counts an exchange as spending when it
 * happens, and keeps euros on a sheet:
 *   - a pair becomes ONE exchange row in the source leg's place (its id;
 *     Wants; |paid|; category Travel unless it had one; the pocket leg's euros
 *     on `fx`; no link; the trip from either leg). The pocket leg goes;
 *   - a pocket leg with no source leg becomes an exchange row with no pool;
 *   - a pocket spend becomes a sheet entry with the same id (its USD row
 *     goes: the exchange counts instead). A deleted one is dropped;
 *   - deletion state carries over (a deleted pair is one deleted row);
 *     purged rows hold no `fx` and, like every other row, are untouched.
 * No pool's balance moves (a -X TRANSFER and a +X WANTS change it alike) and
 * no close record is touched. Deterministic: no clock, no new ids, so two
 * devices converting the same copy agree. Non-clobbering: rows already in
 * the new shape are left alone.
 */
function convertForeignCash(d: LocalFinancials): LocalFinancials {
  type Legacy = Omit<StoredTransaction, "fx"> & { fx?: { code: string; amount: number; kind: string; costPerUnitUSD?: number } };
  const rows = (d.transactions ?? []) as unknown as Legacy[];
  if (!rows.some((t) => t.fx?.kind === "in" || t.fx?.kind === "spend")) return { ...d, schemaVersion: 8 };
  const legFor = new Map<string, Legacy>(); // source leg id -> its pocket leg
  const folded = new Set<string>();         // pocket legs folded into their source leg
  for (const leg of rows.filter((t) => t.fx?.kind === "in")) {
    const source = leg.linkedPaymentId ? rows.find((o) => o.id !== leg.id && o.linkedPaymentId === leg.linkedPaymentId && !o.fx) : undefined;
    if (source && !legFor.has(source.id)) { legFor.set(source.id, leg); folded.add(leg.id); }
  }
  const toExchange = (source: Legacy, leg: Legacy): StoredTransaction => {
    const { linkedPaymentId: _link, fx: _fx, tripId: _trip, ...rest } = source;
    const tripId = source.tripId ?? leg.tripId;
    return {
      // TODO 152, PR B: a missing amount stays missing (Math.abs(null) is 0).
      ...rest, amount: source.amount === null ? null : Math.abs(source.amount), bucket: "WANTS", category: source.category ?? "travel",
      fx: { code: leg.fx!.code, amount: leg.fx!.amount, kind: "exchange" },
      ...(tripId ? { tripId } : {}),
    };
  };
  const transactions: StoredTransaction[] = [];
  const entries: StoredForeignEntry[] = [];
  for (const t of rows) {
    if (folded.has(t.id)) continue;
    const leg = legFor.get(t.id);
    if (leg) { transactions.push(toExchange(t, leg)); continue; }
    if (t.fx?.kind === "in") { transactions.push(toExchange(t, t)); continue; }
    if (t.fx?.kind === "spend") {
      if (t.deletedAt == null && t.purgedAt == null) {
        const createdAt = t.createdAt ?? `${t.date}T00:00:00.000Z`;
        entries.push({
          id: t.id, kind: "spend", code: t.fx.code, amount: t.fx.amount, date: t.date, description: t.description,
          ...(t.category ? { category: t.category } : {}), ...(t.tripId ? { tripId: t.tripId } : {}),
          createdAt, updatedAt: t.updatedAt ?? createdAt,
        });
      }
      continue;
    }
    transactions.push(t as StoredTransaction);
  }
  return {
    ...d, schemaVersion: 8, transactions,
    ...(entries.length || d.foreignEntries ? { foreignEntries: [...(d.foreignEntries ?? []), ...entries] } : {}),
  };
}
/**
 * Plan J, v8 → v9 (session 22; merged in session 23, bafa688): the rate log, from the cycle history. Each cycle's entry becomes
 * `{ from: that cycle's first day, value }`, under the payday at migration (2.4.102: a cycle written under
 * an earlier payday is read under this one, as the history already is). A copy that has a log keeps it.
 * Additive: the history stays, so a price read before the log's first day is exactly today's.
 */
function addRateLog(d: LocalFinancials): LocalFinancials {
  // No history, no log: the same as a new account (recordRateEdit records the rate in effect on the first edit).
  if (d.lbpRateLog || !d.lbpRateHistory?.length) return { ...d, schemaVersion: 9 };
  const startDay = cycleStartDayOf(d);
  const lbpRateLog = [...(d.lbpRateHistory ?? [])].sort((a, b) => a.ym.localeCompare(b.ym)).map((h) => ({ from: isoLocalDay(cycleBounds(h.ym, startDay).start), value: h.value }));
  return { ...d, schemaVersion: 9, lbpRateLog };
}

/**
 * DI-01, v9 -> v10 (owner, session 30): the stored "paid off" flag migrated away. Paid off is
 * now the balance at zero, dated by the payment that reached it (debtPayoff). The flag's
 * instant is kept, as paidOffBeforeLedger, only where it's the sole record: a debt whose
 * opening balance is already zero (the v3 -> v4 step set it from a stored balance of 0), so no
 * payment in the ledger can date the payoff. Everywhere else it's dropped: the ledger dates the
 * payoff, or the flag was the defect (a debt owed again). Nothing else changes.
 */
function movePaidOffFlag(d: LocalFinancials): LocalFinancials {
  const debts = (d.debts ?? []).map((deb) => {
    const { paidOffAt, ...rest } = deb as StoredDebt & { paidOffAt?: string };
    if (paidOffAt === undefined) return deb;
    return paidOffAt && rest.openingBalance !== null && rest.openingBalance <= 0 && !rest.paidOffBeforeLedger ? { ...rest, paidOffBeforeLedger: paidOffAt } : rest;
  });
  return { ...d, schemaVersion: 10, debts };
}

// Exported for lib/migration-chain.test.ts (E3, 2026-12-05): every storage change now bumps the version (owner's rule), so the
// real table is checked to run 0 to the current version with no gap.
export const MIGRATIONS: { fromVersion: number; migrate: (d: LocalFinancials) => LocalFinancials }[] = [
  { fromVersion: 0, migrate: (d) => ({ ...d, schemaVersion: 1 }) },
  { fromVersion: 1, migrate: addCurrencyAndRate },
  { fromVersion: 2, migrate: addRecurringConfirmModel },
  { fromVersion: 3, migrate: addLedgerDerivedFields },
  { fromVersion: 4, migrate: addPeriodCloseRecord },
  { fromVersion: 5, migrate: addMergeStamps },
  { fromVersion: 6, migrate: addGoalOpenings },
  { fromVersion: 7, migrate: convertForeignCash },
  { fromVersion: 8, migrate: addRateLog },
  { fromVersion: 9, migrate: movePaidOffFlag },
  // E3: nothing to move. A record from before has no figures and is worded as before; the version says this copy can hold them.
  { fromVersion: 10, migrate: (d) => ({ ...d, schemaVersion: 11 }) },
  // The clearing at every open: nothing to move; old records go at loadData, as the merge drops them.
  { fromVersion: 11, migrate: (d) => ({ ...d, schemaVersion: 12 }) },
  // TODO 171 (A): the payday log, one entry from the start of the data with the payday as it is: nothing re-slices.
  { fromVersion: 12, migrate: addPaydayLog },
  // TODO 171 (A2): nothing to move. A copy from before has no early salary; the version says this copy can hold one, so
  // an older device takes the newer copy rather than writing over it.
  { fromVersion: 13, migrate: (d) => ({ ...d, schemaVersion: 14 }) },
  // Phase 9-N, phase 1: adds the currency list and rates.LBP. It only adds; every other field is kept.
  { fromVersion: 14, migrate: (d) => ({ ...withCurrencyBook(d), schemaVersion: 15 }) },
  // Plan D: nothing to move. A copy from before has no planned categories; the version says this copy can hold them, so
  // an older device takes the newer copy rather than writing over it.
  { fromVersion: 15, migrate: (d) => ({ ...d, schemaVersion: 16 }) },
  // PR 2 follow-up: nothing to move. A copy from before has no day-0 payday entry; the version says this copy can hold
  // one, so an older device takes the newer copy rather than reading a skipped month as a period.
  { fromVersion: 16, migrate: (d) => ({ ...d, schemaVersion: 17 }) },
  // docs/plans/payday-month-before.md: nothing to move. A payday entry can now start its cycles in the month before
  // (`before`); entries without it mean the same as before. The version stops an older build from misreading one.
  { fromVersion: 17, migrate: (d) => ({ ...d, schemaVersion: 18 }) },
  // docs/plans/money-lent.md: nothing to move. A copy can now hold money you lent (`moneyLent`); the version stops an
  // older build from pushing a copy without it over one that has it.
  { fromVersion: 18, migrate: (d) => ({ ...d, schemaVersion: 19 }) },
  // docs/plans/four-from-the-audit.md: nothing to move. A copy can now hold what was deleted lately (`recentlyDeleted`); the
  // version stops an older build from pushing a copy without it over one that has it.
  { fromVersion: 19, migrate: (d) => ({ ...d, schemaVersion: 20 }) },
  // docs/plans/year-plan.md: nothing to move. A copy can now hold a year plan (`yearPlan`); the version stops an older build
  // from pushing a copy without it over one that has it.
  { fromVersion: 20, migrate: (d) => ({ ...d, schemaVersion: 21 }) },
];

/** TODO 171, v12 -> v13: the payday log's first entry, from 1970-01 (before any data), with the payday as it is. A copy that has a log keeps it. */
function addPaydayLog(d: LocalFinancials): LocalFinancials {
  if (d.paydayLog?.length) return { ...d, schemaVersion: 13 };
  return { ...d, schemaVersion: 13, paydayLog: [{ fromKey: PAYDAY_LOG_FROM_START, day: cycleStartDayOf(d) }] };
}

/** Reads the schema version off a raw, not-yet-migrated value -- treats a
 * missing/non-number version as 0, matching every real account in
 * production before schemaVersion existed. Shared by migrateFinancials
 * and loadData's write-back check (see below) so the two can't drift. */
export function schemaVersionOf(raw: unknown): number {
  const input = (raw && typeof raw === "object" ? raw : {}) as Partial<LocalFinancials>;
  return typeof input.schemaVersion === "number" ? input.schemaVersion : 0;
}

/**
 * Travel slice 0 (owner, session 14): a copy written by NEWER code, which
 * this code must not treat as current. It isn't stamped with this code's
 * version (migrateFinancials), merged into, or written over (syncService).
 */
export function isFromNewerVersion(raw: unknown): boolean {
  return schemaVersionOf(raw) > CURRENT_SCHEMA_VERSION;
}

/**
 * Session 18: a server copy pulled for a MERGE, brought up to this code's
 * version first when it's older. Merged raw, what came from an older copy kept
 * its old shape for good: the merged copy carries this device's version, so no
 * later load migrates it (a v6 goal never got its openingAmount). A copy at
 * this version is returned exactly as it arrived; a newer one is refused
 * before it gets here (isFromNewerVersion).
 */
export function migrateIfOlder(raw: LocalFinancials): LocalFinancials {
  return schemaVersionOf(raw) < CURRENT_SCHEMA_VERSION ? migrateFinancials(raw) : raw;
}

/**
 * Turns whatever was actually in localStorage (or just pulled from the
 * server) into a complete, current-schema LocalFinancials. Called from
 * exactly two places -- loadData and saveData -- rather than from each
 * individual call site that reads or writes financial data, so a future
 * new call site inherits correct migration for free instead of needing
 * to remember to invoke this itself.
 *
 * Reads the version off the RAW input before any defaulting: merging
 * DEFAULT_DATA in first (which now itself carries CURRENT_SCHEMA_VERSION)
 * would make an old, unmigrated record indistinguishable from a genuinely
 * current one the instant the merge ran, defeating the whole point of the
 * marker.
 *
 * Same reasoning applies to `emergencyFundOpeningBalance` (Phase 2.6.1) --
 * the first new field this chain has ever added directly on LocalFinancials
 * itself, rather than on a nested array element (StoredGoal.currency,
 * StoredRecurring.confirmCutoverDate). A nested element's own missing field
 * survives the DEFAULT_DATA merge below untouched (DEFAULT_DATA.debts is
 * `[]`, so the merge takes `input.debts` wholesale, never reaching inside
 * individual debt objects) -- but a TOP-LEVEL field doesn't: merging
 * DEFAULT_DATA.emergencyFundOpeningBalance (0, correct for a brand-new
 * account) in first would make a genuinely-old record that never had this
 * field indistinguishable from one that legitimately has a real opening
 * balance of exactly 0, defeating addLedgerDerivedFields' own non-clobber
 * check the exact same way an eager schemaVersion merge would defeat this
 * function's own version check. Read before defaulting, for the same reason.
 *
 * `migrations` defaults to the real MIGRATIONS table above; every
 * production call site relies on that default and never passes its own.
 * The parameter exists so a test can supply a synthetic multi-step chain
 * to verify the chain-walking mechanism itself (does a record several
 * versions behind actually receive every intermediate transform, not just
 * end up with the right-looking version number) -- see localData.test.ts.
 */
export function migrateFinancials(raw: unknown, migrations: typeof MIGRATIONS = MIGRATIONS): LocalFinancials {
  const input = (raw && typeof raw === "object" ? raw : {}) as Partial<LocalFinancials>;
  const rawVersion = schemaVersionOf(raw);
  const rawEfOpening = input.emergencyFundOpeningBalance;

  let data: LocalFinancials = {
    ...DEFAULT_DATA, ...input, schemaVersion: rawVersion,
    emergencyFundOpeningBalance: rawEfOpening as number, // may be genuinely undefined here -- resolved below, by the end of this function, either via addLedgerDerivedFields or the final fallback
  };
  for (const step of migrations) {
    if (data.schemaVersion === step.fromVersion) data = step.migrate(data);
  }
  // Phase 9-N, phase 1: rates.LBP is rebuilt from the LBP fields at every migration (every load and every write), so a
  // rate edit is copied before the next save and the copy can't drift. A copy from newer code keeps its own.
  if (rawVersion <= CURRENT_SCHEMA_VERSION) data = withCurrencyBook(data);
  return {
    // Travel slice 0: a copy from newer code keeps its own version. Stamped
    // with this one, newer code would take it for an older copy and run its
    // own steps on it again. No step here ran on it (each needs an exact
    // older version), and every field is kept.
    ...data, schemaVersion: rawVersion > CURRENT_SCHEMA_VERSION ? rawVersion : CURRENT_SCHEMA_VERSION,
    // Safety net, not the primary mechanism: addLedgerDerivedFields already
    // resolves this for anything that actually walks through v3->v4. Only
    // matters for a malformed record that somehow claims >= v4 while still
    // missing the field -- shouldn't happen in practice, but the type
    // promises a real number, not undefined.
    emergencyFundOpeningBalance: data.emergencyFundOpeningBalance ?? data.emergencyFundBalance,
  };
}

/**
 * The data "Reset all data" leaves behind: DEFAULT_DATA, with the backup
 * choice carried over. A reset erases financial records, not a consent
 * decision -- turning backup off (or back to undecided) as a side effect
 * would be a second change nobody asked for.
 */
export function resetFinancials(d: LocalFinancials, now: Date = new Date()): LocalFinancials {
  // DI-13: a deletion recorded for every item cleared, so another device's
  // merge can't bring it back. Earlier records are kept. Settings go back to
  // their defaults here, and other devices take them too: the merge's rule
  // takes a setting from the server copy when this device hasn't changed it
  // since its last sync (owner, session 11). The records carry the current
  // restore generation, so resetting after a restore undoes it
  // (recordDeletion).
  const keysOf = itemKeysByCollection(d);
  let deletedKeys: DeletedKeys = d.deletedKeys ?? {};
  for (const collection of DELETED_COLLECTIONS) {
    for (const key of keysOf[collection]) deletedKeys = recordDeletion({ deletedKeys, revivedKeys: d.revivedKeys }, collection, key, now);
  }
  const anything = DELETED_COLLECTIONS.some((c) => (deletedKeys[c] ?? []).length > 0);
  return {
    ...DEFAULT_DATA, ...(d.syncChoice ? { syncChoice: d.syncChoice } : {}), ...(anything ? { deletedKeys } : {}),
    resetAt: now.toISOString(), // session 10, item 2: the moment its deletion records carry
    // Kept: the reset's records are at the current generation and outrank them
    // anyway, and dropping them could lower the derived generation.
    ...(d.revivedKeys ? { revivedKeys: d.revivedKeys } : {}),
  };
}

/**
 * May this account upload automatically? The ONE decision behind every
 * automatic upload (audit 2.4.153): autoSync -- which the edit, snapshot,
 * auto-purge and conflict-merge paths all funnel through. True only on an
 * explicit "on"; undecided is paused. An explicit Push from Profile is the
 * owner's own act and is not gated.
 */
export function syncAllowed(d: Pick<LocalFinancials, "syncChoice">): boolean {
  return d.syncChoice?.enabled === true;
}

/** True when an account has literally nothing entered yet (fresh sign-up defaults) — used to gate the one-time auto-pull-on-first-load in app/page.tsx so it only ever fires for a genuinely blank local account, never silently overwriting real local data. */
export function isEmptyFinancials(data: LocalFinancials): boolean {
  // emergencyFundBalance, unlike income, is never replaced wholesale -- it's
  // nudged up and down by individual transactions (see InputPanel.tsx's
  // txAddToEF/txFromEF), so unlike a plain field it genuinely can accumulate
  // float drift over many edits and land on something like 1e-13 instead of
  // a clean 0. moneyEquals, not ===.
  //
  // SYNC-1 step 1 (DI-09): "empty" also means no wishlist item, custom
  // category, category rule or period close. They're all entered by hand, and
  // each caller treats "empty" as "nothing to lose": Restore and recovery
  // replace without asking (2.4.37), and the first-load pull runs. A device
  // holding only wishlist items used to count as empty, and Restore replaced
  // them without a word. The `?? []` is for records from before these existed.
  return data.income === 0
    && moneyEquals(data.emergencyFundBalance, 0)
    && data.transactions.length === 0
    && data.goals.length === 0
    && data.debts.length === 0
    && data.recurring.length === 0
    && data.cards.length === 0
    && data.assets.length === 0
    && data.trackedBalances.length === 0
    && (data.wishlist ?? []).length === 0
    && (data.customCategories ?? []).length === 0
    && (data.categoryRules ?? []).length === 0
    && (data.periodCloses ?? []).length === 0
    && data.yearPlan === undefined
    && (data.trips ?? []).length === 0 // travel slice 2: a trip is entered by hand too
    && (data.foreignEntries ?? []).length === 0 // model 2: so is a sheet entry
    && (data.moneyLent ?? []).length === 0; // money you lent: entered by hand too
}

/**
 * Looks up the value that was in effect for a given calendar month (YYYY-MM)
 * from a history array of {ym, value} snapshots — the most recent entry at
 * or before that month, or `fallback` if no history exists yet (accounts
 * created before history tracking existed, or a month before the first
 * recorded change). Shared by income and LBP-rate lookups since both are
 * "a flat current setting that can change over time" with the same shape.
 */
export function valueForMonth(
  history: CycleHistory | undefined,
  ym: CycleKey,
  fallback: number,
): number {
  if (!history || history.length === 0) return fallback;
  let best: { ym: CycleKey; value: number } | null = null;
  for (const h of history) {
    if (h.ym <= ym && (best === null || h.ym > best.ym)) best = h;
  }
  return best ? best.value : fallback;
}

/**
 * Income for a cycle (owner, session 41: docs/plans/phase-2.8.md, "Income-history fallback"). The same lookup
 * as valueForMonth, except a cycle before the first record takes the EARLIEST record rather than `current`:
 * the figure closest in time to it. Today's income is used only when there is no history at all. Only for
 * income; the LBP rate keeps valueForMonth's fallback.
 */
export function incomeForCycle(
  history: CycleHistory | undefined,
  ym: CycleKey,
  current: number,
): number {
  if (!history || history.length === 0) return current;
  let best: { ym: CycleKey; value: number } | null = null;
  let earliest: { ym: CycleKey; value: number } | null = null;
  for (const h of history) {
    if (h.ym <= ym && (best === null || h.ym > best.ym)) best = h;
    if (earliest === null || h.ym < earliest.ym) earliest = h;
  }
  return (best ?? earliest)!.value;
}

/** Same lookup as valueForMonth, but for the {needs, wants, savings} shape budgetRuleHistory snapshots. */
export function budgetPctForMonth(
  history: CycleHistory<{ needs: number; wants: number; savings: number }> | undefined,
  ym: CycleKey,
  fallback: { needs: number; wants: number; savings: number },
): { needs: number; wants: number; savings: number } {
  if (!history || history.length === 0) return fallback;
  let best: { ym: CycleKey; needs: number; wants: number; savings: number } | null = null;
  for (const h of history) {
    if (h.ym <= ym && (best === null || h.ym > best.ym)) best = h;
  }
  // Floored even on a history hit -- a month snapshotted while the
  // pre-MIN_SPLIT_PCT bug was live could have recorded e.g. needs=0, and
  // that would otherwise keep leaking into rollover/streak math for that
  // month forever, regardless of the live split being fixed today.
  return best ? floorCustomSplit(best.needs, best.wants) : fallback;
}

function storageKey(userId: string) { return `essa_data_${userId}`; }

/**
 * Saved data that opens but can't be read (docs/plans/unreadable-data.md): the message of the error every reader here
 * throws. Never an empty account in its place, which the next save would write over the real one.
 */
export const DATA_UNREADABLE = "DATA_UNREADABLE";
export const isDataUnreadable = (err: unknown): boolean => err instanceof Error && err.message === DATA_UNREADABLE;

/** The lists the money figures come from. One broken row stops the whole copy: without it every total would be wrong, unsaid. */
const MONEY_LISTS = ["transactions", "goals", "debts", "recurring", "cards", "assets", "trackedBalances"] as const;

/** A parsed copy brought to this version, or DATA_UNREADABLE. An object with no fields is an account with nothing in it. */
function readCopy(parsed: unknown): LocalFinancials {
  const isRecord = (x: unknown) => typeof x === "object" && x !== null && !Array.isArray(x);
  if (!isRecord(parsed)) throw new Error(DATA_UNREADABLE);
  const copy = parsed as Record<string, unknown>;
  const fields = Object.keys(copy);
  if (fields.length > 0 && !fields.some((f) => f in DEFAULT_DATA)) throw new Error(DATA_UNREADABLE);
  for (const f of MONEY_LISTS) {
    const list = copy[f];
    if (list !== undefined && !(Array.isArray(list) && list.every(isRecord))) throw new Error(DATA_UNREADABLE);
  }
  try { return migrateFinancials(parsed); } catch { throw new Error(DATA_UNREADABLE); }
}

/** Whether a copy from elsewhere (the server, a kept copy) is an account's. One from newer code is its own case (isFromNewerVersion). */
export function canReadCopy(parsed: unknown): boolean {
  if (isFromNewerVersion(parsed)) return true;
  try { readCopy(parsed); return true; } catch { return false; }
}

/** The stored text opened and parsed. decryptJSON's own errors pass through: a record that doesn't decrypt is another case. */
async function parseStored(raw: string): Promise<unknown> {
  const { decryptJSON } = await import("./crypto");
  const plain = await decryptJSON(raw);
  try { return JSON.parse(plain); } catch { throw new Error(DATA_UNREADABLE); }
}

/** The stored record as an open reads it. `migrated !== read` when old clash records were dropped (CLASH_RECORD_DAYS). */
async function openStored(raw: string): Promise<{ parsed: unknown; read: LocalFinancials; migrated: LocalFinancials }> {
  const parsed = await parseStored(raw);
  const read = readCopy(parsed);
  // A copy from newer code is left as it is.
  if (isFromNewerVersion(parsed)) return { parsed, read, migrated: read };
  try { return { parsed, read, migrated: dropOldClashRecords(read, new Date()) }; } catch { throw new Error(DATA_UNREADABLE); }
}

/** The stored record's own text, for "Download the original". Null when there is none or it doesn't decrypt. */
export async function storedOriginal(userId: string): Promise<string | null> {
  const raw = localStorage.getItem(storageKey(userId));
  if (raw === null) return null;
  const { decryptJSON } = await import("./crypto");
  try { return await decryptJSON(raw); } catch { return null; }
}

/**
 * Session 23, item 4 (owner): before a restore replaces a record that can't be opened (DECRYPT_FAILED) or read
 * (DATA_UNREADABLE), its stored encrypted value is kept as it is, under its own key: not deleted, not synced, not exported
 * (every reader goes through storageKey), not counted as an account's data. A timestamp, so a later copy
 * never replaces an earlier one. Only Delete account removes them (auth.ts). Returns the key, or null
 * when the record opens or there is none. A storage refusal throws, so the caller doesn't replace it.
 */
export async function keepUnreadableRecord(userId: string, now: Date = new Date()): Promise<string | null> {
  const raw = localStorage.getItem(storageKey(userId));
  if (raw === null) return null;
  try { await openStored(raw); return null; } catch { /* it can't be opened or read: keep it */ }
  // The same record is kept once, however often a restore is tried.
  const key = listKeptCopies(userId).find((c) => localStorage.getItem(c.key) === raw)?.key ?? `${UNREADABLE_PREFIX}${userId}_${now.toISOString()}`;
  if (localStorage.getItem(key) === null) localStorage.setItem(key, raw);
  // The caller replaces the record: there's nothing in it for the save to combine with, whatever this tab read before.
  tabViews.delete(storageKey(userId));
  return key;
}

/**
 * This device's backup choice, for a restore to keep (docs/plans/restore-keeps-backup-choice.md): read out of the stored
 * record even when the rest of it can't be. Null when there's none, or when the record or the choice itself is broken.
 */
export async function deviceBackupChoice(userId: string): Promise<Pick<LocalFinancials, "syncChoice"> | null> {
  const raw = localStorage.getItem(storageKey(userId));
  if (raw === null) return null;
  let parsed: unknown;
  try { parsed = await parseStored(raw); } catch { return null; }
  const c = (parsed as { syncChoice?: unknown } | null)?.syncChoice as Partial<NonNullable<LocalFinancials["syncChoice"]>> | null | undefined;
  return c && typeof c.enabled === "boolean" && typeof c.decidedAt === "string" ? { syncChoice: { enabled: c.enabled, decidedAt: c.decidedAt } } : null;
}

/** The save's own check, for a record this tab never read: one that can't be read is kept, once, before it's replaced. */
async function keepBeforeReplacing(key: string, raw: string): Promise<void> {
  try { await openStored(raw); return; } catch (err) {
    if (err instanceof Error && err.message === "ENCRYPTION_KEY_MISSING") throw err;
  }
  const userId = key.slice(storageKey("").length);
  if (listKeptCopies(userId).some((c) => localStorage.getItem(c.key) === raw)) return;
  localStorage.setItem(`${UNREADABLE_PREFIX}${userId}_${new Date().toISOString()}`, raw);
}
export const UNREADABLE_PREFIX = "essa_unreadable_";

/** Session 24, item 1: every copy kept for this account (keepUnreadableRecord), removed. Erase all data and Delete account. */
/** Session 24, item 1: whether this account has a copy kept (keepUnreadableRecord), for Erase's sentence. */
export function hasUnreadableCopies(userId: string): boolean {
  const mine = `${UNREADABLE_PREFIX}${userId}_`;
  try { return Object.keys(localStorage).some((k) => k.startsWith(mine)); } catch { return false; }
}

/** Session 28, item 3 (owner; merged in session 29): this account's kept copies, not their envelopes, oldest first: when each was kept, nothing of its contents. */
export function listKeptCopies(userId: string): { key: string; keptAt: string }[] {
  const mine = `${UNREADABLE_PREFIX}${userId}_`;
  let keys: string[];
  try { keys = Object.keys(localStorage); } catch { return []; }
  return keys
    .filter((k) => k.startsWith(mine) && !k.endsWith("_envelopes"))
    .map((key) => ({ key, keptAt: key.slice(mine.length) }))
    .sort((a, b) => (a.keptAt < b.keptAt ? -1 : a.keptAt > b.keptAt ? 1 : 0));
}

/** Session 28, item 3: one kept copy and its envelopes removed, once what it held has been saved into the account's data. */
export function removeKeptCopy(key: string): void {
  localStorage.removeItem(key);
  localStorage.removeItem(`${key}_envelopes`);
}

export function removeUnreadableCopies(userId: string): void {
  const mine = `${UNREADABLE_PREFIX}${userId}_`;
  for (const k of Object.keys(localStorage)) if (k.startsWith(mine)) localStorage.removeItem(k);
}

/** Days a clash record stays in the copy after the merge that made it (the merge drops older ones, and so does every open). */
export const CLASH_RECORD_DAYS = 30;

/**
 * The owner's clearing (2026-12-07): every clash record (the notices, with their figures) older than CLASH_RECORD_DAYS
 * dropped from all four lists, as the merge drops them; a list left empty is removed. Nothing to drop: the same copy back.
 * No edit time is stamped: it's ESSA's own tidying, as the merge's is.
 */
export function dropOldClashRecords(d: LocalFinancials, now: Date): LocalFinancials {
  const cutoff = now.getTime() - CLASH_RECORD_DAYS * 86_400_000;
  const fields = ["clashRecords", "transactionClashRecords", "balanceClashRecords", "correctionClashRecords"] as const;
  let out: LocalFinancials | null = null;
  for (const f of fields) {
    const list = d[f];
    if (!list || !list.some((r) => Date.parse(r.at) < cutoff)) continue;
    const kept = list.filter((r) => Date.parse(r.at) >= cutoff);
    out = { ...(out ?? d), [f]: kept.length ? kept : undefined };
  }
  return out ?? d;
}

export async function loadData(userId: string): Promise<LocalFinancials> {
  if (typeof window === "undefined") return DEFAULT_DATA;
  const raw = localStorage.getItem(storageKey(userId));
  if (!raw) { startTabView(storageKey(userId), null, null); return DEFAULT_DATA; }

  // Every failure here reaches the caller (docs/plans/unreadable-data.md): no session key, a record that won't decrypt
  // (DECRYPT_FAILED) or one that can't be read (DATA_UNREADABLE). None of them is an empty account.
  const { parsed, read, migrated } = await openStored(raw);
  startTabView(storageKey(userId), raw, migrated);
  // Starting at schema v2 (Phase 1.2's real transform), a load that
  // migrates must also persist the result immediately, not defer to the
  // next natural save (docs/ROADMAP.md's explicit Phase 1.2 requirement).
  // Without this, what's on disk and what's about to render have
  // silently diverged the instant migration ran -- a crash, a closed
  // tab, or a pull from another device before the next edit would read
  // (or push) the stale, unmigrated bytes again.
  // Only an OLDER copy was migrated; a newer one (travel slice 0) is left as it is.
  if (schemaVersionOf(parsed) < CURRENT_SCHEMA_VERSION || migrated !== read) {
    try {
      await saveData(migrated, userId);
    } catch {
      // Write-back failed (storage quota, an encryption hiccup) -- the
      // in-memory migrated data is still correct and safe to return: a
      // persistence failure here must never be treated as if the load
      // itself failed. The next natural save (any edit) carries it to
      // disk, the same fallback Phase 1.1 always relied on.
    }
  }
  return migrated;
}

/**
 * Item 8a (owner, session 56): one write at a time per account, in the order asked. Each save encrypts the
 * whole copy (Web Crypto, which promises no order between two calls) and then writes it; two in flight used to
 * write whichever finished last, so an older copy could land after a newer one and stay on disk. Now a save
 * asked for while another runs waits; if several wait, only the latest is written (it holds every change the
 * others did: each copy is built on the one before), and the ones it replaced settle with its outcome, so a
 * caller never hears "stored" for a copy that wasn't, and a failure reaches every save it covered.
 */
type SaveWaiter = { resolve: () => void; reject: (err: unknown) => void };
const saveQueues = new Map<string, { running: boolean; next: { data: LocalFinancials; waiters: SaveWaiter[] } | null }>();

export function saveData(data: LocalFinancials, userId: string): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  const key = storageKey(userId);
  let queue = saveQueues.get(key);
  if (!queue) saveQueues.set(key, (queue = { running: false, next: null }));
  const q = queue;
  return new Promise<void>((resolve, reject) => {
    if (q.next) { q.next.data = data; q.next.waiters.push({ resolve, reject }); }
    else q.next = { data, waiters: [{ resolve, reject }] };
    if (!q.running) void drainSaves(key, q);
  });
}

async function drainSaves(key: string, q: { running: boolean; next: { data: LocalFinancials; waiters: SaveWaiter[] } | null }): Promise<void> {
  q.running = true;
  try {
    while (q.next) {
      const { data, waiters } = q.next;
      q.next = null;
      try {
        await writeEncrypted(data, key);
        for (const w of waiters) w.resolve();
      } catch (err) {
        for (const w of waiters) w.reject(err);
      }
    }
  } finally {
    q.running = false;
  }
}

/**
 * Two tabs (DD-04; owner's "Do all three", 18 Dec 2026; docs/plans/two-tabs.md). Two signed-in tabs share one stored
 * copy, and each used to write its whole copy over it, so the tab opened earlier wiped what the other had saved since.
 * Per account key, this tab keeps what it knows of the stored copy: `raw`, the stored text it last read or wrote;
 * `base`, the copy its saves are built on, which a merge compares both sides against; `combine`, set when a save took
 * in another tab's changes that the copy it was given didn't hold, so the next save (perhaps built on that same older
 * copy) combines too. Started at this tab's first read; after that only this tab's own writes move it, so a later read
 * (a check, not taken by the screen) never puts `base` ahead of the copy the screen holds.
 */
type TabView = { raw: string | null; base: LocalFinancials | null; combine: boolean };
const tabViews = new Map<string, TabView>();

function startTabView(key: string, raw: string | null, base: LocalFinancials | null): void {
  if (!tabViews.has(key)) tabViews.set(key, { raw, base, combine: false });
}

/** The account's record here is about to be replaced by another copy: nothing in it is to be combined with. */
export function forgetTabView(userId: string): void {
  tabViews.delete(storageKey(userId));
}

/** The same data, locked with a new key by this tab (docs/plans/older-data-keys.md): not another tab's save. */
export function relockedHere(userId: string, from: string, to: string): void {
  const view = tabViews.get(storageKey(userId));
  if (view?.raw === from) view.raw = to;
}

/** Saves of one account from every tab take turns where the browser has Web Locks. */
async function writeEncrypted(data: LocalFinancials, key: string): Promise<void> {
  await inSaveTurn(key, () => writeCombined(data, key));
}
async function inSaveTurn<T>(key: string, step: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== "undefined" ? (navigator as Navigator & { locks?: LockManager }).locks : undefined;
  return locks?.request ? await locks.request(`essa_save_${key}`, step) : await step();
}
/** Runs a step while no tab is saving this account. */
export const betweenSaves = <T>(userId: string, step: () => Promise<T>): Promise<T> => inSaveTurn(storageKey(userId), step);

/** Without Web Locks another tab can write while this one combines and encrypts: then this save starts over. */
const WRITE_TRIES = 5;

async function writeCombined(data: LocalFinancials, key: string): Promise<void> {
  const { encryptJSON } = await import("./crypto");
  // Migrated here too, not just in loadData -- this is what makes the four
  // call sites that consume a server pull directly (auth.ts signInFromSync/
  // recoverFromSync, page.tsx's auto-pull, profile.tsx's manual pull) safe
  // without touching any of them: whatever they hand in gets normalized to
  // the current schema on the way to disk, regardless of caller.
  // And read, not only migrated: a copy that couldn't be opened again isn't written.
  const ours = readCopy(data);
  for (let tries = 0; tries < WRITE_TRIES; tries++) {
    const view = tabViews.get(key);
    const current = localStorage.getItem(key);
    // Another tab saved since this tab last read or wrote. With no record yet (a first write here) or nothing stored,
    // the copy is written as given.
    const otherSaved = view !== undefined && current !== null && (current !== view.raw || view.combine);
    if (view === undefined && current !== null) await keepBeforeReplacing(key, current);
    const copy = otherSaved ? await combineWithStored(ours, current, view.base) : ours;
    const stored = await encryptJSON(JSON.stringify(copy));
    if (localStorage.getItem(key) !== current) continue;
    localStorage.setItem(key, stored);
    const tookIn = otherSaved && stableStringify(copy) !== stableStringify(ours);
    tabViews.set(key, { raw: stored, base: ours, combine: tookIn });
    if (tookIn) tellWatchers(key, copy);
    return;
  }
  throw new Error("STORED_COPY_BUSY");
}

/**
 * This tab's copy and the stored one another tab saved, combined by the merge two devices use, with this tab's base
 * as the point both started from. A field the merge leaves as this tab's (the backup choice, for one) takes the other
 * tab's value when only the other tab changed it. A copy written by a newer ESSA, or one that can't be read, is never
 * written over.
 */
async function combineWithStored(ours: LocalFinancials, raw: string, base: LocalFinancials | null): Promise<LocalFinancials> {
  const parsed = await parseStored(raw);
  if (isFromNewerVersion(parsed)) throw new Error("NEWER_COPY_ELSEWHERE");
  const theirs = readCopy(parsed);
  const [{ mergeFinancials }, { seenOf }] = await Promise.all([import("./syncMerge"), import("./syncSeen")]);
  const merged = mergeFinancials(ours, theirs, new Date(), base ? seenOf(base) : null).data;
  if (!base) return merged;
  const same = (x: unknown, y: unknown) => stableStringify(x) === stableStringify(y);
  const out: Record<string, unknown> = { ...merged };
  const fields = new Set([...Object.keys(theirs), ...Object.keys(base), ...Object.keys(ours)]) as Set<keyof LocalFinancials>;
  for (const f of fields) {
    if (!same(merged[f], ours[f]) || !same(ours[f], base[f]) || same(theirs[f], base[f])) continue;
    if (theirs[f] === undefined) delete out[f]; else out[f] = theirs[f];
  }
  return out as unknown as LocalFinancials;
}

type CopyWatcher = (copy: LocalFinancials) => void;
const copyWatchers = new Map<string, Set<CopyWatcher>>();

function tellWatchers(key: string, copy: LocalFinancials): void {
  for (const w of copyWatchers.get(key) ?? []) {
    try { w(copy); } catch { /* one screen's trouble doesn't stop the save */ }
  }
}

/**
 * Two tabs: tells the screen when the stored copy is newer than the one it shows: another tab saved (the browser's
 * `storage` event), or a save here took in another tab's changes. `onCopy` gets the stored copy. A copy this tab wrote
 * itself, one a newer ESSA wrote, or one that can't be opened here is not passed on. Returns the way to stop.
 */
export function watchStoredCopy(userId: string, onCopy: CopyWatcher): () => void {
  if (typeof window === "undefined") return () => {};
  const key = storageKey(userId);
  let mine = copyWatchers.get(key);
  if (!mine) copyWatchers.set(key, (mine = new Set()));
  const set = mine;
  set.add(onCopy);
  const onStorage = (e: StorageEvent) => {
    const raw = e.newValue;
    if (e.key !== key || raw === null || raw === tabViews.get(key)?.raw) return;
    void (async () => {
      try {
        const parsed = await parseStored(raw);
        if (isFromNewerVersion(parsed) || localStorage.getItem(key) !== raw) return;
        const copy = readCopy(parsed);
        if (set.has(onCopy)) onCopy(copy);
      } catch { /* can't be opened or read here: the next save says why */ }
    })();
  };
  window.addEventListener("storage", onStorage);
  return () => { set.delete(onCopy); window.removeEventListener("storage", onStorage); };
}

/**
 * Why a saveData call failed, in terms a user can act on (ERR-01). A failed
 * setItem leaves the previous record untouched, so every kind here means
 * "nothing changed on disk". Browsers disagree on what a full store is called:
 * QuotaExceededError (legacy code 22) almost everywhere, NS_ERROR_DOM_QUOTA_REACHED
 * (1014) in older Firefox. SecurityError is storage refused outright (site data
 * blocked). ENCRYPTION_KEY_MISSING is encryptJSON's own throw for a session that
 * outlived its per-tab key.
 */
export type SaveFailureKind = "full" | "blocked" | "signed-out" | "newer-elsewhere" | "unknown";

export function saveFailureKind(err: unknown): SaveFailureKind {
  if (err instanceof Error && err.message === "ENCRYPTION_KEY_MISSING") return "signed-out";
  if (err instanceof Error && err.message === "NEWER_COPY_ELSEWHERE") return "newer-elsewhere";
  const { name, code } = (err ?? {}) as { name?: unknown; code?: unknown };
  if (name === "QuotaExceededError" || name === "NS_ERROR_DOM_QUOTA_REACHED" || code === 22 || code === 1014) return "full";
  if (name === "SecurityError") return "blocked";
  return "unknown";
}

/** One plain sentence per kind, for any screen that has to say a save failed. */
export const SAVE_FAILURE_REASON: Record<SaveFailureKind, string> = {
  get full() { return t("This browser has run out of storage space for ESSA."); },
  get blocked() { return t("This browser isn't letting ESSA store data. Private browsing or a privacy setting can do this."); },
  get "signed-out"() { return t("Your session has ended. Sign in again to keep making changes."); },
  get "newer-elsewhere"() { return t("ESSA was updated in another tab. Reload this page to keep making changes."); },
  get unknown() { return t("Something went wrong while writing to this device's storage."); },
};

/**
 * The closes recorded for one cycle, oldest first. Phase 1's only reader,
 * and it is not wired to anything -- it exists so the record has a defined
 * way in before Phase 2 needs one.
 *
 * MATCHES ON cycleKey, and that is a deliberate limitation worth stating
 * rather than discovering: after a payday change the same key names a
 * different span of real time (2.4.102), so a close stored under `2026-08`
 * at startDay 1 and one stored under `2026-08` at startDay 27 both come
 * back here. They are different periods. Callers that care -- Phase 3's
 * unclosed-cycle list is the first -- must compare `startDayAtClose`
 * against today's, and treat rangeStart/rangeEnd as the authority when
 * they differ. The record carries everything needed to tell; this function
 * deliberately does not decide it for them.
 */
/**
 * The acknowledgement that currently applies to one tracked balance, or
 * null. Phase 2's single source of truth for the third verdict state.
 *
 * BOTH the anchor identity and the figure must still match (2.4.124). An
 * acknowledgement attached to an ACCOUNT would silence gaps nobody
 * acknowledged -- 2.4.86's auto-absorb by a slower route. `startingAt` is
 * the instant reanchorTrackedBalance stamps on every check-in, so a fresh
 * check-in mints a new one and the acknowledgement lapses; `discrepancy`
 * pins it to the specific figure that was explained.
 *
 * Fails CLOSED: an account with no `startingAt` (a legacy row predating
 * 2.4.65) has no identity to bind to and can never read as acknowledged.
 *
 * Reads only; nothing here touches discrepancy or any stored figure.
 */
export function acknowledgementFor(
  tb: Pick<TrackedBalance, "id" | "startingAt">,
  discrepancy: number | null,
  periodCloses: PeriodClose[] | undefined,
): PeriodCloseAcknowledgement | null {
  if (discrepancy == null || !tb.startingAt || !periodCloses?.length) return null;
  // Most recent close first, so a later explanation supersedes an earlier
  // one for the same anchor.
  const ordered = periodCloses.slice().sort((a, b) => b.closedAt.localeCompare(a.closedAt));
  for (const close of ordered) {
    // A superseded close's note explained a different close (SYNC-1 step 2).
    // It stays in the record as history, but never explains this anchor.
    if (close.supersededAt) continue;
    for (const acc of close.accounts) {
      if (acc.trackedBalanceId !== tb.id) continue;
      const ack = acc.acknowledgement;
      if (!ack) continue;
      if (ack.startingAt === tb.startingAt && ack.discrepancy === discrepancy) return ack;
    }
  }
  return null;
}

/**
 * One row of a Phase 5a close: what the fund was, what the owner says it
 * is, and the ledger row that reconciles the two.
 *
 * USD throughout -- see PeriodCloseEmergencyFund. The delta is
 * counted MINUS expected because derivedEfBalance ADDS efAmount; the debt
 * planner below is the other way round for the opposite reason, and each
 * has a round-trip test rather than a restated rule.
 *
 * A zero delta returns NO transaction. That is what makes confirming an
 * unchanged figure free -- the alternative, a zero-valued adjustment row,
 * would fill the ledger with evidence that nothing happened.
 */
export function planEfClose(
  data: Pick<LocalFinancials, "emergencyFundOpeningBalance" | "transactions">,
  countedUSD: number,
): { entry: PeriodCloseEmergencyFund; transaction?: StoredTransaction } {
  const expectedUSD = derivedEfBalance(data as LocalFinancials);
  const deltaUSD = roundMoney(countedUSD - expectedUSD);
  if (deltaUSD === 0) return { entry: { expectedUSD, countedUSD, deltaUSD } };
  const transaction = buildEfAdjustmentTx(deltaUSD, { stated: countedUSD, base: expectedUSD });
  return { entry: { expectedUSD, countedUSD, deltaUSD, transactionId: transaction.id }, transaction };
}

/**
 * One debt's row of a Phase 5a close.
 *
 * The debt's own currency throughout, and no conversion anywhere: this is
 * the property that made the adjustment mechanism currency-coherent while
 * the reanchor path was not (2.4.137). `countedNative` is a STATEMENT
 * figure -- the counterparty holds the truth for a debt, unlike cash you
 * can count -- which is why the dialog asks for it differently.
 *
 * The delta is expected MINUS counted, because derivedDebtBalance
 * SUBTRACTS amount+debtAdjustment. Negative means the real debt is larger
 * than the app thought, which for an interest-bearing debt is the normal
 * case every cycle (2.4.140).
 */
export function planDebtClose(
  debt: StoredDebt,
  transactions: StoredTransaction[],
  countedNative: number,
  data: LocalFinancials, // session 24, item 3: the rates for a linked payment in the other currency
): { entry: PeriodCloseDebt; transaction?: StoredTransaction } {
  const expectedNative = derivedDebtBalance(debt, transactions, data);
  const deltaNative = roundMoney(expectedNative - countedNative);
  const base = { debtId: debt.id, currency: debt.currency, expectedNative, countedNative, deltaNative };
  if (deltaNative === 0) return { entry: base };
  const transaction = buildDebtAdjustmentTx(debt, deltaNative, { stated: countedNative, base: expectedNative });
  return { entry: { ...base, transactionId: transaction.id }, transaction };
}
/**
 * Builds the PeriodClose for one close. Pure: it reads the PRE-reanchor
 * TrackedBalance so `priorState` captures the anchor about to be
 * overwritten, which is what Phase 4 reopens from.
 */
export function buildPeriodClose(input: {
  cycleKey: CycleKey;
  startDay: Payday;
  closedAt: Date;
  lbpRate: number;
  /**
   * `actual` is NATIVE (it becomes startingBalance); `actualUSD` and
   * `expectedAtClose` are USD. The caller converts, deliberately: doing it
   * here would be a second copy of the rate policy, and the screen already
   * owns the one the dialog renders from. Required rather than optional so
   * tsc refuses a caller that forgets.
   */
  accounts: { tb: TrackedBalance; actual: number; actualUSD: number; expectedAtClose: number; acknowledgement?: PeriodCloseAcknowledgement; anchoredAt?: string; rateAtClose?: number | null }[];
  /** Phase 5a. Already planned by planEfClose/planDebtClose -- this only files them. */
  emergencyFund?: PeriodCloseEmergencyFund;
  debts?: PeriodCloseDebt[];
}): PeriodClose {
  const { cycleKey, startDay, closedAt, lbpRate, accounts, emergencyFund, debts } = input;
  const { start, end } = cycleBounds(cycleKey, startDay);
  return {
    cycleKey,
    rangeStart: isoLocalDay(start),
    rangeEnd: isoLocalDay(new Date(end.getTime() - 1)),
    startDayAtClose: paydayFor(startDay, cycleKey), // TODO 171: the day in force for the closed period
    closedAt: closedAt.toISOString(),
    ...(emergencyFund ? { emergencyFund } : {}),
    ...(debts && debts.length ? { debts } : {}),
    accounts: accounts.map(({ tb, actual, actualUSD, expectedAtClose, acknowledgement, anchoredAt, rateAtClose }) => ({
      trackedBalanceId: tb.id,
      actual,
      actualUSD,
      expectedAtClose,
      // BOTH operands in USD. Phase 2 subtracted the USD expected from the
      // NATIVE actual, which for a lira account is a figure about five
      // orders of magnitude wrong -- and the same mistake computeDashboard
      // had already found and fixed for balanceChecks (see its comment at
      // the txByPaymentKey grouping).
      discrepancy: roundMoney(actualUSD - expectedAtClose),
      currency: tb.currency,
      lbpRateAtClose: lbpRate,
      // 9-N phase 6: a third currency's own rate, beside the lira one; never for USD or LBP.
      ...(rateAtClose != null && tb.currency !== "USD" && tb.currency !== "LBP" && tb.currency !== undefined ? { rateAtClose } : {}),
      priorState: {
        startingBalance: tb.startingBalance,
        startingDate: tb.startingDate,
        ...(tb.startingAt !== undefined ? { startingAt: tb.startingAt } : {}),
        ...(tb.actualBalance !== undefined ? { actualBalance: tb.actualBalance } : {}),
        ...(tb.actualBalanceDate !== undefined ? { actualBalanceDate: tb.actualBalanceDate } : {}),
        ...(tb.expectedAtCheckUSD !== undefined ? { expectedAtCheckUSD: tb.expectedAtCheckUSD } : {}),
        ...(tb.lbpRateAtEntry !== undefined ? { lbpRateAtEntry: tb.lbpRateAtEntry } : {}),
      },
      // Phase 4: this capture is exhaustive over what reanchorTrackedBalance
      // overwrites, which is what makes an absent optional above mean "was
      // absent before the close" rather than "was not captured".
      priorStateComplete: true,
      ...(anchoredAt ? { anchoredAt } : {}),
      ...(acknowledgement ? { acknowledgement } : {}),
    })),
  };
}

/**
 * Would closing this cycle move the account's baseline BACKWARDS?
 *
 * 🔴 A close must never do that, and the reason is not arithmetic. Setting
 * the baseline back from 5 Oct to 26 Sep discards a more recent, better-
 * informed observation; overwrites expectedAtCheckUSD with a figure
 * describing a different moment, so the badge would show an August-era gap
 * as if current; and reclassifies every transaction between the two anchors
 * as "after baseline", changing the live expected on the strength of the
 * older statement. None of that is a miscalculation -- it is silent loss of
 * the better observation, which is 2.4.86's family.
 *
 * Such an account is RECORDED in the PeriodClose and left unreanchored, so
 * its priorState equals its current state and Phase 4's reopen is a no-op
 * for it. Acknowledgement is not offered for it either: the ack binds to
 * startingAt plus the frozen discrepancy, and with the baseline unchanged
 * it would bind to an anchor whose current discrepancy is a different
 * number -- a control that clears nothing.
 *
 * A legacy row with no startingAt (pre-2.4.65) has no anchor to compare
 * and is treated as reanchorable. That is the same direction 2.4.65's own
 * fallback takes: absent evidence, include.
 */
export function closeMovesBaselineBackwards(
  tb: Pick<TrackedBalance, "startingAt">,
  cycleEndInstant: string,
): boolean {
  if (!tb.startingAt) return false;
  return cycleEndInstant <= tb.startingAt;
}

/**
 * What a statement's closing balance, true at the end of `statementDay`, does to a tracked balance
 * (docs/plans/import-keeps-newer-balance.md). It never replaces a newer figure:
 *
 * - "newer": the balance was set, or last checked, after that day ended. `setOn` is that later day.
 * - "closed": a close in force set it at that very moment. The close's figure is the person's own count, so it stays.
 * - "older": the statement is the newer of the two, or an import set the balance for that same day.
 */
export function statementAgainst(
  tb: Pick<TrackedBalance, "id" | "startingDate" | "startingAt" | "actualBalanceDate">,
  statementDay: string,
  closes: readonly PeriodClose[] | undefined,
): { balance: "older" } | { balance: "newer" | "closed"; setOn: string } {
  const checkedOn = tb.actualBalanceDate ? localDayOf(tb.actualBalanceDate) : "";
  const setOn = checkedOn > tb.startingDate ? checkedOn : tb.startingDate;
  const dayEnd = localDayEndInstant(statementDay);
  if (setOn > statementDay || (tb.startingAt && tb.startingAt > dayEnd)) return { balance: "newer", setOn };
  const byClose = tb.startingAt === dayEnd && (closes ?? []).some((c) =>
    !c.reopenedAt && c.accounts.some((a) => a.trackedBalanceId === tb.id && (a.anchoredAt ?? closeEndInstant(c)) === dayEnd));
  return byClose ? { balance: "closed", setOn } : { balance: "older" };
}
export type ReopenRefusal = "not-closed" | "already-reopened" | "not-latest" | "incomplete-record";

/**
 * Can this cycle's close be undone? Phase 4's SINGLE decision point.
 *
 * 📐 Both layers call this one function: the screen renders from it, and
 * reopenCycle refuses on it. That is deliberate. Rendering a button behind
 * three conditions and then re-checking those conditions in the handler
 * produces three guards no test can reach -- the pattern this feature has
 * already accumulated twice (Phase 2's !tb.startingAt, Phase 3's
 * !backwards). One exported predicate is reachable in isolation, every
 * reason branch is assertable, and the two layers cannot disagree.
 */
export function canReopen(
  data: Pick<LocalFinancials, "periodCloses" | "cycleStartDay">,
  cycleKey: CycleKey,
  now: Date,
): { ok: true; close: PeriodClose } | { ok: false; reason: ReopenRefusal } {
  const startDay = paydayOf(data);
  // Same span rule as isCycleClosedBySpan, same function -- but the
  // reopened ones are NOT filtered out here, because "already reopened" is
  // a distinct answer from "never closed" and the user deserves the right
  // one. A close whose stored span no longer matches today's payday is
  // "not-closed": the same verdict the unclosed list gives, arrived at the
  // same way rather than by a second comparison that could drift from it.
  // A close superseded by another device's earlier close of the same cycle
  // (SYNC-1 step 2) is not a candidate: the standing one is what can be
  // reopened, and "already reopened" must not describe a close the owner
  // never reopened.
  const matches = closesForSpan(data.periodCloses ?? [], cycleKey, startDay).filter((c) => !c.supersededAt);
  if (!matches.length) return { ok: false, reason: "not-closed" };
  const close = matches[matches.length - 1];
  if (close.reopenedAt) return { ok: false, reason: "already-reopened" };
  // Reopen restores ANCHORS, not the transactions logged since, so it is
  // clean immediately after and increasingly approximate later. Bounded to
  // the cycle still being the most recent one that has ended -- the one the
  // close button closes (2.4.143 Fix A) -- so until the next payday passes,
  // and the close dialog names that date at the moment of the act.
  if (cycleKey !== periodBefore(currentCycleKey(now, startDay), startDay)) return { ok: false, reason: "not-latest" };
  if (!close.accounts.every((a) => a.priorStateComplete)) return { ok: false, reason: "incomplete-record" };
  return { ok: true, close };
}

/** Which account a correction is for (2.8.5b: goals joined EF and debts). */
export type CorrectionAccount = "ef" | { debtId: string } | { goalId: string };

/**
 * A ledger row that states a balance, as opposed to one that moves it. The ONE
 * test of that: the period close's reopen and the merge's concurrent-correction
 * rule (2.8.5c) both ask it here. A goal's is Edit Goal's $0 row carrying
 * goalAmount; a contribution whose converted value the v7 migration froze
 * carries goalAmount too, but moves money (amount isn't 0), so it isn't one.
 */
export function isCorrectionFor(t: StoredTransaction, account: CorrectionAccount): boolean {
  if (t.deletedAt != null) return false;
  if (account === "ef") return t.amount === 0 && t.efAmount != null && t.debtId == null;
  if ("goalId" in account) return t.goalId === account.goalId && t.amount === 0 && t.goalAmount != null;
  return t.debtId === account.debtId && t.debtAdjustment != null;
}

/**
 * What a reopen would do, decided once (2.4.144). Used by reopenCycle to
 * act and by the screen to say, in the confirm, what will be kept.
 *
 * THE RULE is Phase 3's, applied to the undo: a later observation beats the
 * one being undone, so nothing is moved backwards.
 *
 *   * A tracked balance is RESTORED only if its `startingAt` is still the one
 *     the close wrote. Otherwise it was checked in since, and is KEPT.
 *     Recorded-only accounts (never re-anchored) never match, so they are
 *     kept too -- which is exactly right: the close changed nothing on them,
 *     and restoring could only roll back a check-in made after it.
 *   * A close's correction row is REMOVED only if it is still the latest
 *     correction for that account. A later correction was computed against
 *     a balance that included it, so removing it would move the account away
 *     from the figure stated most recently; it is KEPT.
 *
 * Instants compared with instants throughout: `startingAt` and `createdAt`,
 * never `startingDate` or `date` (2.4.65).
 */
export function planReopen(
  data: LocalFinancials,
  cycleKey: CycleKey,
  now: Date,
): {
  close: PeriodClose;
  restoredTrackedIds: string[];
  keptTrackedIds: string[];
  removedTransactionIds: string[];
  keptTransactionIds: string[];
} | null {
  const verdict = canReopen(data, cycleKey, now);
  if (!verdict.ok) return null;
  return { close: verdict.close, ...planCloseUndo(data, verdict.close) };
}

/**
 * The rule planReopen applies, for ANY close, with none of canReopen's
 * conditions (current cycle, record complete). SYNC-1 step 2 needs it to undo
 * a close that a merge marked reopened or superseded on the device that still
 * holds it live. That's the same undo with the same rule, stated once.
 */
function planCloseUndo(
  data: LocalFinancials,
  close: PeriodClose,
): {
  restoredTrackedIds: string[];
  keptTrackedIds: string[];
  removedTransactionIds: string[];
  keptTransactionIds: string[];
} {
  // Legacy records carry no anchoredAt. The close wrote the end instant of its
  // own span, at the payday stored ON the record -- not today's.
  const derived = closeEndInstant(close); // TODO 171, PR 2: from its stored range
  const byId = new Map((data.trackedBalances ?? []).map((tb) => [tb.id, tb]));
  const restoredTrackedIds: string[] = [], keptTrackedIds: string[] = [];
  for (const a of close.accounts) {
    const tb = byId.get(a.trackedBalanceId);
    if (!tb) continue; // deleted since; nothing to restore (Phase 4)
    (tb.startingAt === (a.anchoredAt ?? derived) ? restoredTrackedIds : keptTrackedIds).push(tb.id);
  }

  const txs = data.transactions ?? [];
  const byTxId = new Map(txs.map((t) => [t.id, t]));
  const rows: { id: string; account: "ef" | { debtId: string } }[] = [
    ...(close.emergencyFund?.transactionId ? [{ id: close.emergencyFund.transactionId, account: "ef" as const }] : []),
    ...(close.debts ?? []).flatMap((d) => (d.transactionId ? [{ id: d.transactionId, account: { debtId: d.debtId } }] : [])),
  ];
  const removedTransactionIds: string[] = [], keptTransactionIds: string[] = [];
  for (const { id, account } of rows) {
    const row = byTxId.get(id);
    if (!row || row.deletedAt != null) continue;
    const laterCorrection = txs.some((t) =>
      t.id !== id && isCorrectionFor(t, account) && (t.createdAt ?? "") > (row.createdAt ?? ""));
    (laterCorrection ? keptTransactionIds : removedTransactionIds).push(id);
  }
  return { restoredTrackedIds, keptTrackedIds, removedTransactionIds, keptTransactionIds };
}

/**
 * Applies a close's undo to `data` (SYNC-1 step 2), the way reopenCycle does:
 * anchors the close still holds are restored, and correction rows still the
 * latest for their account are soft-deleted at `at`. The close record itself
 * isn't touched; the merge supplies the merged record. Stamping everything at
 * the merged tombstone's own instant means two devices undoing the same close
 * produce identical rows, so the transaction merge sees no conflict.
 */
export function undoCloseEffects(data: LocalFinancials, close: PeriodClose, at: string): LocalFinancials {
  const plan = planCloseUndo(data, close);
  const restore = new Set(plan.restoredTrackedIds);
  const remove = new Set(plan.removedTransactionIds);
  if (!restore.size && !remove.size) return data;
  const byId = new Map(close.accounts.map((a) => [a.trackedBalanceId, a]));
  return {
    ...data,
    transactions: remove.size
      ? (data.transactions ?? []).map((t) => (remove.has(t.id) ? softDelete(data, t, at) : t))
      : data.transactions,
    trackedBalances: (data.trackedBalances ?? []).map((tb) =>
      restore.has(tb.id) ? restoreTrackedBalance(tb, byId.get(tb.id)!.priorState) : tb),
  };
}

/**
 * Undo a close, per planReopen. Returns null -- changing nothing -- for any
 * refusal, so a caller can never half-apply. A PARTIAL reopen is not a
 * refusal: the record is marked reopened and whatever planReopen kept is
 * kept, because refusing the whole reopen would withhold the accounts that
 * genuinely can be restored.
 *
 * Acknowledgements are not erased: they bind to the close's startingAt, so
 * they stop applying once that anchor is gone, and survive as history.
 */
export function reopenCycle(
  data: LocalFinancials,
  cycleKey: CycleKey,
  now: Date,
): LocalFinancials | null {
  const plan = planReopen(data, cycleKey, now);
  if (!plan) return null;
  const restore = new Set(plan.restoredTrackedIds);
  const remove = new Set(plan.removedTransactionIds);
  const byId = new Map(plan.close.accounts.map((a) => [a.trackedBalanceId, a]));
  const at = now.toISOString();
  return {
    ...data,
    // Soft-deleted, not spliced: both derivations ignore deletedAt, and a
    // close that removed nothing returns the array by reference.
    transactions: remove.size
      ? (data.transactions ?? []).map((t) => (remove.has(t.id) ? softDelete(data, t, at) : t))
      : data.transactions,
    trackedBalances: (data.trackedBalances ?? []).map((tb) =>
      restore.has(tb.id) ? restoreTrackedBalance(tb, byId.get(tb.id)!.priorState) : tb),
    periodCloses: (data.periodCloses ?? []).map(
      (c) => (c === plan.close ? { ...c, reopenedAt: at } : c),
    ),
  };
}

/**
 * Puts a balance back exactly as it was before a close.
 *
 * An absent optional in priorState means the field was absent BEFORE the
 * close, so the key is DELETED rather than set to undefined. A key present
 * with value undefined survives a toEqual and serialises away silently --
 * and leaving the close's expectedAtCheckUSD behind would pair it with a
 * restored older actualBalance, which is the two-moments discrepancy this
 * whole phase exists to avoid.
 */
function restoreTrackedBalance(
  tb: TrackedBalance,
  prior: PeriodCloseAccount["priorState"],
): TrackedBalance {
  const optional = ["startingAt", "actualBalance", "actualBalanceDate", "expectedAtCheckUSD", "lbpRateAtEntry"] as const;

  const out: TrackedBalance = {
    ...tb,
    startingBalance: prior.startingBalance,
    startingDate: prior.startingDate,
  };
  // A mark on the balance being undone names a statement imported since the close (ImportStatement): its closing day's
  // rows were inside that balance, not inside the one put back.
  delete out.startingImportId;
  for (const k of optional) {
    if (prior[k] === undefined) delete out[k];
    else (out as unknown as Record<string, unknown>)[k] = prior[k];
  }

  // Restoring changed nothing -> hand back the SAME object, not an equal
  // copy. This is the backwards-recorded account: Phase 3 refused to
  // reanchor it, so its priorState IS its current state. reopenCycle
  // already returns rows absent from the close by reference, and without
  // this "did reopen touch this row?" would be answerable by identity for
  // some rows and not others.
  //
  // Compared against the BUILT row rather than re-deciding field by field.
  // A second field-by-field predicate would have to restate the
  // absent-means-delete rule, and its presence half would be a branch no
  // test can reach: reanchorTrackedBalance's `expectedAtCheckUSD` is typed
  // `number | undefined`, so a present-but-undefined key is one careless
  // caller away, yet both callers today pass a number and every persisted
  // row has been through JSON.stringify, which drops such keys. Deriving
  // the answer from `out` means the rule is stated once and the comparison
  // is mechanical -- no unreachable branch to annotate.
  return sameOwnFields(tb, out) ? tb : out;
}

/** Own enumerable keys and values both equal. Key PRESENCE counts: a key
 *  carrying undefined is not the same as an absent one, and that
 *  difference survives no toEqual. */
function sameOwnFields(a: object, b: object): boolean {
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every(
    (k) =>
      Object.prototype.hasOwnProperty.call(b, k) &&
      (a as unknown as Record<string, unknown>)[k] === (b as unknown as Record<string, unknown>)[k],
  );
}
/** One row of the unclosed-cycle list. */
export interface UnclosedCycle {
  cycleKey: CycleKey;
  rangeStart: string;
  rangeEnd: string;
  /**
   * Set when a close EXISTS under this key but covered a different stretch
   * of real time -- i.e. it was recorded at a different payday. The cycle
   * is genuinely not closed, and this is what lets the list say so instead
   * of reading as an unexplained gap.
   */
  closedUnderOtherSpan: { rangeStart: string; rangeEnd: string } | null;
}

/**
 * The closes whose STORED span is the span `cycleKey` denotes under
 * `startDay` today. Phase 3's span rule, stated once: a cycle key alone is
 * ambiguous across a payday change, so identity is the literal date range.
 * Shared by isCycleClosedBySpan and canReopen -- two independent copies of
 * this comparison could drift, and the drift would be invisible (both would
 * still look right in isolation).
 */
function closesForSpan(closes: PeriodClose[], cycleKey: CycleKey, startDay: Payday): PeriodClose[] {
  const b = cycleBounds(cycleKey, startDay);
  const rangeStart = isoLocalDay(b.start);
  const rangeEnd = isoLocalDay(new Date(b.end.getTime() - 1));
  return closes.filter((c) => c.cycleKey === cycleKey && c.rangeStart === rangeStart && c.rangeEnd === rangeEnd);
}
/**
 * The close currently in force for this cycle, or null. "In force" =
 * matches the span (Phase 3) and has not been reopened (Phase 4).
 *
 * Exported so a surface that needs the RECORD -- its closedAt, to say when
 * -- does not have to repeat the span lookup to find it. isCycleClosedBySpan
 * is this function plus the closed-under-another-span explanation.
 */
export function activeCloseForCycle(
  data: Pick<LocalFinancials, "periodCloses">,
  cycleKey: CycleKey,
  startDay: Payday,
): PeriodClose | null {
  const live = (data.periodCloses ?? []).filter((c) => !c.reopenedAt);
  return closesForSpan(live, cycleKey, startDay)[0] ?? null;
}
/** The close in force whose own stored dates hold this day (YYYY-MM-DD), whatever today's payday; null when none does. */
export function closeInForceOn(closes: readonly PeriodClose[] | undefined, day: string): PeriodClose | null {
  return (closes ?? []).find((c) => !c.reopenedAt && day >= c.rangeStart && day <= c.rangeEnd) ?? null;
}
/**
 * Is this cycle closed? Phase 3's answer to the ambiguity Phase 1 recorded
 * and deliberately left open.
 *
 * 📐 THE RULE: a cycle counts as closed only if a record matches the span
 * the key names TODAY -- not merely the key. 2.4.102 established that
 * changing payday reinterprets stored cycle keys: `2026-08` is 1-31 Aug at
 * startDay 1 and 27 Aug - 26 Sep at startDay 27. A close recorded under the
 * first did not close the second. Matching on the key alone would assert
 * closure of a period that was never closed, which is exactly the re-dating
 * 2.4.102 forbids.
 *
 * The approved consequence, stated rather than hidden: after a payday
 * change, previously-closed cycles resurface as unclosed, because those
 * periods genuinely were never closed. `closedUnderOtherSpan` is what the
 * list uses to explain that rather than leave it mysterious.
 */
export function isCycleClosedBySpan(
  data: Pick<LocalFinancials, "periodCloses">,
  cycleKey: CycleKey,
  startDay: Payday,
): { closed: boolean; closedUnderOtherSpan: { rangeStart: string; rangeEnd: string } | null } {
  // Phase 4: a reopened close is not a close. Filtered HERE rather than at
  // each caller, so the unclosed list, the re-close guard and the
  // closedUnderOtherSpan explanation all inherit it -- in particular, a
  // reopened close of the SAME span must not fall through and tell the user
  // "you closed a different period", which would be false. canReopen does
  // NOT filter them, because "already reopened" is a distinct answer there.
  const sameKey = (data.periodCloses ?? []).filter((c) => c.cycleKey === cycleKey && !c.reopenedAt);
  const exact = activeCloseForCycle(data, cycleKey, startDay);
  if (exact) return { closed: true, closedUnderOtherSpan: null };
  const other = sameKey[0];
  return {
    closed: false,
    closedUnderOtherSpan: other ? { rangeStart: other.rangeStart, rangeEnd: other.rangeEnd } : null,
  };
}

/**
 * The cycle of the earliest thing the account tracks: a live transaction's
 * date or a tracked balance's start. Null with neither. The unclosed list's
 * window and the close button share it, so neither offers a cycle from before
 * the account had anything in it.
 */
function firstActivityKey(
  data: Pick<LocalFinancials, "transactions" | "trackedBalances">,
  startDay: Payday,
): CycleKey | null {
  const dates: string[] = [
    ...activeTransactions(data.transactions ?? []).map((t) => t.date),
    ...(data.trackedBalances ?? []).map((tb) => tb.startingDate),
  ];
  if (!dates.length) return null;
  return cycleKeyForISO(dates.reduce((a, b) => (a < b ? a : b)), startDay);
}

/**
 * The cycle Balance Check's close button closes: the most recent one that has
 * ENDED, under today's payday (2.4.143 Fix A). Closing the cycle you're in
 * pinned every baseline to a moment that hadn't come, so entries logged after
 * the close dropped out of Expected until the cycle ended.
 *
 * "The period before the current one", counted the way the unclosed list
 * counts, so a payday change that stretches the current period is followed:
 * the stretched period is closable once it has ended, not at the old payday.
 * Null when the account's earliest dated entry or balance comes after that
 * cycle's last day. An account with nothing dated (only a fund's opening
 * balance or a debt) has nothing to say it is newer, so it is offered. A
 * cycle already closed is always returned: the close's own correction rows
 * are dated the day it was made, after the cycle, and its line (Closed on,
 * Reopen) must still show.
 */
export function closableCycleKey(
  data: Pick<LocalFinancials, "transactions" | "trackedBalances" | "cycleStartDay" | "paydayLog" | "periodCloses">,
  now: Date,
): CycleKey | null {
  const startDay = paydayOf(data);
  const key = periodBefore(currentCycleKey(now, startDay), startDay);
  const from = firstActivityKey(data, startDay);
  if (!from || key >= from) return key;
  return isCycleClosedBySpan(data, key, startDay).closed ? key : null;
}

/** One account's figures in a close, as the close dialog hands them over. */
export interface CloseEntry {
  tb: TrackedBalance;
  /** NATIVE: it becomes startingBalance. */
  actual: number;
  actualUSD: number;
  expectedAtClose: number;
  acknowledgement?: Omit<PeriodCloseAcknowledgement, "acknowledgedAt" | "startingAt">;
}

/**
 * A close, planned as ONE write (2.4.143 Fix A moved it out of the screen so
 * its refusals can be tested directly). Null, changing nothing, for a cycle
 * that hasn't ended yet or one that is already closed.
 *
 * Re-closing is REFUSED, not replaced: a re-close with the same asOf mints an
 * IDENTICAL startingAt, so a silent replace could re-attach an old
 * acknowledgement to a new figure. The way back is reopen.
 *
 * Every account is pinned to the cycle's END INSTANT, not now.
 * reanchorTrackedBalance takes that instant for `startingAt` and derives a
 * bare `startingDate` from it. An account whose baseline is already newer is
 * recorded but not reanchored (closeMovesBaselineBackwards). The fund and
 * debt corrections are planned before anything is written; a zero delta
 * plans no transaction at all.
 */
export function planClose(
  data: LocalFinancials,
  cycleKey: CycleKey,
  entries: readonly CloseEntry[],
  adjustments: readonly { key: string; counted: number }[],
  now: Date,
): Pick<LocalFinancials, "trackedBalances" | "periodCloses"> & Partial<Pick<LocalFinancials, "transactions">> | null {
  const startDay = paydayOf(data);
  const at = cycleCloseInstant(cycleKey, startDay);
  if (now.getTime() <= new Date(at).getTime()) return null;
  if (isCycleClosedBySpan(data, cycleKey, startDay).closed) return null;

  const lbpRate = lbpRateOf(data);
  const lbpRateAtClose = rateForCycle(data, cycleKey);
  const tracked = data.trackedBalances ?? [];
  const backwards = (tb: TrackedBalance) => closeMovesBaselineBackwards(tb, at);

  const countedOf = (k: string) => adjustments.find((a) => a.key === k)?.counted;
  const efCounted = countedOf("ef");
  const efPlan = efCounted != null && !isNaN(efCounted) ? planEfClose(data, efCounted) : null;
  const openDebts = (data.debts ?? []).filter((d) => derivedDebtBalance(d, data.transactions ?? [], data) > 0);
  const debtPlans = openDebts
    .map((d) => ({ d, counted: countedOf(d.id) }))
    .filter((x): x is { d: StoredDebt; counted: number } => x.counted != null && !isNaN(x.counted))
    .map(({ d, counted }) => planDebtClose(d, data.transactions ?? [], counted, data));
  const newTransactions = [
    ...(efPlan?.transaction ? [efPlan.transaction] : []),
    ...debtPlans.flatMap((p) => (p.transaction ? [p.transaction] : [])),
  ];

  const record = buildPeriodClose({
    cycleKey, startDay, closedAt: now,
    ...(efPlan ? { emergencyFund: efPlan.entry } : {}),
    ...(debtPlans.length ? { debts: debtPlans.map((p) => p.entry) } : {}),
    // The rate the figures were actually converted at, so the record's
    // lbpRateAtClose names the rate its own arithmetic used.
    lbpRate: lbpRateAtClose,
    accounts: entries.map((e) => ({
      tb: e.tb, actual: e.actual, actualUSD: e.actualUSD, expectedAtClose: e.expectedAtClose,
      rateAtClose: rateAtCloseFor(data, e.tb.currency, cycleKey, lbpRateAtClose), // 9-N phase 6: kept for a third currency only
      // 2.4.144: the startingAt this close actually writes, so a later
      // reopen can tell an untouched account from one checked in since.
      ...(backwards(e.tb) ? {} : { anchoredAt: at }),
      // The dialog already withholds the acknowledgement from a recorded-only
      // row; this is the persistence boundary's own check, not load-bearing.
      ...(e.acknowledgement && !backwards(e.tb)
        ? { acknowledgement: { ...e.acknowledgement, acknowledgedAt: now.toISOString(), startingAt: at } }
        : {}),
    })),
  });
  return {
    trackedBalances: tracked.map((t) => {
      const e = entries.find((x) => x.tb.id === t.id);
      if (!e || backwards(t)) return t;
      return reanchorTrackedBalance(t, e.actual, e.expectedAtClose, lbpRate, at);
    }),
    ...(newTransactions.length
      ? { transactions: [...newTransactions, ...(data.transactions ?? [])] }
      : {}),
    periodCloses: [...(data.periodCloses ?? []), record],
  };
}

/**
 * The cycles that are not closed, newest first. Quiet by construction:
 * there is no count on the nav, no alert and no Overview chip anywhere, and
 * two bounds keep it from becoming a backlog to feel bad about.
 *
 * 1. NOTHING IS LISTED UNTIL THE FIRST CLOSE. Before there is a habit,
 *    there is nothing to be behind on, and a new account greeted with
 *    "14 cycles unclosed" is precisely the guilt that gets a ritual
 *    abandoned. This still satisfies "gaps stay gaps": the window is
 *    ACTIVITY-based, not anchored at the first close, so skipping August
 *    and then closing September makes August appear.
 * 2. CAPPED, oldest dropped first, with the remainder reported as a plain
 *    number rather than a badge.
 *
 * The current cycle is excluded, since it hasn't ended, and so is the most
 * recent one that has: the close button owns it (2.4.143 Fix A).
 */
export function unclosedCycles(
  data: Pick<LocalFinancials, "periodCloses" | "transactions" | "trackedBalances" | "cycleStartDay">,
  now: Date,
  cap = 12,
): { rows: UnclosedCycle[]; hiddenEarlier: number } {
  const empty = { rows: [], hiddenEarlier: 0 };
  if (!(data.periodCloses ?? []).length) return empty;

  const startDay = paydayOf(data);
  const from = firstActivityKey(data, startDay);
  if (!from) return empty;
  let key = periodBefore(currentCycleKey(now, startDay), startDay, 2);
  const all: UnclosedCycle[] = [];
  // Bounded independently of `from` as a runaway guard: a corrupt date far
  // in the past must not spin here.
  for (let i = 0; i < 600 && key >= from; i++) {
    const verdict = isCycleClosedBySpan(data, key, startDay);
    if (!verdict.closed) {
      const b = cycleBounds(key, startDay);
      all.push({
        cycleKey: key,
        rangeStart: isoLocalDay(b.start),
        rangeEnd: isoLocalDay(new Date(b.end.getTime() - 1)),
        closedUnderOtherSpan: verdict.closedUnderOtherSpan,
      });
    }
    key = periodBefore(key, startDay);
  }
  return { rows: all.slice(0, cap), hiddenEarlier: Math.max(0, all.length - cap) };
}
/** What became of a close: still in force, reopened, or undone by a sync merge (SYNC-1 step 2's supersede). */
export type CloseHistoryStatus = "in-force" | "reopened" | "undone";
export interface CloseHistoryEntry {
  close: PeriodClose;
  /** This account's figures in that close. */
  account: PeriodCloseAccount;
  status: CloseHistoryStatus;
  /** When it was reopened or undone; absent while in force. */
  statusAt?: string;
}

/**
 * DI-11 (owner, 2026-10-07): one tracked balance's closes, newest first,
 * whatever became of them. Reopened and merge-undone closes are included on
 * purpose: their acknowledgement notes are text the close required the
 * owner to write, and acknowledgementFor (rightly) stops applying them, so
 * this is where they stay findable. Reads only.
 */
export function closeHistoryFor(trackedBalanceId: string, periodCloses: PeriodClose[] | undefined): CloseHistoryEntry[] {
  return (periodCloses ?? [])
    .flatMap((close) => close.accounts.filter((a) => a.trackedBalanceId === trackedBalanceId).map((account) => ({ close, account })))
    .sort((a, b) => b.close.closedAt.localeCompare(a.close.closedAt))
    .map(({ close, account }): CloseHistoryEntry =>
      close.supersededAt ? { close, account, status: "undone", statusAt: close.supersededAt }
        : close.reopenedAt ? { close, account, status: "reopened", statusAt: close.reopenedAt }
          : { close, account, status: "in-force" });
}

export function cycleClosesFor(data: Pick<LocalFinancials, "periodCloses">, cycleKey: CycleKey): PeriodClose[] {
  return (data.periodCloses ?? [])
    .filter((c) => c.cycleKey === cycleKey)
    .slice()
    .sort((a, b) => a.closedAt.localeCompare(b.closedAt));
}
export function uid(): string {
  return Math.random().toString(36).slice(2, 10);
}

// Local calendar date, not UTC -- a bare new Date().toISOString() reads the
// UTC date, which disagrees with the user's own calendar for several hours
// out of every day (the exact window depends on their UTC offset). That
// mismatch is invisible most of the month but flips which calendar month
// "today" resolves to right around a month boundary -- e.g. a recurring
// item due August 1st reading as still active/due in July, or a
// just-logged transaction filed under the wrong month's "this month" list.
// computeDashboard.ts's own monthKey already uses local date parts; this
// matches it so every screen agrees on what "today" and "this month" mean.
/** The file name "Download my data" saves under, dated by the LOCAL day (TIME-02). */
export function exportFileName(now: Date = new Date()): string {
  return `essa-data-${isoLocalDay(now)}.json`;
}

/**
 * Whole LOCAL calendar days from an instant's day to `now`'s (COPY-08).
 * "20 days ago" means 20 calendar days to a reader, not 20 elapsed 24-hour
 * periods: an edit made at 09:00 twenty days back, read at 08:00, is 19 days
 * 23 hours old, and flooring that said 19. Rounding absorbs the 23- and
 * 25-hour days around a clock change.
 */
export function calendarDaysSince(iso: string, now: Date = new Date()): number {
  const then = new Date(iso);
  const a = new Date(then.getFullYear(), then.getMonth(), then.getDate()).getTime();
  const b = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((b - a) / 86_400_000);
}

export function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * Converts an amount to USD given its own currency and the current LBP rate — was
 * independently redefined as the same one-liner in computeDashboard.ts, InputPanel.tsx,
 * RecurringScreen.tsx, and TransactionsScreen.tsx.
 *
 * A rate of 0, a negative rate, or NaN falls back to DEFAULT_LBP_RATE rather than
 * dividing. The field that writes `lbpRate` already refuses those (SetupScreen.tsx:163
 * commits only when `parsed > 0` and not NaN), so this is unreachable through the UI --
 * but it is reachable through the load path, which parses and migrates a stored payload
 * without validating it, and the idiom every call site uses,
 * `lbpRateOf(financials)`, does NOT rescue 0: nullish coalescing catches
 * only null/undefined, and `0 ?? x` evaluates to 0. Without this guard, a restored or
 * synced payload carrying `lbpRate: 0` makes this return Infinity (or NaN for 0/0), and
 * nothing downstream checks isFinite -- `Infinity + x` is Infinity and `NaN + x` is NaN,
 * so a single such amount silently poisons every total it enters.
 *
 * DEFAULT_LBP_RATE specifically, so an invalid rate behaves identically to an absent one
 * rather than introducing a third behaviour. The figure is wrong either way; it is finite,
 * plausible, and consistent, which a poisoned total is not.
 */
export function toUSD(amount: number, currency: Currency | undefined, lbpRate: number): number {
  return currency === "LBP" ? amount / rateOrDefault(lbpRate) : amount;
}

/**
 * The single place that decides whether an LBP rate is usable. 0, negative, NaN and
 * nullish all fall back to DEFAULT_LBP_RATE — `NaN > 0` is false, so NaN takes the
 * fallback branch without a separate check.
 *
 * A tiny-but-positive rate (0.01) passes through deliberately. It is absurd and
 * magnifies by 100x, but it is finite, and bounding it is the Setup field's job —
 * clamping it here would blur which change fixed what.
 */
export function rateOrDefault(rate: number | null | undefined): number {
  return typeof rate === "number" && rate > 0 ? rate : DEFAULT_LBP_RATE;
}

/** CODE-05 (plan J): the account's live rate, guarded. The one place that reads `lbpRate` for a figure; it was a nullish fallback to the default in 49 places, which lets a 0 through. */
export function lbpRateOf(d: { lbpRate?: number | null }): number {
  return rateOrDefault(d.lbpRate);
}

/** CODE-05 (plan J): an amount in USD at today's rate, for what a thing is worth now. Seven screens wrote their own. */
export function makeToUSDLive(d: { lbpRate?: number | null; rates?: LocalFinancials["rates"] }): (amount: number, currency?: string) => number {
  const rate = lbpRateOf(d);
  // 9-N phase 2: another currency divides by its own live rate; with none it is left out (0), never priced at 89,500.
  return (amount, currency) => {
    if (!currency || currency === "USD" || currency === "LBP") return toUSD(amount, currency as Currency | undefined, rate);
    const live = liveRateFor(d, currency);
    return live === null ? 0 : amount / live;
  };
}

/**
 * Plan J (session 22; merged in session 23, bafa688): the rate in effect on a local day (YYYY-MM-DD, or an instant: its first ten
 * characters). The latest log entry on or before it. Before the log's first entry, or with no log, exactly
 * today's path: the cycle history, then the live rate. Every flow (what a transaction cost) reads this, the
 * current cycle included, so a rate edit never re-prices what's already entered; held values read the live rate.
 */
export function rateOn(d: LocalFinancials, day: string): number {
  const on = day.slice(0, 10);
  let best: { from: string; value: number } | null = null;
  for (const e of d.lbpRateLog ?? []) if (e.from <= on && (best === null || e.from > best.from)) best = e;
  if (best) return rateOrDefault(best.value);
  return rateForMonth(d.lbpRateHistory, cycleKeyForISO(on, paydayOf(d)), lbpRateOf(d));
}

/*
 * Phase 9-N, phase 2 (plan "ESSA beyond two currencies", owner: "Build phases 1 to 3"): one converter for any currency.
 * A rate is units of that currency per 1 USD; every conversion goes through USD. USD is the base (rate 1). LBP reads its
 * four legacy fields exactly as before (rateOn, lbpRateOf), so a USD/LBP account is byte-identical; rates.LBP is only
 * their copy. Any other currency reads rates[code]: its dated log for money that moved, its live rate for a balance
 * held now. A currency with no usable rate on a day (none logged yet, or 0, negative or not a number) gives null: the
 * caller leaves it out, and missingRateCodes names it. It never falls back to DEFAULT_LBP_RATE.
 */
const usableRate = (r: unknown): number | null => (typeof r === "number" && r > 0 && Number.isFinite(r) ? r : null);

/**
 * 9-N phase 4b: an amount typed in the entry form, in dollars at today's rate, or null when its currency has no rate.
 * Asked by "looks like your salary" (T1). USD and LBP give exactly the old amount and amount ÷ lbpRate.
 */
export function entryAmountUSDToday(d: { lbpRate?: number | null; rates?: LocalFinancials["rates"] }, amount: number, currency: string): number | null {
  const live = liveRateFor(d, currency);
  return live === null ? null : amount / live;
}

/** 9-N: a currency's live rate (units per 1 USD), or null when it has none. */
export function liveRateFor(d: { lbpRate?: number | null; rates?: LocalFinancials["rates"] }, code: string): number | null {
  if (code === "USD") return 1;
  if (code === "LBP") return lbpRateOf(d);
  return usableRate(d.rates?.[code]?.live);
}

/** 9-N: the rate in effect on a local day, the latest dated entry on or before it, or null before the first one. LBP: rateOn. */
export function rateOnFor(d: LocalFinancials, code: string, day: string): number | null {
  if (code === "USD") return 1;
  if (code === "LBP") return rateOn(d, day);
  const on = day.slice(0, 10);
  let best: { from: string; value: number } | null = null;
  for (const e of d.rates?.[code]?.log ?? []) if (e.from <= on && (best === null || e.from > best.from)) best = e;
  return best ? usableRate(best.value) : null;
}

/** 9-N: an amount in a currency, in USD at its day's rate; null when the currency has no rate that day. */
export function toUSDOn(d: LocalFinancials, amount: number, code: string | undefined, day: string): number | null {
  const c = code ?? "USD";
  if (c === "USD") return amount;
  const rate = rateOnFor(d, c, day);
  return rate === null ? null : amount / rate;
}

/** 9-N: a dollar amount, in a currency at its day's rate; null when the currency has no rate that day. */
export function fromUSDOn(d: LocalFinancials, usd: number, code: string | undefined, day: string): number | null {
  const c = code ?? "USD";
  if (c === "USD") return usd;
  const rate = rateOnFor(d, c, day);
  return rate === null ? null : usd * rate;
}

/** 9-N: an amount in one currency, in another, through USD at the day's rates; null when either has no rate. */
export function convertOn(d: LocalFinancials, amount: number, from: string | undefined, to: string | undefined, day: string): number | null {
  const a = from ?? "USD", b = to ?? "USD";
  if (a === b) return amount;
  const usd = toUSDOn(d, amount, a, day);
  return usd === null ? null : fromUSDOn(d, usd, b, day);
}

/**
 * 9-N phase 3: what an account counted at a period close is worth in USD. USD as is; LBP at the close's own lira rate
 * (lbpRateAtClose, the closing period's: 2.4.134), exactly as toUSD gave; any other currency at its rate on the closing
 * period's last day, for the same reason (a late close states what was held at the period's end). null when that
 * currency had no rate then: the close can't count it. Each account in its own currency, with ratesAtClose kept
 * beside lbpRateAtClose, is phase 6 (rateAtCloseFor).
 */
export function toUSDAtClose(d: LocalFinancials, amount: number, code: string | undefined, closingKey: CycleKey, lbpRateAtClose: number): number | null {
  const c = code ?? "USD";
  if (c === "USD") return amount;
  if (c === "LBP") return toUSD(amount, "LBP", lbpRateAtClose);
  const rate = rateAtCloseFor(d, c, closingKey, lbpRateAtClose);
  return rate === null ? null : amount / rate;
}

/**
 * 9-N phase 6: the rate (units per 1 USD) a close counts `code` at, the one toUSDAtClose divides by. USD 1; LBP the
 * close's own lira rate; any other currency its rate on the closing period's last day, null when it had none. A close
 * stores it beside lbpRateAtClose (rateAtClose), so the record names the rate its own arithmetic used.
 */
export function rateAtCloseFor(d: LocalFinancials, code: string | undefined, closingKey: CycleKey, lbpRateAtClose: number): number | null {
  const c = code ?? "USD";
  if (c === "USD") return 1;
  if (c === "LBP") return lbpRateAtClose;
  const end = cycleBounds(closingKey, paydayOf(d)).end;
  return rateOnFor(d, c, isoLocalDay(new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1)));
}

/**
 * 9-N phase 3: a statement's dollar closing balance in a tracked balance's own currency, at the statement day's rate.
 * USD as is; LBP in whole lira at rateOn, exactly as ImportStatement did (CUR-02); any other currency to its own
 * decimals. null when that currency had no rate that day: the balance isn't re-anchored.
 */
export function statementBalanceIn(d: LocalFinancials, usd: number, code: string | undefined, day: string): number | null {
  const c = code ?? "USD";
  if (c === "USD") return usd;
  if (c === "LBP") return Math.round(usd * rateOn(d, day));
  const v = fromUSDOn(d, usd, c, day);
  if (v === null) return null;
  const f = 10 ** currencyMeta(c).decimals;
  return Math.round(v * f) / f;
}

/** 9-N: the currencies among `codes` with no rate on `day`, each once, in the order first met, to name where they're left out. */
export function missingRateCodes(d: LocalFinancials, codes: readonly (string | undefined)[], day: string): string[] {
  const out: string[] = [];
  for (const c of codes) if (c && !out.includes(c) && rateOnFor(d, c, day) === null) out.push(c);
  return out;
}

/** Plan J: an amount in USD at the rate in effect on its own day (`toUSD`'s guards, `rateOn`'s rate). */
/** Session 24, item 3: an amount in one currency, in another, at the rate on its own day (plan J). */
export function inCurrencyOn(d: LocalFinancials, amount: number, from: string | undefined, to: string | undefined, day: string): number {
  // 9-N phase 3: any pair through USD at the day's rates (convertOn). USD and LBP give exactly the old amount / rate
  // and amount * rate. A pair with a currency that has no rate that day is left out (0), never priced at 89,500.
  return convertOn(d, amount, from, to, day) ?? 0;
}

export function makeToUSDOn(d: LocalFinancials): (amount: number, currency: string | undefined, day: string) => number {
  // 9-N phase 2: LBP exactly as before; another currency at its own day's rate, left out (0) on a day it has none.
  return (amount, currency, day) => {
    if (currency === "LBP") return amount / rateOn(d, day);
    if (!currency || currency === "USD") return amount;
    return toUSDOn(d, amount, currency, day) ?? 0;
  };
}

/**
 * Plan J (session 22; merged in session 23, bafa688): a rate edit. The live rate and its edit time as before, and an entry in the log
 * dated the edit's local day; a second edit the same day replaces that day's entry only. No earlier day changes.
 */
export function recordRateEdit(d: LocalFinancials, value: number, now: Date = new Date()): LocalFinancials {
  const at = now.toISOString();
  const from = isoLocalDay(now);
  // Every earlier day keeps the rate it has now (docs/plans/rate-keeps-the-past.md). A day the log doesn't cover reads the
  // cycle history, and before that the live rate; this edit changes the live rate, and the load-time snapshot then rewrites
  // the current cycle's entry. So what those days read is put in the log first: from the start (as another currency's first
  // rate is), from each recorded cycle's first day, and from the current cycle's.
  const startDay = paydayOf(d);
  const firstDay = (key: CycleKey) => isoLocalDay(cycleBounds(key, startDay).start);
  const logged = (d.lbpRateLog ?? []).filter((e) => e.from !== from);
  const covered = logged.reduce((first, e) => (e.from < first ? e.from : first), from);
  const days = [CURRENCY_FROM_START, ...(d.lbpRateHistory ?? []).map((h) => firstDay(h.ym)), firstDay(cycleKeyForISO(from, startDay))];
  const kept = [...new Set(days)].filter((day) => day < covered).map((day) => ({ from: day, value: rateOn(d, day), at }));
  const lbpRateLog = [...kept, ...logged, { from, value, at }].sort((a, b) => a.from.localeCompare(b.from));
  return { ...d, lbpRate: value, lbpRateUpdatedAt: at, lbpRateLog, ...settingsEdited(d, ["lbpRate"], at) };
}

/*
 * 9-N phase 4a (plan "ESSA beyond two currencies", owner: "Start phase 4"): adding a currency for savings. A rate is
 * always stored as units per 1 USD; the form takes it either way round (0.92 euros per dollar, or 1.087 dollars per
 * euro) and shows both. A new currency's first rate is logged from CURRENCY_FROM_START, so it covers every day before
 * it too (a balance dated last month is priced at the rate you gave, not left out); later edits log from their own day,
 * so money that moved before keeps its day's rate. LBP keeps its own fields and edits (recordRateEdit, confirmRate);
 * rates.LBP stays their copy. Custom codes are phase 7: only an ISO code is taken here.
 */
/** 9-N phase 4a: which way round a typed rate is: units per 1 USD, or dollars per 1 unit. */
export type RateWay = "perUSD" | "usdPer";

/** 9-N phase 4a: a typed rate as units per 1 USD, or null when it is zero, negative or not a number. */
export function ratePerUSDFrom(value: number, way: RateWay): number | null {
  if (!(typeof value === "number" && value > 0 && Number.isFinite(value))) return null;
  return way === "perUSD" ? value : 1 / value;
}

const normCode = (code: string) => code.trim().toUpperCase();

/** 9-N phase 4a: the currencies rows can be kept in: USD, LBP, then each added one in the order added. */
export function ledgerCodes(d: Pick<LocalFinancials, "currencies">): string[] {
  const added = (d.currencies ?? []).filter((c) => c.role === "ledger" && c.code !== "USD" && c.code !== "LBP").map((c) => c.code);
  return ["USD", "LBP", ...added];
}

/** 9-N phase 4a: why a currency can't be added: not an ISO code, already a ledger currency, or a rate outside its range. */
export function addCurrencyProblem(d: Pick<LocalFinancials, "currencies">, code: string, ratePerUSD: number | null): "code" | "listed" | "rate" | null {
  const c = normCode(code);
  if (!/^[A-Z]{3}$/.test(c) || !isIsoCode(c)) return "code";
  if (ledgerCodes(d).includes(c)) return "listed";
  const { min, max } = rateBoundsFor(c);
  if (ratePerUSD === null || !(ratePerUSD >= min && ratePerUSD <= max)) return "rate";
  return null;
}

/** 9-N phase 4a: adds a ledger currency with its first rate. A code on a foreign cash sheet becomes a ledger one and keeps its first day. Refused: unchanged. */
export function addCurrency(d: LocalFinancials, code: string, ratePerUSD: number, now: Date = new Date()): LocalFinancials {
  if (addCurrencyProblem(d, code, ratePerUSD) !== null) return d;
  const c = normCode(code);
  const at = now.toISOString();
  const listed = d.currencies ?? defaultCurrencies();
  const currencies = listed.some((e) => e.code === c)
    ? listed.map((e) => (e.code === c ? { ...e, role: "ledger" as const } : e))
    : [...listed, { code: c, kind: "iso" as const, role: "ledger" as const, ...currencyMeta(c), addedAt: isoLocalDay(now) }];
  const book: RateBook = { live: ratePerUSD, updatedAt: at, editedAt: at, log: [{ from: CURRENCY_FROM_START, value: ratePerUSD, at }] };
  return { ...d, currencies, rates: { ...(d.rates ?? {}), [c]: book } };
}

/** 9-N phase 4a: a rate edit: the live rate, both stamps, and a log entry from the edit's day (a second edit that day replaces it). LBP: recordRateEdit. */
export function setCurrencyRate(d: LocalFinancials, code: string, ratePerUSD: number, now: Date = new Date()): LocalFinancials {
  const c = normCode(code);
  if (c === "USD") return d;
  if (c === "LBP") return recordRateEdit(d, ratePerUSD, now);
  const book = d.rates?.[c];
  const { min, max } = rateBoundsFor(c);
  if (!book || !(ratePerUSD >= min && ratePerUSD <= max)) return d;
  const at = now.toISOString();
  const from = isoLocalDay(now);
  const log = [...book.log.filter((e) => e.from !== from), { from, value: ratePerUSD, at }].sort((a, b) => a.from.localeCompare(b.from));
  return { ...d, rates: { ...d.rates, [c]: { ...book, live: ratePerUSD, updatedAt: at, editedAt: at, log } } };
}

/** 9-N phase 4a: "the rate is still right": the check time moves, nothing else (as confirmRate for LBP). */
export function confirmCurrencyRate(d: LocalFinancials, code: string, now: Date = new Date()): LocalFinancials {
  const c = normCode(code);
  if (c === "LBP") return confirmRate(d, now);
  const book = d.rates?.[c];
  if (!book) return d;
  return { ...d, rates: { ...d.rates, [c]: { ...book, updatedAt: now.toISOString() } } };
}

/**
 * Rate staleness, phase 1 (owner-approved 2026-11-05): "the rate is still
 * correct". Stamps lbpRateUpdatedAt and nothing else -- the rate, the dated
 * log and settingsUpdatedAt stay as they are.
 *
 * Not recordRateEdit(d, sameValue): that advances settingsUpdatedAt.lbpRate
 * and writes today's log entry with a later `at`, so a confirm on one phone
 * beat a real change made earlier the same day on another, and the merged
 * rate came back as the old value (probe; lib/confirm-rate.test.ts). Leaving
 * the edit time alone means a real change always wins a two-sided clash
 * (owner's answer 1); the stamp is still part of the setting's fingerprint
 * (syncSeen SETTING_FIELDS), so a confirm on one device alone still syncs.
 *
 * No undo, deliberately: it changes no figure, only how long the staleness
 * warning stays quiet.
 */
export function confirmRate(d: LocalFinancials, now: Date = new Date()): LocalFinancials {
  return { ...d, lbpRateUpdatedAt: now.toISOString() };
}

/**
 * The rate in effect for a given month, guarded on both sides.
 *
 * The double `rateOrDefault` is not redundant: the live rate is the FALLBACK argument
 * (used when the history has no entry for that month) and the stored entry is the
 * RETURN value. Either can be zero independently — a poisoned history entry defeats
 * any guard on the live rate, which is exactly why guarding `toUSD` alone left six
 * sites exposed (2.4.72).
 *
 * Deliberately NOT folded into `valueForMonth` itself: that lookup also serves
 * `incomeHistory`, where zero is legitimate (a genuinely unemployed month —
 * computeDashboard keeps `income` raw so a $0 account reads as $0, with `incomeSafe`
 * handling ratios separately). A guard inside the generic lookup would silently
 * rewrite real data to fix a rate problem.
 */
export function rateForMonth(
  history: CycleHistory | undefined, ym: CycleKey, liveRate: number,
): number {
  return rateOrDefault(valueForMonth(history, ym, rateOrDefault(liveRate)));
}

/**
 * The lira rate a cycle is counted at: its own from the history, or the last one before it. A cycle from before the history
 * takes the rate in effect on its last day (rateOn), which a later rate edit doesn't change; the live rate would.
 */
export function rateForCycle(d: LocalFinancials, ym: CycleKey): number {
  if (d.lbpRateHistory?.some((h) => h.ym <= ym)) return rateForMonth(d.lbpRateHistory, ym, lbpRateOf(d));
  const end = cycleBounds(ym, paydayOf(d)).end;
  return rateOn(d, isoLocalDay(new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1)));
}

/**
 * The historized LBP→USD converter, built once. Four files had independently declared
 * this exact lambda (`computeDashboard.ts` x3, `printReport.ts`), each dividing by a raw
 * `valueForMonth(...)` result. The factory derives the rate from `data` (rateForCycle)
 * rather than taking it as a parameter.
 *
 * `currency: string | undefined` rather than the narrower `Currency` that `toUSD` takes:
 * every existing call site passes a loose string, and widening them would mean a wave of
 * casts for a defensive change.
 */
export function makeToUSDForMonth(data: LocalFinancials): (amount: number, currency: string | undefined, ym: CycleKey) => number {
  return (amount, currency, ym) => {
    if (currency === "LBP") return amount / rateForCycle(data, ym);
    if (!currency || currency === "USD") return amount;
    // 9-N phase 2: another currency has no per-period history; its month's rate is the one in effect on the period's
    // last day (for the period under way, the latest entry so far), which is what lbpRateHistory holds for LBP.
    const end = cycleBounds(ym, paydayOf(data)).end;
    const lastDay = isoLocalDay(new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1));
    return toUSDOn(data, amount, currency, lastDay) ?? 0;
  };
}

/**
 * lbpRateAtEntry for a NEW record being created right now, given its
 * currency and the current lbpRate -- USD needs no rate, so this returns
 * an empty object for it (spread into a new record's literal, exactly
 * like the existing `...(rec.category ? {category: rec.category} : {})`
 * pattern already used at several creation sites in InputPanel.tsx).
 * Every currency-picker creation site should use this rather than
 * inlining the currency === "LBP" check itself -- see docs/ROADMAP.md
 * Phase 1.2: a manual audit of every construction site missed three real
 * ones on the first pass, in a codebase with a documented habit of
 * parallel screen-level logic (GoalsScreen re-implementing InputPanel's
 * goal contribution, for one) -- a shared helper means a future
 * currency-aware site inherits correct rate capture for free.
 */
export function withRate(currency: Currency, lbpRate: number): { lbpRateAtEntry?: number } {
  return currency === "LBP" ? { lbpRateAtEntry: lbpRate } : {};
}

/**
 * InputPanel split, S4 (session 55): a new goal's record, as My Finances' "+ Add goal" and the Wishlist's
 * "save toward a goal" each built it by hand. The saved figure and the opening amount start equal (plan H 5a:
 * progress = the opening amount + contributions). The currency is locked at creation and never editable
 * afterward: contributions are recorded against the goal in it, and changing it later would silently
 * reinterpret them (see buildGoalContributionTx). The caller marks the edit (`edited`). Achievement is not
 * set here: that is goalAchievement's rule.
 */
export function buildNewGoal(
  input: { name: string; emoji: string; targetAmount: number; openingAmount: number; currency: Currency; targetDate: string },
  lbpRate: number,
): StoredGoal {
  return {
    id: uid(), name: input.name, emoji: input.emoji,
    targetAmount: input.targetAmount,
    currentAmount: input.openingAmount,
    openingAmount: input.openingAmount,
    currency: input.currency,
    ...withRate(input.currency, lbpRate),
    targetDate: input.targetDate,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Session 69 (step C): a new debt's record, as My Finances' "+ Add debt" and the entry form's "A new debt" each
 * build it. A brand-new debt has no history yet, so its starting balance IS its opening balance (Phase 2.6.1). The
 * currency is locked at creation, with the rate it was entered at for a lira debt. The caller marks the edit.
 */
export function buildNewDebt(
  input: { name: string; balance: number; apr: number; minPayment: number; currency: Currency; openedDate?: string },
  lbpRate: number,
): StoredDebt {
  return {
    id: uid(), name: input.name,
    balance: input.balance,
    apr: input.apr,
    minPayment: input.minPayment,
    currency: input.currency,
    ...withRate(input.currency, lbpRate),
    createdAt: new Date().toISOString(),
    ...(input.openedDate ? { openedDate: input.openedDate } : {}),
    openingBalance: input.balance,
  };
}

// ── Money precision (2026-08-17 audit follow-up, "Option B") ──────────────
// All money in this app is a native JS number (float dollars), not integer
// cents — see docs/AUDIT_2026-08.md, 2.4.16. That's a deliberate choice
// (no stored-data migration for a live app), not an oversight, but it means
// two things have to be true everywhere money is handled: round at the
// edges only, and never use exact equality on a value that came out of
// arithmetic. These two functions are the single, shared way to do both —
// duplicating either one locally anywhere is exactly the mistake this
// exists to prevent (see toUSD's own doc comment above for how that's
// already gone wrong once with a much simpler one-liner).

/**
 * Rounds to the nearest cent. Apply this at a *boundary* — formatting for
 * display, or the moment a computed value is written into stored/settled
 * data (an account's new balance, a total that gets persisted) — and
 * nowhere else. Rounding a value mid-calculation (e.g. every iteration of
 * a month-by-month simulation) doesn't fix float imprecision, it just
 * re-introduces a smaller, compounding version of it on every step instead
 * of once at the end; debtEngine.ts's own simulation loop is the concrete
 * example this matters for.
 *
 * n * 100 is read back at 15 significant digits before rounding: a decimal
 * like 1.005 is stored as 1.00499999..., so the plain product lands just
 * under the half cent and rounds down. 15 digits is what a double holds
 * exactly, so this only removes that storage error.
 */
export function roundMoney(n: number): number {
  return Math.round(Number((n * 100).toPrecision(15))) / 100;
}

/**
 * Tolerance-based equality for a money value that came out of arithmetic
 * (a sum, a subtraction, a currency conversion) — floats accumulate
 * representation error (the textbook case: 0.1 + 0.2 !== 0.3), so a direct
 * === on a computed amount is a latent bug even when the two values are
 * "the same" in every sense that matters for currency. Not needed for a
 * raw, directly-stored field that's simply replaced wholesale on every
 * edit (e.g. the income figure the user types into Setup) — nothing has
 * ever done arithmetic on it, so it can't have drifted. It IS needed for
 * anything built from a sum, difference, or conversion, and especially
 * for anything that accumulates over many edits over time (an emergency
 * fund balance nudged up and down by many transactions, a debt balance
 * paid down over many months).
 *
 * Default epsilon is half a cent — tighter than roundMoney's own
 * cent-level rounding, so two values that are already both rounded and
 * genuinely equal always compare equal, while still absorbing ordinary
 * float dust from a chain of additions/subtractions.
 */
export function moneyEquals(a: number, b: number, epsilon = 0.005): boolean {
  return Math.abs(a - b) < epsilon;
}

/** Format an ISO date string (YYYY-MM-DD or full ISO) as DD/MM/YYYY for display. */
export function fmtDate(iso: string | undefined | null): string {
  if (!iso) return "";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

// Date-only strings ("YYYY-MM-DD") parse as UTC midnight per spec, but every
// caller of monthlyEquivalent/recurringPaidSoFar constructs `asOf` as LOCAL
// midnight (`new Date(y, m, 1)` or `new Date(\`${ym}-01T00:00:00\`)`). East of
// UTC (e.g. Beirut: UTC+2 in winter, UTC+3 in summer) that mismatch makes a recurring item's own start
// date compare as *later* than local midnight of that same calendar day, so
// its first month is silently skipped. Appending a local time-of-day makes
// the parse match how callers build `asOf`, everywhere both are meant to be
// compared as plain local dates. (nextOccurrence deliberately keeps the UTC
// parse -- it extracts UTC day/month/year from `start` for DST-safe
// month-increment arithmetic, not local comparison, so this fix doesn't apply there.)
export function parseLocalDate(iso: string): Date {
  return new Date(`${iso}T00:00:00`);
}

/**
 * Whether this recurring item is currently active (started, not past its end
 * date, not exhausted by a totalAmount cap) as of the given date --
 * independent of whether THIS cycle's automatic accrual happens to be
 * suppressed because it was already logged as a real transaction (see
 * isPaidThisCycle). Conflating the two used to make a just-paid, still-very-
 * much-active subscription read as "ended" everywhere monthlyEquivalent hit
 * 0 for either reason (InputPanel's badge, RecurringScreen's totals,
 * printReport's PDF row) -- callers that care about "is this item over"
 * should use this, not `monthlyEquivalent(...) === 0`.
 */
export function isRecurringActive(r: StoredRecurring, asOf: Date = new Date()): boolean {
  const start = parseLocalDate(r.startDate);
  if (asOf < start) return false;

  // NO totalAmount CHECK HERE, deliberately (2.4.112). "Active" is now a
  // pure CALENDAR question: has it started, and has its endDate passed.
  //
  // This used to estimate exhaustion from elapsed time -- totalPeriods x
  // 30.4375 days from startDate. Under confirm-on-due that is the wrong
  // question: a cycle can sit unconfirmed indefinitely, so calendar time
  // elapsed and money actually paid are different things (2.4.25 fixed the
  // identical reasoning error in recurringPaidSoFar, and nextConfirmTarget
  // already routed around this one rather than removing it). The effect was
  // an item reading "ended" at $0 on four surfaces while Overview was still
  // demanding thirteen overdue payments for it.
  //
  // Exhaustion has a correct answer already -- recurringPaidSoFar /
  // remainingInstallments. A caller that needs it asks for it; InputPanel's
  // "Ended" badge does exactly that. Keeping a second, worse answer to a
  // question that already has a good one is what produced 2.4.110.

  const end = r.endDate ? parseLocalDate(r.endDate) : null;
  if (end && asOf > end) return false;

  return true;
}

/** Whether this cycle's automatic pro-rated accrual is suppressed because a real transaction already covered it (lastPaidCycle) -- see monthlyEquivalent/isRecurringActive. */
export function isPaidThisCycle(r: StoredRecurring, asOf: Date = new Date()): boolean {
  if (!r.lastPaidCycle) return false;
  const asOfYm = `${asOf.getFullYear()}-${String(asOf.getMonth() + 1).padStart(2, "0")}`;
  return asOfYm === r.lastPaidCycle;
}

/**
 * Monthly cost as of a given date, 0 if not active (isRecurringActive) or if
 * this cycle's accrual is already covered by a logged transaction
 * (isPaidThisCycle) -- for actual spend/budget math, where double-counting a
 * paid cycle would be wrong. Displays wanting a stable "what this costs"
 * figure should use nominalMonthlyEquivalent.
 *
 * DELIBERATELY NOT MADE PAYMENT-AWARE alongside nominalMonthlyEquivalent
 * (2.4.112). Its only caller is historizedRecurringContribution, and only on
 * the GRANDFATHERED pre-cutover branch -- a historical accrual for a month
 * that closed before confirm-on-due applied. "Is this item exhausted today"
 * is the wrong question there; the right one would be "as of that month",
 * which needs a point-in-time ledger this does not have. Threading
 * `transactions` here would reach 19 call sites across 6 files to change a
 * figure that should not change.
 */
export function monthlyEquivalent(r: StoredRecurring, asOf: Date = new Date()): number {
  if (!isRecurringActive(r, asOf)) return 0;
  if (isPaidThisCycle(r, asOf)) return 0;
  return orZero(r.amount) * FREQ_MONTHLY[r.frequency];
}

/**
 * A recurring item's stable "what this costs" figure for display
 * (RecurringScreen's totals, InputPanel's list, printReport's PDF) --
 * ignores this-cycle payment suppression, unlike monthlyEquivalent. Never
 * use this for spend/budget totals.
 *
 * `transactions` is REQUIRED, not optional (2.4.112). A committed monthly
 * load must be 0 for an item whose cap is spent, and exhaustion is a
 * payment question -- isRecurringActive deliberately no longer guesses it
 * from elapsed calendar time. Required rather than defaulted so the
 * compiler enumerates every call site: an optional parameter here would let
 * a forgetful caller silently inherit the pre-2.4.112 answer, which is the
 * shape of 2.4.81 and 2.4.85.
 *
 * `recurringPaidSoFar`, not `remainingInstallments === null`: both answer
 * "is it finished" identically, and the first is ~28x cheaper because it
 * does not walk cycles (2.4.113). This runs 3N times per RecurringScreen
 * render, so the difference is worth the less obvious-looking call.
 */
export function nominalMonthlyEquivalent(
  r: StoredRecurring, transactions: StoredTransaction[], data: LocalFinancials, asOf: Date = new Date(),
): number {
  if (!isRecurringActive(r, asOf)) return 0;
  if (r.totalAmount != null && r.totalAmount > 0 && recurringPaidSoFar(r, transactions, data) >= r.totalAmount) return 0;
  return orZero(r.amount) * FREQ_MONTHLY[r.frequency];
}

/**
 * P3-A (owner, session 33, DECISIONS_PENDING 25): what the recurring items cost each month, in USD at
 * today's rate -- the nominal cost (nominalMonthlyEquivalent), so a bill just paid still counts. One total,
 * read by Recurring's "Total committed monthly" and Projections' "free after your commitments".
 */
export function committedMonthlyUSD(data: LocalFinancials, asOf: Date = new Date()): number {
  const toUSDLive = makeToUSDLive(data);
  return (data.recurring ?? []).reduce((s, r) => s + toUSDLive(nominalMonthlyEquivalent(r, data.transactions, data, asOf), r.currency), 0);
}

const DAY_FREQ_LENGTH: Partial<Record<RecurringFrequency, number>> = { weekly: 7, biweekly: 14 };
const MONTH_FREQ_LENGTH: Partial<Record<RecurringFrequency, number>> = {
  monthly: 1, every2months: 2, quarterly: 3, biannually: 6, yearly: 12,
};

/**
 * Whether a computed occurrence is actually real -- not past endDate, and
 * not beyond the totalAmount cap. `cycleIndex` is 0 for `start` itself, 1
 * for the occurrence one period after it, etc.; the payments before this one
 * come to cycleIndex x amount, and this one is real while that leaves
 * something of the total owed (the last can be smaller: $1,000 at $300 is
 * 300, 300, 300, 100). Deliberately an EXACT
 * cycle count, not recurringPaidSoFar's elapsed-real-time approximation --
 * that approximation underestimates real cycle counts by a full period or
 * more even for a monthly item at short horizons (e.g. 500/mo, 60 real
 * days after start, 3 real cycles already occurred: it reports only 1).
 * Fine for its own actual purpose (InputPanel.tsx's "$X of $Y paid"
 * display, an approximate progress figure), wrong for deciding whether a
 * specific computed date is a real occurrence at all -- so this check
 * doesn't call it.
 */
function withinRecurringBounds(r: StoredRecurring, candidate: Date, cycleIndex: number): boolean {
  if (r.endDate && candidate > new Date(r.endDate)) return false;
  if (r.totalAmount != null && r.totalAmount > 0 && r.amount !== null && r.amount > 0 && roundMoney(r.totalAmount - cycleIndex * r.amount) <= 0) return false;
  return true;
}

/** Next date this recurring item is due on/after the day `asOf`, or null if it's already ended (by end date or total-amount cap). */
export function nextOccurrence(r: StoredRecurring, asOf: CalendarDay = todayCalendarDay()): Date | null {
  // "Due on/after asOf" is a calendar-day question, so asOf IS a day (session
  // 4): occurrences are built at UTC midnight, and so is the day they are
  // compared with. Until then asOf was an instant read back by its LOCAL day,
  // while callers passed the UTC midnight of theirs -- yesterday, west of UTC.
  const asOfDay = dayStart(asOf);
  const start = new Date(r.startDate);

  // Bounds are checked against the date each branch actually COMPUTES,
  // never against asOfDay (the query point) -- checking the query point
  // only asks "has the item already ended by the time I'm asking," not
  // "is the date I'm about to return still a real occurrence." Those agree
  // when the next real cycle is also before the boundary, and silently
  // disagree the moment it isn't: querying from just before an item's end
  // (or its total-amount cap) can still compute a candidate PAST it --
  // found while writing dueCycles' own tests (Phase 2.5.2), confirmed to
  // also affect upcomingRenewals live today, not just new code.
  if (asOfDay <= start) {
    return withinRecurringBounds(r, start, 0) ? start : null;
  }

  const dayLen = DAY_FREQ_LENGTH[r.frequency];
  if (dayLen != null) {
    const msPerPeriod = dayLen * 24 * 60 * 60 * 1000;
    // ceil, not floor+1 -- when asOfDay lands exactly on a period boundary
    // (due exactly today), floor+1 skips past it to the following period;
    // ceil correctly returns that boundary itself, matching "on/after".
    const periodsElapsed = Math.ceil((asOfDay.getTime() - start.getTime()) / msPerPeriod);
    const candidate = new Date(start.getTime() + periodsElapsed * msPerPeriod);
    return withinRecurringBounds(r, candidate, periodsElapsed) ? candidate : null;
  }

  // Clamp to the target month's actual last day instead of letting
  // Date.setMonth overflow into the following month — a naive
  // next.setMonth(next.getMonth() + monthLen) on Jan 31 + 1 month lands on
  // March 3 (Feb only has 28/29 days), silently skipping a February
  // occurrence and shifting the recurring day going forward.
  const monthLen = MONTH_FREQ_LENGTH[r.frequency] ?? 1;
  const targetDay = start.getUTCDate();
  const startMonthIndex = start.getUTCFullYear() * 12 + start.getUTCMonth();

  /**
   * The k-th occurrence, closed form.
   *
   * This is exactly what the loop this replaced computed, and it is a pure
   * function of k for a reason worth stating: clamping only ever changes
   * the DAY, never the month, so the month index advances by exactly
   * monthLen per cycle no matter how many short months are crossed. A
   * 31st-of-the-month item clamped to Feb 28 still resumes on Mar 31,
   * because targetDay is read from `start` each time rather than carried
   * forward -- which is the behaviour the old loop had, and the reason
   * `next.setMonth(+1)` cannot be used here (see the comment above).
   */
  const occurrenceAt = (k: number): Date => {
    const mi = startMonthIndex + k * monthLen;
    const y = Math.floor(mi / 12);
    const m = mi % 12;
    const daysInMonth = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return new Date(Date.UTC(y, m, Math.min(targetDay, daysInMonth)));
  };

  // 2.4.109 cause 2: this used to be a loop from `start`, so every call
  // cost O(months since startDate) and dueCycles -- which calls this once
  // per cycle -- was O(N^2). The day-frequency branch above has always been
  // closed-form; this brings the monthly branch into line.
  //
  // Month arithmetic gets within one cycle of the answer; day-of-month
  // clamping is what can put it on either side, so the two corrections
  // below run at most once or twice each. Occurrences strictly increase
  // (the month always advances), so both terminate.
  const asOfMonthIndex = asOfDay.getUTCFullYear() * 12 + asOfDay.getUTCMonth();
  let cycleIndex = Math.max(0, Math.ceil((asOfMonthIndex - startMonthIndex) / monthLen));
  while (cycleIndex > 0 && occurrenceAt(cycleIndex - 1) >= asOfDay) cycleIndex--;
  // Strictly-less-than, matching the old loop: stop as soon as the
  // occurrence is on/after asOfDay and return that, rather than advancing
  // past an exact match (the same boundary bug as the day-frequency branch).
  while (occurrenceAt(cycleIndex) < asOfDay) cycleIndex++;

  const next = occurrenceAt(cycleIndex);
  return withinRecurringBounds(r, next, cycleIndex) ? next : null;
}

/**
 * How much has been paid so far on a totalAmount-capped recurring item --
 * purely the sum of real, recurringId-linked confirmed transactions,
 * clamped at the cap. No grandfathered credit for pre-cutover cycles (2.4.31
 * fix, re-rated Launch Blocker 2026-08-25): a grandfathered cycle used to
 * count as paid on the strength of the migration's own "settled" assumption
 * alone, with zero StoredTransaction behind it -- confirmed live on the
 * owner's account, where an item with no real pre-migration history (data
 * collection started the same week as the migration) showed "$1,500 paid"
 * against exactly one real $750 transaction. `isCycleOverdue`'s grandfather
 * check is untouched -- it suppresses a different thing (alert flooding for
 * genuinely old history) and was never justified by the same reasoning this
 * function's old grandfathering was. See pendingBackfillCycles for how a
 * real, long-history item recovers an accurate figure: by explicit backfill
 * confirmation, not by assumption.
 *
 * Counts every confirmed transaction regardless of its own date (2.4.30) --
 * a cycle confirmed early (before its due date) is genuinely paid; excluding
 * it here understated "paid so far" for anyone who pays ahead, and worse,
 * let the SAME item's own cap check (nextConfirmTarget, below) miss real
 * confirmed amounts and keep offering cycles past what totalAmount actually
 * allows -- the same blind spot that let repeat confirms silently exceed
 * the cap.
 */
export function recurringPaidSoFar(r: StoredRecurring, transactions: StoredTransaction[], data: LocalFinancials): number {
  if (!r.totalAmount || r.amount === null || r.amount <= 0) return 0;
  // Phase 2.6.3b: a soft-deleted confirming transaction no longer counts --
  // same reasoning as isCycleConfirmed above.
  // Item 3d (owner, session 25): each row in the item's own currency, at the
  // rate on the row's own day. A confirmed row can be in the other currency
  // (the edit sheet changes it), and its raw amount was added as is: one
  // L£8,950,000 payment read as 8,950,000 toward a $300 cap.
  const confirmedSum = countedTransactions(transactions)
    .filter((t) => t.recurringId === r.id)
    .reduce((s, t) => s + inCurrencyOn(data, t.amount, t.currency, r.currency, t.date), 0);
  return Math.min(r.totalAmount, confirmedSum);
}

/**
 * Pre-cutover cycles for a grandfathered, capped recurring item that have no
 * confirming transaction yet -- available to backfill (2.4.31 fix) rather
 * than assumed paid. Only meaningful for items with both a totalAmount cap
 * (recurringPaidSoFar's cap is the only thing a grandfathered cycle used to
 * distort) and a confirmCutoverDate (nothing to backfill for a v3-native
 * item, which never had grandfathering to begin with). Confirming one of
 * these via buildRecurringConfirmLog, dated to its own historical due date
 * (not today), is the deliberate, opt-in way a user with real pre-migration
 * history restores an accurate progress figure -- under-counting by default,
 * correct only through an explicit action, never the reverse.
 */
export function pendingBackfillCycles(r: StoredRecurring, transactions: StoredTransaction[]): Date[] {
  if (!r.confirmCutoverDate || !r.totalAmount || isMissing(r.amount)) return [];
  const cutover = storedDay(r.confirmCutoverDate);
  const uncapped: StoredRecurring = { ...r, totalAmount: null };
  return dueCycles(uncapped, storedDay(r.startDate), cutover)
    .filter((d) => d < dayStart(cutover))
    .filter((d) => !isCycleConfirmed(r, d, transactions));
}

/**
 * Builds the real transaction and lastPaidCycle stamp for the "Log payment"
 * action (Overview's Renewing-soon list) -- both derived from the SAME
 * `due` value, so they can never disagree about which month they refer to.
 *
 * Previously the transaction was dated `now` (today, when clicked) while
 * the suppression stamp targeted `due`'s month (the cycle being paid). Those
 * agree only when `due` happens to fall in the same calendar month as the
 * click. The button is only ever shown within RENEWAL_WINDOW_DAYS (7 days)
 * of `due`, so for any item due on the 1st, the entire window in which the
 * button is clickable sits in the PRIOR month -- every legitimate use hit
 * the disagreement, not an edge case. The result was a same-month double
 * count (live estimate never suppressed, stacked with the new real
 * transaction) and a phantom next-month suppression (estimate, row, and
 * renewal reminder all silently zeroed with no transaction ever dated in
 * it). Dating the transaction to `due` instead of `now` closes both by
 * construction: whichever month `cycleYm` suppresses is exactly the month
 * the new transaction is dated in.
 *
 * `due` is already anchored at UTC midnight of a specific calendar day by
 * nextOccurrence's own construction, so slicing its ISO string is exact --
 * no local/UTC ambiguity to introduce here (unlike deriving a date from a
 * live "now" instant).
 *
 * `lbpRate` (Phase 1.2) is captured onto the created transaction via
 * withRate as its lbpRateAtEntry, if r.currency is LBP -- the CURRENT live
 * rate, not a historical lookup for due's month, since due can be a few
 * days in the future (paid early) and there's no historical rate for a
 * month that hasn't happened yet. "The rate at which this was entered"
 * means the rate at the moment of this real, settled action -- unlike the
 * recurring template itself, which never gets a rate at all (see
 * StoredRecurring's own comment).
 */
export function buildRecurringPaymentLog(r: StoredRecurring, lbpRate: number, now: Date = new Date()): { tx: StoredTransaction; cycleYm: string } | null {
  if (isMissing(r.amount)) return null; // TODO 152: no entry from a missing amount
  const due = nextOccurrence(r, calendarDayOf(now));
  if (!due) return null;
  const dueISO = due.toISOString().slice(0, 10);
  const cycleYm = dueISO.slice(0, 7);
  const tx: StoredTransaction = {
    id: uid(), amount: r.amount, currency: r.currency, bucket: r.bucket,
    ...(r.category ? { category: r.category } : {}),
    ...withRate(r.currency, lbpRate),
    description: r.name, date: dueISO, paymentMethod: "cash",
  };
  return { tx, cycleYm };
}

/**
 * Every due date this recurring item has between `from` and `to`
 * (inclusive of both ends), for enumerating past cycles to check for
 * confirmation/overdue status (Phase 2.5) -- nextOccurrence only ever
 * answers "what's the next due date on/after asOf," never a full list, and
 * can't itself walk backward. Built by repeatedly calling nextOccurrence
 * and advancing past each result, rather than reimplementing its
 * day-length/month-length stepping logic a second time -- the two
 * functions are structurally incapable of disagreeing about what "the next
 * cycle after X" means, since only one of them actually computes it.
 * `from` and `to` are calendar days (session 4); the dates returned are
 * the UTC midnights of the due days, as nextOccurrence builds them.
 *
 * No longer needs to re-validate endDate/totalAmount itself -- it used to
 * (found while writing this function's own tests, Standing Rule 4:
 * nextOccurrence checked those bounds against the query point, not the
 * date it actually computed, so a call from just before an item's end
 * could still return a date past it). Fixed at the source in nextOccurrence
 * itself once found (see its own doc comment) -- it now returns null the
 * moment a computed candidate is out of bounds, which the `!next` check
 * below already handles.
 */
export function dueCycles(r: StoredRecurring, from: CalendarDay, to: CalendarDay, limit = Infinity): Date[] {
  const cycles: Date[] = [];
  const end = dayStart(to);
  let cursor = from;
  // `limit` is how many cycles the CALLER will actually read. It is not a
  // second correctness bound -- `to` is still the only thing deciding which
  // cycles exist -- it just stops the walk once the answer is complete.
  //
  // 2.4.109: without it, remainingInstallments walked a 100-year horizon to
  // build 1194 cycles and then used 9, which cost ~350ms synchronously on
  // three screens. The 5000 safety cap below is unchanged and still the
  // backstop; this is the ordinary bound.
  const stopAt = Math.min(limit, 5000);
  // Generous safety cap, not a realistic limit (a weekly item over 90+
  // years) -- each iteration strictly advances cursor past the cycle it
  // just recorded, so nextOccurrence's own determinism already guarantees
  // termination; this is just insurance against a future change to that
  // guarantee silently reintroducing an infinite loop here.
  for (let i = 0; i < stopAt; i++) {
    const next = nextOccurrence(r, cursor);
    if (!next || next > end) break;
    cycles.push(next);
    cursor = dayAfter(next);
  }
  return cycles;
}

/**
 * The calendar day after an occurrence -- where a walk over occurrences
 * resumes. Plain day arithmetic, so it means the same in every zone. (It
 * used to add 24 hours to the instant, which west of UTC was still the same
 * local day: TIME-06, TIME-07. Session 3 stepped by the local midnight
 * instead; with calendar days there is no zone left to step around.)
 */
export function dayAfter(occurrence: Date): CalendarDay {
  return addDays(occurrenceDay(occurrence), 1);
}

/**
 * How many future payments remain for a bounded recurring item, and the
 * date of the last one -- null for an indefinite item (neither endDate nor
 * totalAmount set) or one that's already ended, since there's nothing to
 * show in either case. F2's own product-surface gap (docs/ROADMAP.md):
 * endDate exclusion and the totalAmount cap were already built and tested,
 * this is the first thing that reads "how many are left" back out of them.
 *
 * endDate-only is a pure calendar question -- dueCycles already has the
 * exact answer, no transactions needed. When totalAmount is set (alone or
 * alongside endDate), "how many remain" is anchored to recurringPaidSoFar
 * -- the SAME real, confirmed-dollars figure InputPanel's own "$X of $Y
 * paid" progress bar already shows -- rather than nextOccurrence's own
 * calendar-position totalAmount check (withinRecurringBounds), which
 * assumes every past cycle landed exactly on schedule and undercounts the
 * moment a real payment is missed, late, or (2.4.31) pre-cutover history
 * was never backfilled -- confirmed live (RED before this fix): 2 of 9
 * cycles actually confirmed reads "7 remain," not the "2 remain" a naive
 * elapsed-time walk from `asOf` would report. The walk to find where the
 * real remaining count ENDS therefore uses an UNCAPPED copy (totalAmount
 * stripped) for exactly the same reason `pendingBackfillCycles` already
 * does -- a real `endDate`, if also set, is an independent cutoff and
 * stays in effect either way.
 */
export function remainingInstallments(
  r: StoredRecurring, transactions: StoredTransaction[], data: LocalFinancials, asOf: CalendarDay = todayCalendarDay(),
): { count: number; endsOn: Date } | null {
  if (!r.endDate && !r.totalAmount) return null;
  // The walk starts at asOf: dueCycles' first step is nextOccurrence(r, asOf)
  // itself (this used to look the next occurrence up first, to the same end).

  if (!r.totalAmount) {
    const cycles = dueCycles(r, asOf, storedDay(r.endDate!));
    return cycles.length ? { count: cycles.length, endsOn: cycles[cycles.length - 1] } : null;
  }

  if (isMissing(r.amount)) return null; // TODO 152: no instalments worked out from a missing amount
  const remainingAmount = r.totalAmount - recurringPaidSoFar(r, transactions, data);
  if (remainingAmount <= 0) return null;
  const byAmount = Math.ceil(remainingAmount / r.amount);

  const uncapped: StoredRecurring = { ...r, totalAmount: null };
  // No real endDate to bound the walk -- 100 years out is far past anything
  // a real remaining balance could realistically reach; this is a
  // placeholder ceiling for the walk, not a claim about the item itself.
  const to = r.endDate ? storedDay(r.endDate) : asCalendarDay(`${Number(asOf.slice(0, 4)) + 100}-01-01`);
  // Bounded by byAmount: the next line reads at most that many, so any
  // further cycle the walk produced would be built and discarded. When an
  // endDate truncates first the limit simply never binds, which is what
  // keeps this output-identical (see recurring-bounds.matrix.test.ts).
  const cycles = dueCycles(uncapped, asOf, to, byAmount);
  if (cycles.length === 0) return null; // endDate already passed
  const count = Math.min(byAmount, cycles.length);
  return { count, endsOn: cycles[count - 1] };
}

/**
 * The date from which a bounded recurring obligation stops consuming
 * monthly capacity -- null for an item that never will (indefinite, or
 * already exhausted, in which case the capacity is already in hand and
 * announcing a future step would promise it twice).
 *
 * F2's forward-capacity half (docs/ROADMAP.md, Phase 3). The reason this
 * exists rather than callers just reading `r.endDate` is that
 * `capacityByMonth` was built filtering on `endDate !== null` alone, which
 * silently treats every `totalAmount`-capped item as indefinite -- and a
 * university instalment plan capped at a total is exactly that shape. The
 * owner's own Uni item (endDate null, totalAmount 6750) is the only bounded
 * obligation in the real data, so the endDate-only filter produced a
 * permanently flat capacity line while looking like it worked.
 *
 * The two bound types answer DIFFERENT questions and are deliberately not
 * conflated here:
 *
 *   endDate     already means "the item terminates on this date," which is
 *               itself a freed-from date. Passed through unchanged, so
 *               every existing capacityByMonth expectation holds exactly
 *               and this function adds no behaviour for endDate items.
 *   totalAmount resolves via remainingInstallments to `endsOn`, which means
 *               "the date of the LAST OWED payment" -- that payment is
 *               still due, so capacity is NOT free that cycle. Freed-from
 *               is the cycle that would have followed it.
 *
 * Treating `endsOn` as freed-from directly would put the step one cycle
 * early: for Uni that is April 2027 instead of May 2027, in a month where
 * $750 is genuinely still owed.
 *
 * The following cycle is read out of dueCycles rather than computed as
 * "endsOn + 1 day, then query" on purpose. nextOccurrence normalizes its
 * `asOf` with LOCAL getters, so a UTC-midnight date + 1 day can normalize
 * back a calendar day for a negative-offset user -- the exact class of
 * off-by-one this file's own comments already warn about. Taking index 1 of
 * a walk anchored AT `endsOn` is immune to that drift: index 0 is `endsOn`
 * itself whichever way the query point rounds, so index 1 is the next real
 * cycle either way. It also keeps the offset on the item's own frequency,
 * so a weekly item frees a week later rather than a month later.
 */
export function capacityFreedFrom(
  r: StoredRecurring, transactions: StoredTransaction[], data: LocalFinancials, asOf: CalendarDay = todayCalendarDay(),
): Date | null {
  // 2.4.110: THE EARLIER OF THE TWO BOUNDS, not whichever is checked first.
  //
  // This used to `return new Date(r.endDate)` before looking at the cap at
  // all, so an item with both bounds reported the endDate even when the
  // money ran out years earlier -- disagreeing with remainingInstallments
  // about the same item. `totalAmount` is a statement about MONEY: once the
  // cap is spent the obligation is genuinely over. `endDate` is an outer
  // boundary, "no later than", not a schedule; an item that has paid out
  // its cap does not resume because its endDate has not arrived yet.
  const endBound = r.endDate ? new Date(r.endDate) : null;
  if (!r.totalAmount) return endBound; // endDate only, or neither

  const remaining = remainingInstallments(r, transactions, data, asOf);
  // Cap already met: the obligation is over NOW, so there is no future step
  // to report -- including when an endDate is still outstanding, which
  // previously returned that endDate and promised capacity the user already
  // has (ProjectionsScreen's own note at :99).
  if (!remaining) return null;

  // Uncapped for the same reason remainingInstallments strips it: the walk
  // needs to reach the cycle PAST the cap, which the cap itself refuses to
  // generate.
  const uncapped: StoredRecurring = { ...r, totalAmount: null };
  const endsOn = occurrenceDay(remaining.endsOn);
  const horizon = addDays(endsOn, 366); // bounds the search for the one cycle after endsOn; a yearly cycle is at most 366 days on
  const capBound = dueCycles(uncapped, endsOn, horizon, 2)[1] ?? null;

  if (!capBound) return endBound;
  if (!endBound) return capBound;
  return capBound <= endBound ? capBound : endBound;
}

/**
 * Whether a real, confirmed transaction exists for this exact cycle --
 * keyed by the cycle's own due DATE (YYYY-MM-DD), not its month. A weekly
 * or biweekly item can have several distinct due dates within the same
 * calendar month; keying by month would let confirming one silently also
 * "confirm" every other cycle sharing it, the same class of quiet
 * correctness gap this model exists to remove. `dueDate` is expected to be
 * the exact Date dueCycles/nextOccurrence produced for this cycle. Matches
 * `cycleDate` when present (2.4.30, finding A -- `date` is the real payment
 * date, which can differ from the cycle it confirms); falls back to `date`
 * for transactions confirmed before `cycleDate` existed, where `date` was
 * always the due date itself. Explicit `cycleDate: null` (2.4.32, finding
 * 4b) is a deliberate detach and never matches, even if `date` happens to
 * coincide with `dueDate` -- falling back to `date` here would make
 * detaching a no-op for the one case (date left unedited) it's most likely
 * used for.
 */
export function isCycleConfirmed(r: StoredRecurring, dueDate: Date, transactions: StoredTransaction[]): boolean {
  const dueISO = dueDate.toISOString().slice(0, 10);
  return confirmedCycles(transactions).get(r.id)?.has(dueISO) ?? false;
}

/**
 * R4 (session 55): each recurring item's confirmed cycle days in one transaction list, built in one pass and kept
 * for as long as the list lives. isCycleConfirmed used to scan the whole list for every cycle it was asked about,
 * and the dashboard asks about every cycle of every item since it started, on every change: entries × items ×
 * cycles. Lists are never changed in place (every write makes a new array), so a list's index stays right; a new
 * list gets its own. Weakly held: a list nothing uses any more is forgotten with its index.
 *
 * The rules are the scan's, unchanged:
 * - Phase 2.6.3b: a soft-deleted transaction never counts as confirming -- deleting it un-pays the cycle, with no
 *   special-case code needed anywhere that calls this (isCycleOverdue, nextConfirmTarget, pendingBackfillCycles all
 *   inherit this for free, since none of them reads `transactions` any other way).
 * - Only the item's own rows (`recurringId`); an explicit `cycleDate: null` is a deliberate detach and never
 *   counts; otherwise the cycle is `cycleDate`, or `date` for a row confirmed before `cycleDate` existed.
 */
const confirmedIndex = new WeakMap<readonly StoredTransaction[], Map<string, Set<string>>>();
function confirmedCycles(transactions: StoredTransaction[]): Map<string, Set<string>> {
  let index = confirmedIndex.get(transactions);
  if (!index) {
    index = new Map();
    for (const t of transactions) {
      if (t.deletedAt != null) continue;
      if (t.recurringId == null) continue;
      if (t.cycleDate === null) continue;
      let days = index.get(t.recurringId);
      if (!days) index.set(t.recurringId, (days = new Set()));
      days.add(t.cycleDate ?? t.date);
    }
    confirmedIndex.set(transactions, index);
  }
  return index;
}

/**
 * Phase 2.6.4/2.4.36 -- a confirmed transaction's `date` (paid date) can
 * land a month away from `cycleDate` (the cycle it settles), with nothing
 * surfacing the mismatch anywhere a transaction row renders. Shared by all
 * three surfaces that show one (InputPanel's "This month"/"History" lists,
 * TransactionsScreen's own list) so the marker can't drift between them the
 * way this codebase's currency formatters once did (2.4.22).
 *
 * Returns null when there's nothing to show: no cycleDate at all
 * (undefined), a deliberately detached one (explicit null, same state
 * isCycleConfirmed itself never falls back from), or a cycleDate whose
 * month matches `date`'s month exactly (the ordinary, expected case --
 * paid a few days early/late within the same month is not a divergence).
 */
export function cycleMonthDivergence(tx: StoredTransaction, recurring: StoredRecurring[], startDay: Payday): string | null {
  if (tx.cycleDate == null) return null;
  // Both sides were raw calendar slices. Phase 1's branding could not see
  // this site -- it never calls a cycle-keyed lookup, it just compares two
  // slices -- so it kept asking "different calendar month?" while every
  // other period question in the app had moved. Identical at startDay 1;
  // at any other value it is WHICH PAIRS DIVERGE that changes, not the
  // recurring engine, which never consults a period key at all.
  const cycleYm = cycleKeyForISO(tx.cycleDate, startDay);
  if (cycleYm === cycleKeyForISO(tx.date, startDay)) return null;
  // cycleYm is a cycle key (cycleKeyForISO, above), so it is named as a
  // range rather than by the month the key carries (2.4.120).
  const monthLabel = cycleLabel(cycleYm, startDay);
  const name = recurring.find((r) => r.id === tx.recurringId)?.name ?? t("a deleted recurring item");
  return t("Settles {cycle} — {name}", { cycle: monthLabel, name });
}

/**
 * Whether this specific cycle should read OVERDUE right now: due, not yet
 * confirmed, and not grandfathered by the item's own confirmCutoverDate
 * (see StoredRecurring's own comment). Never true for a cycle due before
 * the item's cutover, no matter how much time has passed -- that history is
 * settled, by design (docs/ROADMAP.md Phase 2.5's explicit backfill
 * decision). A cycle due exactly ON the cutover date is NOT grandfathered
 * -- only strictly-before is.
 *
 * `dueDate` and `asOf` must both be UTC-midnight-anchored calendar days
 * (nextOccurrence/dueCycles's own basis, and computeDashboard.ts's existing
 * `todayMidnight` pattern for "today") -- comparing against a raw `new
 * Date()` instant would make a cycle read overdue the moment its due day
 * begins rather than once the full day has passed.
 */
export function isCycleOverdue(r: StoredRecurring, dueDate: Date, asOf: CalendarDay, transactions: StoredTransaction[]): boolean {
  if (isCycleConfirmed(r, dueDate, transactions)) return false;
  if (dueDate >= dayStart(asOf)) return false; // not due yet, or due today -- not overdue until the day is over
  if (r.confirmCutoverDate && dueDate < new Date(r.confirmCutoverDate)) return false; // grandfathered
  return true;
}

/** How a bill's payments are logged: as the bill says it's paid, or cash when that was never chosen. */
export function billPayment(r: StoredRecurring): Pick<StoredTransaction, "cardId" | "cardLabel"> & { paymentMethod: PaymentMethod } {
  if (r.paymentMethod === "card" && r.cardId) return { paymentMethod: "card", cardId: r.cardId, ...(r.cardLabel ? { cardLabel: r.cardLabel } : {}) };
  return { paymentMethod: r.paymentMethod === "other" ? "other" : "cash" };
}

/**
 * Builds the transaction for CONFIRMING a specific recurring cycle (Phase
 * 2.5) -- the new model's only path a recurring item ever becomes a real
 * StoredTransaction. Unlike buildRecurringPaymentLog, which always resolves
 * "whatever's next from now," this takes the exact cycle being confirmed
 * (from dueCycles), so it can confirm ANY outstanding cycle -- including an
 * old, overdue one, dated to when it was actually due, not to today. The
 * date-to-due-date behavior and re-entrancy risk this reuses are the same
 * as buildRecurringPaymentLog's own (2.4.21's actual fix); the one
 * addition is recurringId, which is what isCycleConfirmed later looks for.
 * `paidDate` (2.4.30, finding A) is the real payment date, defaulting to
 * `dueDate` -- `date` on the built transaction is always `paidDate`, so
 * every spend/budget/trend total reflects when the money actually moved;
 * `cycleDate` is always `dueDate`, so isCycleConfirmed can't lose track of
 * which cycle this is just because it was paid a few days late.
 */
export function buildRecurringConfirmLog(r: StoredRecurring, lbpRate: number, dueDate: Date, paidDate: Date = dueDate, amount: number | null = r.amount): { tx: StoredTransaction; cycleYm: string } | null {
  if (isMissing(r.amount) || isMissing(amount)) return null; // TODO 152: no entry from a missing amount
  const dueISO = dueDate.toISOString().slice(0, 10);
  const paidISO = paidDate.toISOString().slice(0, 10);
  const cycleYm = dueISO.slice(0, 7);
  const now = new Date().toISOString();
  const tx: StoredTransaction = {
    id: uid(), amount, currency: r.currency, bucket: r.bucket,
    ...(r.category ? { category: r.category } : {}),
    ...withRate(r.currency, lbpRate),
    description: r.name, date: paidISO, ...billPayment(r),
    recurringId: r.id, cycleDate: dueISO,
    createdAt: now, updatedAt: now,
  };
  return { tx, cycleYm };
}

/**
 * What the next payment of a recurring item is: its amount, or, when a total cap leaves less than that owed, what is
 * left (from recurringPaidSoFar, the confirmed payments). $1,000 at $300 with $900 paid asks for $100. Null for a
 * missing amount.
 */
export function recurringAmountDue(r: StoredRecurring, transactions: StoredTransaction[], data: LocalFinancials): number | null {
  if (isMissing(r.amount)) return null;
  if (r.totalAmount == null || r.totalAmount <= 0) return r.amount;
  return Math.max(0, Math.min(r.amount, roundMoney(r.totalAmount - recurringPaidSoFar(r, transactions, data))));
}

/** Every unpaid day of a recurring item before `asOf`, oldest first (isCycleOverdue). A total cap isn't applied here. */
export function overdueCycles(r: StoredRecurring, transactions: StoredTransaction[], asOf: CalendarDay): Date[] {
  const uncapped: StoredRecurring = r.totalAmount != null ? { ...r, totalAmount: null } : r;
  return dueCycles(uncapped, storedDay(r.confirmCutoverDate ?? r.startDate), asOf).filter((d) => isCycleOverdue(r, d, asOf, transactions));
}

/**
 * The single shared target for every "confirm this recurring item" action
 * (Phase 2.5.3) -- Overview's chip, InputPanel's row, the FIFO backlog
 * count. Not `isRecurringActive`'s calendar-cycle-count cap: under
 * confirm-on-due, a cycle can sit unconfirmed indefinitely, so "calendar
 * cycles elapsed" and "amount actually paid" stop being the same question
 * (see `recurringPaidSoFar`'s own doc comment). `totalAmount` is stripped
 * before walking calendar cycles -- `dueCycles`/`nextOccurrence`'s own cap
 * would otherwise silently refuse to generate a candidate past the item's
 * Nth calendar slot, regardless of how many of those N were ever confirmed
 * -- and the real cap is enforced once, explicitly, up front instead,
 * against `recurringPaidSoFar`'s grandfathered+confirmed accounting.
 * `endDate` still bounds the walk; it's a real calendar fact, not a
 * payment-status question.
 *
 * The fallback branch below (2.4.30) must itself skip past any cycle
 * that's already confirmed EARLY -- before its own due date. `dueCycles`
 * (the overdue branch) can only ever return dates on/before `asOf`, so a
 * cycle confirmed ahead of schedule never enters that branch at all and
 * its confirmation is invisible to it; without this loop, nextOccurrence
 * just recomputes the same future date every time, forever, regardless of
 * how many times it's already been confirmed -- the exact mechanism that
 * produced 3 duplicate transactions from 3 ordinary clicks in live use.
 * A loop, not a single check: confirming several cycles ahead in a row
 * must skip past all of them, not just the first.
 */
export function nextConfirmTarget(r: StoredRecurring, transactions: StoredTransaction[], data: LocalFinancials, asOf: CalendarDay): { dueDate: Date; overdueCount: number } | null {
  if (isMissing(r.amount)) return null; // TODO 152: nothing to confirm, so nothing is asked
  if (r.totalAmount != null && r.totalAmount > 0 && recurringPaidSoFar(r, transactions, data) >= r.totalAmount) return null;
  const uncapped: StoredRecurring = r.totalAmount != null ? { ...r, totalAmount: null } : r;
  const overdue = overdueCycles(r, transactions, asOf);
  if (overdue.length > 0) return { dueDate: overdue[0], overdueCount: overdue.length }; // dueCycles is ascending -- FIFO falls out for free
  let next = nextOccurrence(uncapped, asOf);
  for (let i = 0; next && isCycleConfirmed(r, next, transactions) && i < 5000; i++) {
    next = nextOccurrence(uncapped, dayAfter(next));
  }
  return next ? { dueDate: next, overdueCount: 0 } : null;
}

/**
 * The historized-value rule for recurring accrual (Phase 2.5.3) -- exactly
 * the same "what was true AS OF this month" treatment toUSDForMonth/
 * valueForMonth/budgetTargetPctForMonth already give every other setting,
 * applied to accrual: a month before this item's own cutover keeps the old
 * live-estimate accrual (unchanged from what a user already saw); a month
 * on/after it contributes nothing here, because a confirmed cycle is
 * already a real StoredTransaction, already summed by the ordinary
 * transaction loop wherever this is called -- adding it again here would
 * double-count it, and an unconfirmed cycle correctly contributes nothing
 * at all until it's confirmed.
 *
 * The no-`confirmCutoverDate` case (a recurring item created after the
 * account was already on schema v3) MUST fall into the new rule, not the
 * old one -- it has no history to grandfather, every cycle needs
 * confirmation from its own first month. `!r.confirmCutoverDate ||
 * ym < cutoverYm` would read as "no cutover -> always old rule," which is
 * backwards; the condition below is deliberately the other way around.
 */
export function historizedRecurringContribution(r: StoredRecurring, ym: CycleKey, asOf: Date, startDay: Payday): number {
  // MIXED before Phase 2a: `ym` is a branded CycleKey, the right side was a
  // raw calendar slice. `<` does not enforce brands, so this compiled and
  // type-checked while comparing two different key spaces.
  if (r.confirmCutoverDate && ym < cycleKeyForISO(r.confirmCutoverDate, startDay)) {
    return monthlyEquivalent(r, asOf);
  }
  return 0;
}

/**
 * The "+extra" payment on a recurring item: money paid toward it outside
 * its schedule. Extracted from InputPanel's logExtraPayment, which built
 * this inline while its five siblings used builders here -- the shape that
 * let commitEfBalance drift from its twin. Zero behaviour change: key order
 * included, pinned by InputPanel.extra-payment.zero-diff.test.tsx.
 *
 * `amount` is in the recurring item's OWN currency (`rec.currency`); nothing
 * converts. It's paid the way the bill is (billPayment).
 *
 * 2.4.126 -- the link is the key, not the sentence. Deliberately NOT
 * recurringId: see that field's comment for the three readers that would
 * misinterpret it, the first of which (isCycleConfirmed) would read this as
 * settling a cycle.
 */
export function buildExtraPaymentTx(rec: StoredRecurring, amount: number, lbpRate: number): StoredTransaction {
  const now = new Date().toISOString();
  return {
    id: uid(), amount, currency: rec.currency,
    bucket: rec.bucket,
    ...(rec.category ? { category: rec.category } : {}),
    ...withRate(rec.currency, lbpRate),
    description: `Extra: ${rec.name}`,
    date: todayISO(),
    ...billPayment(rec),
    extraForRecurringId: rec.id,
    createdAt: now, updatedAt: now,
  };
}

/**
 * Builds the transaction logged for a contribution toward a goal (Phase
 * 1.4) -- always in the GOAL's own currency, never USD by default. Two
 * independent call sites (GoalsScreen.pay, InputPanel.contributeToGoal)
 * used to each construct this transaction by hand, both hardcoding
 * `currency: "USD"` regardless of the goal's own currency -- exactly the
 * same class of duplicate-site drift that has already bitten this
 * codebase before (achievedAt, in these same two functions, earlier in
 * this project's history). Left unfixed once goals can be LBP, this would
 * silently mistag a real LBP contribution as USD, inflating that month's
 * savingsContrib/budget totals by roughly the LBP rate. Contributions are
 * NOT convertible to a different currency than the goal itself in this
 * phase -- see docs/ROADMAP.md Phase 1.4's own scope note.
 */
export function buildGoalContributionTx(
  goal: StoredGoal, amount: number, lbpRate: number,
  // 2.4.47: date closes the same friction gap as the debt-payment form --
  // a contribution made a few days ago could only ever be logged as today.
  opts: { paymentMethod?: PaymentMethod; cardId?: string; cardLabel?: string; paymentNote?: string; date?: string } = {},
): StoredTransaction {
  const now = new Date().toISOString();
  return {
    id: uid(), amount, currency: goal.currency, bucket: "SAVINGS",
    // 2.4.122 -- the key, alongside the prose. buildDebtPaymentTx has always
    // written both (`debtId` + "Debt payment: ..."); this is the same shape.
    // The description stays because it is the transaction's own readable
    // label in the ledger, and because it is what pre-2.4.122 rows are still
    // matched on -- it is no longer what NEW rows are identified by.
    goalId: goal.id,
    description: `Goal: ${goal.name}`, date: opts.date || todayISO(),
    // Phase 2.6.4: defaults to "other" when the caller doesn't say -- was
    // ALWAYS "other", unconditionally, until now (2.4.41: this made a goal
    // contribution permanently invisible to balance reconciliation no
    // matter which real account funded it). Backward compatible: every
    // pre-2.6.4 call site that doesn't pass opts gets the exact old value.
    paymentMethod: opts.paymentMethod ?? "other",
    createdAt: now, updatedAt: now,
    ...withRate(goal.currency, lbpRate),
    ...(opts.cardId ? { cardId: opts.cardId, cardLabel: opts.cardLabel } : {}),
    ...(opts.paymentMethod === "other" && opts.paymentNote ? { paymentNote: opts.paymentNote } : {}),
  };
}

/**
 * AUD-05 (external audit, 2026-08-28) -- the ONE implementation of "what
 * happens when you contribute to a goal": bumps currentAmount, sets
 * achievedAt once (and only once) a contribution crosses the target (never
 * cleared here -- a contribution only ever increases currentAmount, so
 * there's no "un-achieving" case the way a full edit form's save has to
 * handle), and builds the corresponding transaction via
 * buildGoalContributionTx above. GoalsScreen.tsx's pay() and
 * InputPanel.tsx's contributeToGoal() each independently reimplemented
 * this -- the exact duplication class that already caused a real shipped
 * bug (2334ea9: one of the two forgot to set achievedAt at all). Callers
 * still own their own local form state (amount input, payment-method
 * selection, success/reset UI) -- that genuinely differs per screen and
 * isn't part of this function's job.
 */
export function applyGoalContribution(
  goals: StoredGoal[], goalId: string, amount: number, lbpRate: number,
  opts: { paymentMethod?: PaymentMethod; cardId?: string; cardLabel?: string; paymentNote?: string; date?: string } = {},
  transactions: StoredTransaction[] = [],
): { goals: StoredGoal[]; transaction: StoredTransaction } | null {
  const goal = goals.find((g) => g.id === goalId);
  if (!goal) return null;
  const transaction = buildGoalContributionTx(goal, amount, lbpRate, opts);
  // Plan H 5a: the contribution IS the progress; the stored total is no
  // longer bumped. achievedAt is stamped once, the first time computed
  // progress (with this contribution) reaches the target. A goal not yet
  // migrated (no openingAmount; never on a device, since loading migrates)
  // still bumps its stored total, which is what its progress reads.
  const migrated = goal.openingAmount != null;
  const after = { ...DEFAULT_DATA, lbpRate, transactions: [...transactions, transaction] } as LocalFinancials;
  const progress = migrated ? goalProgress(goal, after) : roundMoney(orZero(goal.currentAmount) + amount);
  const updatedGoals = goals.map((g) => {
    if (g.id !== goalId) return g;
    const bumped = migrated ? g : { ...g, currentAmount: progress };
    // TODO 152, PR B3b (G2): achieved by the one rule (goalAchievement), so never while a figure is missing (TODO 152) nor while
    // an entry feeding the goal is left out (B3a). A stamp already there is never cleared here.
    // TIME-02: the LOCAL day; toISOString() is the UTC one, a day early after local midnight east of UTC.
    // TODO 155, D2 (owner, 2026-12-10): only when this contribution is what makes it achieved; a goal already achieved
    // before it keeps no date (the contribution's day isn't the day it was met).
    const before = { ...DEFAULT_DATA, lbpRate, transactions } as LocalFinancials;
    return !g.achievedAt && !goalAchievement(g, before).achieved && goalAchievement(bumped, after).achieved ? { ...bumped, achievedAt: todayISO() } : bumped;
  });
  return { goals: updatedGoals, transaction };
}

/** One live contribution, in its goal's currency: frozen if stored, else at its own stored rate (its cycle's rate when it has none). */
export function contributionToGoal(t: CountedTransaction, g: StoredGoal, d: LocalFinancials): number {
  if (t.goalAmount != null) return t.goalAmount;
  if (t.currency === g.currency) return t.amount;
  // Plan J: an LBP leg at the row's stored rate as before, else the rate on its own day (it was its cycle's). 9-N
  // phase 3: through USD, so any other leg reads its own currency's rate on the row's day; USD and LBP give exactly
  // the old t.amount / rate and t.amount * rate. A leg with no rate that day counts 0.
  const lbp = t.lbpRateAtEntry ?? rateOn(d, t.date);
  const usd = t.currency === "LBP" ? t.amount / lbp : toUSDOn(d, t.amount, t.currency, t.date);
  if (usd === null) return 0;
  if (g.currency === "LBP") return usd * lbp;
  return fromUSDOn(d, usd, g.currency, t.date) ?? 0;
}

/**
 * R4 (session 56): each goal's live rows (not deleted, not purged), in list order, from one pass per transaction
 * list. goalContributions scanned the whole list for every goal it was asked about, on every change. Kept as long
 * as the list lives, as the confirmed-cycles index above (lists are never changed in place). Keyed by the row's
 * `goalId` as it is, so a goal's lookup matches exactly the rows `t.goalId === g.id` matched.
 */
const goalRowsIndex = new WeakMap<readonly StoredTransaction[], Map<string | undefined, CountedTransaction[]>>();
export function liveGoalRows(transactions: readonly StoredTransaction[], goalId: string): readonly CountedTransaction[] {
  let index = goalRowsIndex.get(transactions);
  if (!index) {
    index = new Map();
    for (const t of transactions) {
      if (t.deletedAt != null || t.purgedAt != null || !isCounted(t)) continue; // TODO 152, PR B: a missing amount is left out
      const rows = index.get(t.goalId);
      if (rows) rows.push(t); else index.set(t.goalId, [t]);
    }
    goalRowsIndex.set(transactions, index);
  }
  return index.get(goalId) ?? [];
}

/**
 * TODO 152, PR B3a (owner, 2026-12-03): each goal's live entries whose amount is missing, left out of its saved figure (PR B),
 * from one pass per transaction list, as liveGoalRows above. One of these stops the goal being achieved (goalAchievement).
 */
const goalLeftOutIndex = new WeakMap<readonly StoredTransaction[], Map<string | undefined, StoredTransaction[]>>();
export function goalRowsLeftOut(transactions: readonly StoredTransaction[], goalId: string): readonly StoredTransaction[] {
  let index = goalLeftOutIndex.get(transactions);
  if (!index) {
    index = new Map();
    for (const t of transactions) {
      if (t.deletedAt != null || t.purgedAt != null || isCounted(t)) continue;
      const rows = index.get(t.goalId);
      if (rows) rows.push(t); else index.set(t.goalId, [t]);
    }
    goalLeftOutIndex.set(transactions, index);
  }
  return index.get(goalId) ?? [];
}

/** The sum of a goal's live contributions (and corrections), in the goal's currency; up to a day (`asOf`) when given. */
export function goalContributions(g: StoredGoal, d: LocalFinancials, asOf?: string): number {
  const rows = liveGoalRows(d.transactions ?? [], g.id);
  return roundMoney((asOf === undefined ? rows : rows.filter((t) => t.date <= asOf)).reduce((s, t) => s + contributionToGoal(t, g, d), 0));
}

/**
 * A goal's progress (plan H 5a): openingAmount + its live contributions. A
 * goal not yet migrated (no openingAmount) reads its stored total, as before.
 */
export function goalProgress(g: StoredGoal, d: LocalFinancials, asOf?: string): number {
  // TODO 152, PR B: a missing saved figure adds nothing to the sums that read this (net worth, holdings); every screen and
  // the dashboard's goals say it's missing instead of showing it (goalSavedMissing).
  if (goalSavedMissing(g)) return 0;
  // PR B3a: as of a day (`asOf`, the monthly report's past period), its rows up to that day. A goal not yet migrated has
  // only its stored total, today's.
  return g.openingAmount == null ? orZero(g.currentAmount) : roundMoney(g.openingAmount + goalContributions(g, d, asOf));
}

/**
 * Phase 2.8.1 (LB1; plan approved in session 47): a goal's achievement,
 * derived from its ledger, the sibling of debtPayoff. Achieved means what's
 * saved (goalProgress, the figure every screen shows) is at or over the
 * target; a target of 0 or less counts as met. `on` is the latest crossing
 * that still stands: the goal's live rows (not deleted, not purged) walked by
 * date, then creation time, then id, each step's total rounded as
 * goalProgress rounds its own, so the last total is the figure to the cent.
 * The last row that takes it from under the target to at or over it dates it,
 * as its own day. A debt crosses downward; a goal crosses upward.
 *
 * Phase 2.8.2: with no crossing row (the opening alone meets the target, or
 * the goal was never migrated), the stored achievedAt is the before-ledger
 * record, read as a local day, as debtPayoff reads paidOffBeforeLedger. No
 * migration and no schema bump (owner, session 47): the stamp already holds
 * that date, and 2.8.4 stops writing it.
 */
export function goalAchievement(g: StoredGoal, d: LocalFinancials, asOf?: string): { achieved: boolean; on: string | null } {
  // TODO 152, PR B (M3): a goal whose target or saved figure is missing is never achieved (a missing target isn't a target of 0).
  if (goalMissing(g) || g.targetAmount === null) return { achieved: false, on: null };
  // PR B3a (owner, 2026-12-03, item 1): nor while an entry feeding it is left out (its amount is missing): it may have been a
  // withdrawal. `asOf` (a day; the monthly report's past period): the goal as it stood then, its rows and entries up to it.
  // `d` is the whole ledger: the dashboard's own copy holds the counted rows only.
  const upTo = (t: { date: string }) => asOf === undefined || t.date <= asOf;
  if (goalRowsLeftOut(d.transactions ?? [], g.id).some(upTo)) return { achieved: false, on: null };
  const target = g.targetAmount;
  if (!(target <= 0 || goalProgress(g, d, asOf) >= target)) return { achieved: false, on: null };
  if (g.openingAmount == null) return { achieved: true, on: localDayOfStamp(g.achievedAt) };
  const rows = liveGoalRows(d.transactions ?? [], g.id).filter(upTo)
    .sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1)
      : (a.createdAt ?? "") !== (b.createdAt ?? "") ? ((a.createdAt ?? "") < (b.createdAt ?? "") ? -1 : 1)
      : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  let sum = 0;
  let before = roundMoney(g.openingAmount);
  let on: string | null = null;
  for (const t of rows) {
    sum += contributionToGoal(t, g, d);
    const after = roundMoney(g.openingAmount + roundMoney(sum));
    if (before < target && after >= target) on = t.date;
    before = after;
  }
  return { achieved: true, on: on ?? localDayOfStamp(g.achievedAt) };
}

/**
 * Phase 2.8.3 (owner, session 47): a goal's percent as every screen shows it.
 * 100 only when achieved (goalAchievement); otherwise rounded, from 0 to 99,
 * so 99.5% saved reads 99%, not a 100% that isn't achieved, and a balance
 * below 0 reads 0%. A target of 0 or less is achieved, so 100. Unitless: saved
 * and target in the goal's currency.
 */
export function goalPercent(saved: number, target: number, achieved: boolean): number {
  if (achieved) return 100;
  // TODO 152, PR B3a: a target of 0 or less is met, so it's not achieved only while an entry feeding it is left out: 99, the
  // most short of achieved, never a percent of nothing (NaN, or Infinity read as 99).
  if (!(target > 0)) return 99;
  return Math.max(0, Math.min(99, Math.round((saved / target) * 100)));
}

/**
 * A stored stamp as a local day (2.8.2): a day string (todayISO(): what a
 * contribution stamps, and the edit sheet too since review fix 2) as it is;
 * an instant (what the edit sheet stamped before that, toISOString()) as its
 * day on this device's calendar, not the UTC day; anything else, null.
 *
 * Review fix 3 (owner, 2026-11-10): a day-shaped stamp must name a REAL day.
 * "2026-13-45" and "2026-02-30" are no date, where the shape alone used to
 * pass them. The check is calendarDay.ts's round trip: dayStart builds the UTC
 * midnight and occurrenceDay reads the day back; month 13 gives no date, and
 * 30 February rolls into March and comes back different. A day-shaped stamp
 * that fails is null: it never falls through to be parsed as an instant.
 */
function localDayOfStamp(stamp: string | undefined): string | null {
  if (!stamp) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(stamp)) {
    const midnight = dayStart(stamp as CalendarDay);
    return !Number.isNaN(midnight.getTime()) && occurrenceDay(midnight) === stamp ? stamp : null;
  }
  const at = new Date(stamp);
  return Number.isNaN(at.getTime()) ? null : isoLocalDay(at);
}

/** Goals whose opening amount came out negative at the v7 migration -- for the owner to correct by hand, never automatically. */
export function negativeGoalOpenings(d: LocalFinancials): { id: string; name: string; currency: Currency; storedTotal: number; contributions: number; openingAmount: number }[] {
  return (d.goals ?? [])
    .filter((g) => (g.openingAmount ?? 0) < 0)
    .map((g) => ({ id: g.id, name: g.name, currency: g.currency, storedTotal: orZero(g.currentAmount), contributions: goalContributions(g, d), openingAmount: g.openingAmount! }));
}

/**
 * Edit Goal's "saved so far" as a correction row (plan H 5a), structurally
 * like buildEfAdjustmentTx: `amount: 0`, so no budget total moves; only
 * goalAmount carries the difference into progress. Its description,
 * "Goal balance correction: <name>", is owner-approved (session 6).
 */
export function buildGoalCorrectionTx(goal: StoredGoal, delta: number, statement?: { stated: number; base: number }): StoredTransaction {
  const now = new Date().toISOString();
  return {
    id: uid(), amount: 0, currency: goal.currency, bucket: "SAVINGS", goalId: goal.id,
    description: `Goal balance correction: ${goal.name}`, date: todayISO(), paymentMethod: "other",
    goalAmount: roundMoney(delta), createdAt: now, updatedAt: now,
    ...(statement ? { correction: correctionStatement("goal", statement) } : {}),
  };
}

/**
 * Phase 2.6.3c -- the transaction behind a real debt payment, replacing
 * recordDebtPayment's old direct `d.balance -= amt` mutation. `bucket` is
 * caller-supplied, never defaulted: a minimum payment is a Need, a
 * voluntary overpayment is closer to Savings, and guessing wrong silently
 * miscategorizes real spend and skews budget pace (owner's explicit
 * instruction). TRANSFER is a card's bill whose purchases are already logged (lib/cardBill.ts): it moves money and
 * lowers the debt, and isn't spending.
 */
export function buildDebtPaymentTx(
  debt: StoredDebt, amount: number, bucket: "NEEDS" | "WANTS" | "SAVINGS" | "TRANSFER", lbpRate: number,
  // Phase 2.6.4: category and efAmount close 2.4.27 at its actual point of
  // use -- a debt payment can now carry a category like any other
  // transaction, and a partial EF-sourced amount ("$300 of this $325 came
  // from EF," 2.4.27's own real case, previously only enterable on the
  // main transaction form, never here where the payment is actually
  // recorded). paymentMethod/cardId/cardLabel close 2.4.41 (a debt payment
  // used to be permanently invisible to balance reconciliation regardless
  // of which real account it left). Backward compatible: every pre-2.6.4
  // call site that doesn't pass opts gets the exact old values.
  // 2.4.47: date -- a payment made a few days ago could only ever be
  // logged as today; same gap as the goal-contribution forms.
  opts: { category?: string; efAmount?: number; paymentMethod?: PaymentMethod; cardId?: string; cardLabel?: string; paymentNote?: string; date?: string } = {},
): StoredTransaction {
  const now = new Date().toISOString();
  return {
    id: uid(), amount: bucket === "TRANSFER" ? -amount : amount, currency: debt.currency, bucket, // a TRANSFER that left its pool
    description: `Debt payment: ${debt.name}`, date: opts.date || todayISO(),
    paymentMethod: opts.paymentMethod ?? "other",
    debtId: debt.id, createdAt: now, updatedAt: now,
    ...withRate(debt.currency, lbpRate),
    ...(opts.category ? { category: opts.category } : {}),
    ...(opts.efAmount != null ? { efAmount: opts.efAmount } : {}),
    ...(opts.cardId ? { cardId: opts.cardId, cardLabel: opts.cardLabel } : {}),
    ...(opts.paymentMethod === "other" && opts.paymentNote ? { paymentNote: opts.paymentNote } : {}),
  };
}

/**
 * Session 68's plan, step B (owner approved, session 69): the money received when a debt is taken on. A TRANSFER
 * that GAINED (amount positive: the pool gained, as TRANSFER and efAmount both mean it) for the debt's opening
 * balance, in the debt's own currency (no USD figure stored), on the pool it arrived in, linked by
 * `borrowedForDebtId`. Never `debtId`: derivedDebtBalance would subtract it and the debt would read paid off.
 * Description "Borrowed: {debt name}" (S6, approved). `date` is the caller's (the form's opened date if typed and
 * not in the future, otherwise today).
 */
export function buildLoanReceiptTx(
  debt: StoredDebt,
  pool: { paymentMethod: PaymentMethod; cardId?: string; cardLabel?: string },
  lbpRate: number,
  date: string,
): StoredTransaction {
  const now = new Date().toISOString();
  return {
    id: uid(), amount: Math.abs(orZero(debt.openingBalance)), currency: debt.currency, bucket: "TRANSFER",
    description: `Borrowed: ${debt.name}`, date,
    paymentMethod: pool.paymentMethod,
    ...(pool.paymentMethod === "card" && pool.cardId ? { cardId: pool.cardId, cardLabel: pool.cardLabel } : {}),
    borrowedForDebtId: debt.id,
    createdAt: now, updatedAt: now,
    ...withRate(debt.currency, lbpRate),
  };
}

/** Session 69 (step C): one leg of a same-moment transfer: another TRANSFER shares its linkedPaymentId (2.4.55). */
export function isTransferLeg(t: StoredTransaction, all: readonly StoredTransaction[]): boolean {
  return !!t.linkedPaymentId && all.some((o) => o.id !== t.id && o.bucket === "TRANSFER" && o.linkedPaymentId === t.linkedPaymentId);
}

/**
 * Session 69 (step D): the linkedPaymentIds two or more TRANSFER rows share, in one pass. For a TRANSFER row,
 * `isTransferLeg(t, all)` is exactly `transferLegLinks(all).has(t.linkedPaymentId)`; this is for a reader that
 * asks about many rows (the monthly report), so it doesn't scan every entry once per row.
 */
export function transferLegLinks(all: readonly StoredTransaction[]): Set<string> {
  const count = new Map<string, number>();
  for (const t of all) if (t.bucket === "TRANSFER" && t.linkedPaymentId) count.set(t.linkedPaymentId, (count.get(t.linkedPaymentId) ?? 0) + 1);
  const out = new Set<string>();
  for (const [k, n] of count) if (n > 1) out.add(k);
  return out;
}

/**
 * Session 69 (step C): the debts "Money borrowed for" offers: those whose money isn't already recorded on another
 * entry (not deleted). `exceptTxId` is the entry being edited, whose own debt stays offered.
 */
export function debtsNotYetReceived(debts: readonly StoredDebt[], transactions: readonly StoredTransaction[], exceptTxId?: string): StoredDebt[] {
  const received = new Set(transactions.filter((t) => t.id !== exceptTxId && t.borrowedForDebtId && t.deletedAt == null).map((t) => t.borrowedForDebtId));
  return debts.filter((d) => !received.has(d.id));
}

/** Session 69 (step B): whether a debt's money received is still among the entries (not deleted). */
export function hasLoanReceipt(debtId: string, transactions: readonly StoredTransaction[]): boolean {
  return transactions.some((t) => t.borrowedForDebtId === debtId && t.deletedAt == null);
}

/**
 * 2.4.55, sub-phase 2 -- a same-moment transfer between two of the owner's
 * own payment methods (Cash to a card, a card to Cash, etc.). Returns two
 * TRANSFER-bucket transactions, not one: a negative (lost) leg on the
 * source, a positive (gained) leg on the destination -- see
 * StoredTransaction.bucket's own doc comment for why that polarity matches
 * `efAmount`, not the reverse. Linked via a FRESH `linkedPaymentId` (not
 * either leg's own id), purely for display pairing -- same precedent
 * Batch C's dual-currency-single-payment split already established;
 * nothing in computeDashboard.ts may read the link itself.
 *
 * `source`/`dest` are plain (paymentMethod, cardId, label) values, not
 * TrackedBalance records -- a transfer's real identity is the payment
 * method pair `expectedFromRelevantTx` already groups by, not whichever
 * subset of payment methods happens to have a named TrackedBalance
 * overlaying it. Deliberately does NOT block source === dest (a same-pool
 * "transfer" is a no-op) -- that's a UI-level decision, not this pure
 * function's job to guess at.
 */
export function buildTransferTx(
  amount: number, currency: Currency,
  source: { paymentMethod: PaymentMethod; cardId?: string; cardLabel?: string; label: string },
  dest: { paymentMethod: PaymentMethod; cardId?: string; cardLabel?: string; label: string },
  lbpRate: number,
  opts: { date?: string; category?: string } = {},
): [StoredTransaction, StoredTransaction] {
  const now = new Date().toISOString();
  const linkedPaymentId = uid();
  const shared = {
    currency, date: opts.date || todayISO(), bucket: "TRANSFER" as const,
    createdAt: now, updatedAt: now, linkedPaymentId,
    ...withRate(currency, lbpRate),
    ...(opts.category ? { category: opts.category } : {}),
  };
  const outgoing: StoredTransaction = {
    id: uid(), amount: -amount, description: `Transfer to ${dest.label}`,
    paymentMethod: source.paymentMethod,
    ...(source.cardId ? { cardId: source.cardId, cardLabel: source.cardLabel } : {}),
    ...shared,
  };
  const incoming: StoredTransaction = {
    id: uid(), amount, description: `Transfer from ${source.label}`,
    paymentMethod: dest.paymentMethod,
    ...(dest.cardId ? { cardId: dest.cardId, cardLabel: dest.cardLabel } : {}),
    ...shared,
  };
  return [outgoing, incoming];
}

/**
 * 2.4.56 -- reclassifying an existing transaction's bucket to/from TRANSFER
 * via the edit form needs to adjust its sign, not just its label. TRANSFER's
 * `amount` is signed (positive = this pool gained money, negative = lost --
 * see StoredTransaction's own comment); every other bucket keeps `amount`
 * non-negative, always. Retagging without this adjustment is exactly the
 * bug: a real $400 NEEDS payment retagged to TRANSFER (the documented
 * reimbursement workflow -- see EditTransactionSheet.tsx's own TX_BUCKETS
 * comment) stayed +400, silently reading as the pool GAINING $400 instead
 * of losing it, with no error and no warning.
 *
 * The direction depends on which side of "did money leave or enter this
 * pool" the FROM bucket represents, not a blanket negate:
 * - NEEDS/WANTS/SAVINGS (money left the pool, stored positive as "spent")
 *   -> TRANSFER: negate. The pool lost that amount; TRANSFER must say so.
 * - INCOME (money entered the pool, stored positive as "received")
 *   -> TRANSFER: unchanged. The pool genuinely gained it -- e.g. a
 *   repayment first logged as one-off Income, now correctly reclassified;
 *   flipping this to negative would be its own inverted-sign bug.
 * - TRANSFER -> any normal bucket: absolute value. Every other bucket's
 *   amount must stay non-negative, same as it always has.
 * - Any other transition (including a no-op reselect): amount already has
 *   the right sign on both sides, left untouched.
 */
export function retagBucketAmount(
  fromBucket: StoredTransaction["bucket"], toBucket: StoredTransaction["bucket"], amount: number,
): number {
  if (toBucket === "TRANSFER" && fromBucket !== "TRANSFER") {
    return fromBucket === "INCOME" ? Math.abs(amount) : -Math.abs(amount);
  }
  if (fromBucket === "TRANSFER" && toBucket !== "TRANSFER") {
    return Math.abs(amount);
  }
  return amount;
}

/**
 * 2.4.53 -- "Update" used to only RECORD a mismatch (actualBalance,
 * expectedAtCheckUSD), never correct it: startingBalance/startingDate
 * stayed wherever they were, so a real, unexplained gap (an ATM withdrawal
 * or card top-up never logged) compounded forever and no check-in could
 * ever resolve it -- each one just re-certified the same drift as the new
 * "expected," which is why this was the most visibly wrong figure on the
 * owner's own screen.
 *
 * `expectedAtCheckUSD` is a caller-supplied parameter, not recomputed here
 * -- it must be captured from the OLD startingBalance/startingDate (via
 * trackedBalanceExpected, computeDashboard.ts) BEFORE this function's own
 * re-anchor takes effect, so the discrepancy this check-in reveals is
 * preserved for history, not silently erased by the correction. Re-anchors
 * to today unconditionally: when there was no real drift, this is a
 * no-op (starting was already correct); when there was, it's the fix.
 *
 * `asOf`, when given, is used verbatim for BOTH actualBalanceDate and
 * startingDate -- ImportStatement.tsx's own case, where a bank statement's
 * closing balance was true as of the statement's own date, not whenever
 * the file happened to be imported. Omitted (InputPanel's live "Update"
 * button), it means right now: a full ISO timestamp for actualBalanceDate,
 * a plain YYYY-MM-DD for startingDate, matching each field's own existing
 * convention.
 */
/**
 * Is this transaction on the far side of a tracked balance's baseline?
 *
 * THE ONE PLACE this comparison is made (2.4.65). It had been spelled
 * inline at two sites -- computeDashboard's balanceChecks and
 * trackedBalanceExpected -- as `t.date >= tb.startingDate`. Two copies of a
 * boundary is two boundaries, and fixing one would have left
 * ImportStatement writing an expectedAtCheckUSD that disagreed with the
 * screen, which is worse than the bug because it persists.
 *
 * Three tiers. A date decides whenever it can; the timestamp is consulted
 * ONLY for the same calendar day, which is the one case a date genuinely
 * cannot order.
 *
 * THE FALLBACK IS INCLUDE, deliberately. That is the old behaviour, so a
 * pair with no timestamps -- every pre-existing row, permanently, since
 * `createdAt` is never backfilled -- behaves exactly as it did. The change
 * is strictly NARROWING: it can exclude a transaction it can prove was
 * entered before the check, and can never newly include one. A partial
 * pair counts as no pair; comparing a string against `undefined` yields
 * false and would silently flip those to excluded.
 *
 * BOUNDS THE BUG, DOES NOT CLOSE THE CLASS. `createdAt` is ENTRY time, not
 * transaction time, so a backdated transaction is still ordered by its
 * date. "Was this already reflected in the balance I counted?" remains
 * unanswerable from either field -- a user can count cash that includes a
 * purchase they have not logged. This fixes the same-day case, which a
 * boundary-pinned period close would otherwise trigger every cycle.
 */
export function isAfterBalanceBaseline(
  t: Pick<StoredTransaction, "date" | "createdAt" | "statementImportId">,
  tb: Pick<TrackedBalance, "startingDate" | "startingAt" | "startingImportId">,
): boolean {
  // DI-20 (owner, session 30): a statement's own rows are inside its closing balance. They carry the
  // import's time as createdAt, later than the closing day's end, so the same-day tier below counted
  // them after it and subtracted them again ($800 read as $750).
  if (tb.startingImportId && t.statementImportId === tb.startingImportId) return false;
  if (t.date < tb.startingDate) return false;
  if (t.date > tb.startingDate) return true;
  if (t.createdAt && tb.startingAt) return t.createdAt >= tb.startingAt;
  return true;
}

/**
 * TODO 152, PR B3a: whether a row moves a tracked balance: its payment method (and card, for a card) is the balance's, and
 * it's after the balance's starting point. The one rule for its expected figure (computeDashboard's relevantTxOf and the
 * as-of figure at a late close) and for the entries named as left out of it, so the two can't disagree.
 */
export function movesTrackedBalance(
  t: Pick<StoredTransaction, "paymentMethod" | "cardId" | "date" | "createdAt" | "statementImportId" | "currency">,
  tb: Pick<TrackedBalance, "id" | "paymentMethod" | "cardId" | "startingDate" | "startingAt" | "startingImportId" | "currency">,
  all: readonly Pick<TrackedBalance, "id" | "paymentMethod" | "cardId" | "currency">[] | undefined,
): boolean {
  const key = `${tb.paymentMethod}|${tb.paymentMethod === "card" ? (tb.cardId ?? "") : ""}`;
  const tKey = `${t.paymentMethod ?? ""}|${t.paymentMethod === "card" ? (t.cardId ?? "") : ""}`;
  if (tKey !== key) return false;
  return entryOwnerId(t, tb, all) === tb.id && isAfterBalanceBaseline(t, tb);
}

/**
 * Whether a dollar cash balance's count also takes the lira in hand. Not when lira cash has a balance of its own: lira
 * entries belong to that one (entryOwnerId), so its lira would be counted twice.
 */
export function takesLiraToo(
  tb: Pick<TrackedBalance, "paymentMethod" | "currency">,
  all: readonly Pick<TrackedBalance, "paymentMethod" | "currency">[],
): boolean {
  return tb.paymentMethod === "cash" && (tb.currency ?? "USD") === "USD" && !all.some((b) => b.paymentMethod === "cash" && b.currency === "LBP");
}

/**
 * Plan cash-double-count (owner, 20 Dec 2026): which of the balances on one payment method an entry belongs to. With one
 * balance, that one. With several, the one in the entry's currency; else the dollar one; else the first added. So two
 * cash balances, one in dollars and one in lira, never both take the same entry.
 */
function entryOwnerId(
  t: Pick<StoredTransaction, "paymentMethod" | "cardId" | "currency">,
  tb: Pick<TrackedBalance, "id" | "paymentMethod" | "cardId" | "currency">,
  all: readonly Pick<TrackedBalance, "id" | "paymentMethod" | "cardId" | "currency">[] | undefined,
): string {
  const keyOf = (b: Pick<TrackedBalance, "paymentMethod" | "cardId">) => `${b.paymentMethod}|${b.paymentMethod === "card" ? (b.cardId ?? "") : ""}`;
  const same = (all ?? []).filter((b) => keyOf(b) === keyOf(tb));
  if (!same.some((b) => b.id === tb.id)) same.push(tb);
  if (same.length === 1) return tb.id;
  const cur = (c: string | undefined) => c || "USD";
  const owner = same.find((b) => cur(b.currency) === cur(t.currency)) ?? same.find((b) => cur(b.currency) === "USD") ?? same[0];
  return owner.id;
}

/**
 * TIME-04 (owner, session 30): the last millisecond of a LOCAL calendar day (YYYY-MM-DD), as an
 * ISO instant: the next local midnight minus 1 ms, the rule cycleCloseInstant uses for a close. Not
 * calendarDay.ts's helpers: those are the recurring engine's UTC days.
 */
export function localDayEndInstant(day: string): string {
  const [y, m, d] = day.slice(0, 10).split("-").map(Number);
  return new Date(new Date(y, m - 1, d + 1).getTime() - 1).toISOString();
}

/** A Date's LOCAL calendar day as YYYY-MM-DD. */
export function isoLocalDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * A Date's LOCAL calendar day as fmtDate shows it (dd/mm/yyyy). Not fmtDate
 * on an instant's ISO string: that slices the UTC day, which names the day
 * before or after the local one for hours either side of midnight.
 */
export function fmtLocalDay(d: Date): string {
  return fmtDate(isoLocalDay(d));
}

/**
 * The LOCAL calendar day of an ISO value. Identity on a bare date.
 *
 * Not `.toISOString().slice(0, 10)`: that is the UTC day, and transaction
 * `date` values are local (todayISO). East of UTC a late-evening instant
 * belongs to the next local day; west of UTC an early-morning one belongs
 * to the previous. The same trap parseLocalDate's comment describes.
 */
function localDayOf(iso: string): string {
  return iso.length <= 10 ? iso : isoLocalDay(new Date(iso));
}
export function reanchorTrackedBalance(
  tb: TrackedBalance, actualBalance: number, expectedAtCheckUSD: number | undefined, lbpRate: number,
  asOf?: string,
  // DI-20 (session 30): the statement import doing the re-anchoring, if one is. Absent, the mark clears.
  importId?: string,
): TrackedBalance {
  // `asOf` may arrive as a bare date ("2026-09-05", ImportStatement's
  // statement date) or as a full instant. `startingAt` needs an instant
  // either way, so a bare date is read as the END of that day: a statement
  // closing balance is true as of the day's close, which correctly places
  // every transaction dated that day BEFORE the baseline. TIME-04 (owner,
  // session 30): the end of that day in LOCAL time, the instant a close uses
  // (cycleCloseInstant's rule). It was the end of the day in UTC
  // (T23:59:59.999Z), 02:59 the next morning in Beirut, so an entry typed
  // after midnight landed on the wrong side.
  //
  // `startingDate` must stay YYYY-MM-DD (its own contract). Phase 2 pins a
  // close to the cycle's END INSTANT, and assigning that instant here
  // silently broke isAfterBalanceBaseline: it compares the two as strings,
  // so "2026-09-26" < "2026-09-26T20:59:59.999Z" put every boundary-day
  // transaction through tier 1 and tier 3 -- the whole of 2.4.65's fix --
  // never ran. A boundary-pinned close lands on that day by construction,
  // so it would have fired every cycle. localDayOf, not .slice(0,10): the
  // instant's LOCAL day, since transaction `date` values are local.
  //
  // `actualBalanceDate` deliberately keeps taking `asOf` verbatim -- that is
  // existing, tested behaviour (ImportStatement's own case) and not part of
  // 2.4.65. Only the baseline instant is new.
  const at = asOf
    ? (asOf.length > 10 ? asOf : localDayEndInstant(asOf))
    : new Date().toISOString();
  const { startingImportId: _previousImport, ...rest } = tb; // the previous baseline's mark goes
  return {
    ...rest,
    ...(importId ? { startingImportId: importId } : {}),
    actualBalance, actualBalanceDate: asOf ?? at, expectedAtCheckUSD,
    startingBalance: actualBalance, startingDate: asOf ? localDayOf(asOf) : todayISO(), startingAt: at,
    ...withRate(tb.currency, lbpRate),
  };
}

/**
 * Phase 2.6.3c -- SetupScreen's EF field is no longer an opening-balance
 * editor; it reads as "your real current balance." Saving computes
 * `delta = entered - derivedEfBalance(financials)` and this builds the one
 * transaction that carries it. `amount: 0` is deliberate, not an oversight:
 * a correction is neither real spend nor income and must not move any
 * NEEDS/WANTS/SAVINGS total -- only `efAmount` (independent of `amount`,
 * see StoredTransaction's own comment) should move. This is what keeps
 * `emergencyFundOpeningBalance` write-once forever after its initial
 * migration/creation snapshot, matching the same reasoning that made
 * `debt.openingBalance` write-once -- every correction becomes a real,
 * inspectable ledger row instead of a silently-edited scalar with nothing
 * behind it.
 */
export function buildEfAdjustmentTx(delta: number, statement?: { stated: number; base: number }): StoredTransaction {
  const now = new Date().toISOString();
  return {
    id: uid(), amount: 0, currency: "USD", bucket: "SAVINGS",
    description: "Emergency fund balance correction", date: todayISO(), paymentMethod: "other",
    efAmount: roundMoney(delta), createdAt: now, updatedAt: now,
    ...(statement ? { correction: correctionStatement("ef", statement) } : {}),
  };
}

/** Phase 2.8.5a: a builder's statement, rounded as the difference is. */
function correctionStatement(account: CorrectionStatement["account"], s: { stated: number; base: number }): CorrectionStatement {
  return { account, stated: roundMoney(s.stated), base: roundMoney(s.base) };
}

/**
 * Phase 2.6.4 (step 3) -- structurally identical to buildEfAdjustmentTx
 * above, for the same reason: Edit Debt's Balance field reads as "your real
 * current balance," and saving computes `delta = derivedDebtBalance(debt,
 * transactions) - entered` and builds this one transaction to carry it: the
 * reverse of the EF builder's sign, because derivedDebtBalance SUBTRACTS
 * debtAdjustment (DI-02; EditDebtSheet's save). `amount: 0` is deliberate -- a correction is not a real payment
 * and must not move any budget total; only `debtAdjustment` (independent of
 * `amount`, see StoredTransaction's own comment) should move the balance.
 * Unlike buildEfAdjustmentTx, this carries the DEBT's own currency, not USD
 * unconditionally -- debts (unlike EF) have always supported LBP.
 */
export function buildDebtAdjustmentTx(debt: StoredDebt, delta: number, statement?: { stated: number; base: number }): StoredTransaction {
  const now = new Date().toISOString();
  return {
    id: uid(), amount: 0, currency: debt.currency, bucket: "SAVINGS",
    description: `Debt correction: ${debt.name}`, date: todayISO(), paymentMethod: "other",
    debtId: debt.id, debtAdjustment: roundMoney(delta), createdAt: now, updatedAt: now,
    ...(statement ? { correction: correctionStatement("debt", statement) } : {}),
  };
}

/**
 * Data-driven "this might be recurring" signal: the same description has
 * already been logged in a DIFFERENT calendar month (e.g. "Claude
 * subscription" showing up every month), and isn't already tracked as a
 * Recurring item. Deliberately not a hardcoded list of known subscription
 * names -- that would miss anything not on the list and go stale; this
 * catches whatever the user's own history actually repeats. Shared by the
 * main entry form and the edit-transaction sheet alike (usability backlog,
 * 2026-08-29) -- previously duplicated as a private helper in InputPanel.tsx.
 */
export function looksRecurring(description: string, date: string, transactions: StoredTransaction[], recurring: StoredRecurring[], startDay: Payday): boolean {
  const norm = description.trim().toLowerCase();
  if (!norm) return false;
  if (recurring.some((r) => r.name.trim().toLowerCase() === norm)) return false;
  // "Have I seen this description in a DIFFERENT period?" -- a period
  // question, not a calendar one, even though it drives a suggestion rather
  // than a figure. Identical at startDay 1.
  const thisPeriod = cycleKeyForISO(date, startDay);
  return transactions.some((t) => t.description.trim().toLowerCase() === norm && cycleKeyForISO(t.date, startDay) !== thisPeriod);
}

/**
 * Quick-add a Recurring item from a transaction looksRecurring flagged --
 * monthly, editable further in the Recurring screen. Past transactions are
 * left untouched; this only affects future months. Shared by the main entry
 * form and the edit-transaction sheet (same reasoning as looksRecurring
 * above) -- caller still does its own `update({ recurring: [...] })`,
 * matching every other builder here. `startDate` is the caller's
 * `quickRecurringStart(...)` (session 62); today when not given.
 */
export function buildQuickRecurring(name: string, amount: string, currency: Currency, bucket: "NEEDS" | "WANTS" | "SAVINGS", category: string, startDate: string = todayISO()): StoredRecurring | null {
  const amt = parseAmount(amount);
  if (!name.trim() || !amt) return null;
  return {
    id: uid(), name: name.trim(), emoji: "🔁",
    amount: amt, currency, frequency: "monthly", bucket,
    ...(category ? { category } : {}),
    startDate, endDate: null, totalAmount: null,
    createdAt: new Date().toISOString(),
  };
}

/** The same calendar day one month later, clamped to that month's last day (31 Jan -> 28 Feb). On the date's text, so no time zone moves it. */
export function oneMonthAfterISO(iso: string): string {
  const y = Number(iso.slice(0, 4)), m = Number(iso.slice(5, 7)), d = Number(iso.slice(8, 10));
  const ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate(); // day 0 of the month after nm: nm's last day
  return `${ny}-${String(nm).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

/**
 * Session 62 (owner; TODO 117): where a quick-added recurring item starts. Starting it today made its first cycle
 * due today, so the reminder asked for a bill the person had just logged by hand, and "Yes, it's paid" logged it a
 * second time. It starts one month after the latest payment of that bill instead: the latest live row whose
 * description matches the name as looksRecurring matches (trimmed, lower case), or `paidOn`, the payment on screen
 * (the entry form's date, the edit sheet's), whichever is later. With neither, today, as before.
 */
export function quickRecurringStart(name: string, transactions: readonly StoredTransaction[], paidOn?: string, today: string = todayISO()): string {
  const norm = name.trim().toLowerCase();
  let latest = paidOn ?? "";
  for (const t of transactions) {
    if (t.deletedAt != null || t.purgedAt != null) continue;
    if (t.description.trim().toLowerCase() === norm && t.date > latest) latest = t.date;
  }
  return latest ? oneMonthAfterISO(latest) : today;
}

// ── Phase 2.6.2 -- ledger-derived EF/debt balances (pure logic; see
// docs/ROADMAP.md Phase 2.6). Shipped unwired and proven in isolation
// against the owner's real 2.4.27 scenario; 2.6.3 (merged 2026-08-26) then
// flipped every reader to them, so they now drive every emergency-fund and
// debt figure in the app. (CODE-04: this said "no caller" long after.) ──────────────────────────────────────────────

/**
 * The emergency fund balance, derived instead of stored-and-mutated
 * (2.4.27/2.4.31's own root fix, applied to EF/debt): opening balance plus
 * every non-deleted transaction's `efAmount` since. It replaced the stored
 * `emergencyFundBalance` in 2.6.3; every emergency-fund figure reads it.
 *
 * `efAmount` is always USD-terms, matching `emergencyFundBalance`/
 * `emergencyFundOpeningBalance`'s own currency-less, implicitly-USD
 * nature (neither has ever had a `currency` field, unlike goals/debts
 * since Phase 1.2) -- an LBP transaction's `efAmount` must already be
 * converted to USD by whatever sets it (2.6.3's transaction-creation
 * code), the same way `InputPanel.tsx`'s current `txAddToEF` computes
 * `amtUSD` before touching the old field. This function does no
 * conversion itself; it trusts the value it's given.
 *
 * Soft-deleted transactions (`deletedAt` set) are excluded -- exactly
 * what makes editing/deleting a transaction require no special reversal
 * logic anywhere once this is wired in: the derived balance just
 * recomputes fresh from whatever the transaction list now says.
 */
export function derivedEfBalance(data: LocalFinancials): number {
  // TODO 152, PR B: a row whose amount is missing is left out whole, its safety-net share too.
  const contributions = countedTransactions(data.transactions)
    .filter((t) => t.efAmount != null)
    .reduce((s, t) => s + (t.efAmount as number), 0);
  return roundMoney(data.emergencyFundOpeningBalance + contributions);
}

/**
 * A single debt's balance, derived instead of stored-and-mutated: opening
 * balance minus every non-deleted transaction whose `debtId` matches this
 * debt, summed by its own `amount`. It replaced the stored `debt.balance`
 * in 2.6.3(a); every debt figure reads it.
 *
 * v1 keeps it simple, matching `docs/ROADMAP.md`'s own scope note: a
 * linked transaction's `amount` is assumed to already be in the debt's
 * own currency -- no conversion, same way a payment split across
 * multiple debts is two transactions rather than one transaction split
 * across two debts. Clamped at 0, matching the existing (pre-2.6)
 * `recordDebtPayment`'s own `Math.max(0, ...)` -- an overpayment doesn't
 * produce a negative debt once this is wired in, same as it doesn't today.
 *
 * Soft-deleted transactions are excluded, same reasoning as
 * derivedEfBalance above.
 *
 * Phase 2.6.4 (step 3): `paid` gains a second term, `debtAdjustment`
 * (independent of `amount`, see StoredTransaction's own comment) -- what
 * lets a correction transaction (`amount: 0, debtAdjustment: delta`, from
 * buildDebtAdjustmentTx) move this balance without being counted as a real
 * payment anywhere else, the same trick buildEfAdjustmentTx already uses
 * for derivedEfBalance. `?? 0` means undefined and explicit null both
 * contribute nothing -- identical arithmetic either way; the
 * undefined-vs-null distinction is for the edit form's own state, not this
 * calculation (mirrors efAmount's own comment on derivedEfBalance).
 *
 * A payment that isn't spending (a card's bill, lib/cardBill.ts) is a TRANSFER that left its pool, so its amount is
 * stored below zero; it lowers the debt by its size, as any payment does (paidOnDebt).
 */
export function derivedDebtBalance(debt: StoredDebt, transactions: StoredTransaction[], data: LocalFinancials): number {
  return roundMoney(Math.max(0, orZero(debt.openingBalance) - debtPaidSoFar(debt, transactions, data)));
}

/**
 * What's been paid to a debt (and corrected), in the debt's currency. Session 24, item 3 (DI-03): a linked transaction in
 * the other currency converts into the debt's, at the rate on the payment's own day (plan J). It was subtracted raw:
 * L£1,000,000 cleared a $1,200 debt. TODO 152: Edit debt adds it to a balance typed for a debt whose balance is missing.
 */
export function debtPaidSoFar(debt: StoredDebt, transactions: StoredTransaction[], data: LocalFinancials): number {
  return countedTransactions(transactions)
    .filter((t) => t.debtId === debt.id)
    .reduce((s, t) => s + inCurrencyOn(data, paidOnDebt(t) + (t.debtAdjustment ?? 0), t.currency, debt.currency, t.date), 0);
}

/** What a row linked to a debt pays on it, in its own currency: its size, whichever way a TRANSFER's sign says it moved its pool. */
export function paidOnDebt(t: Pick<CountedTransaction, "amount" | "bucket">): number {
  return t.bucket === "TRANSFER" ? Math.abs(t.amount) : t.amount;
}

/**
 * DI-01 (owner, session 30, DECISIONS_PENDING entry 3 (a)): whether a debt is paid off, and
 * since when. Paid off means its derived balance is zero (derivedDebtBalance, the figure every
 * total uses). `on` is the date of the payment that brought it there: the debt's linked,
 * non-deleted rows walked in date order from the opening balance, each converted as
 * derivedDebtBalance converts it; the last row that took the balance from above zero to zero
 * or below dates it (a debt raised above zero again isn't paid off until a row brings it back). A
 * debt already at zero when the ledger began has no such row: its kept record (paidOffBeforeLedger) dates it, as its
 * local day, or nothing does (null).
 */
export function debtPayoff(debt: StoredDebt, transactions: StoredTransaction[], data: LocalFinancials): { paidOff: boolean; on: string | null } {
  // TODO 152, PR B: a debt whose balance is missing isn't paid off (its balance isn't known to be 0).
  if (debtBalanceMissing(debt) || derivedDebtBalance(debt, transactions, data) > 0) return { paidOff: false, on: null };
  const rows = countedTransactions(transactions)
    .filter((t) => t.debtId === debt.id)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.createdAt ?? "") < (b.createdAt ?? "") ? -1 : (a.createdAt ?? "") > (b.createdAt ?? "") ? 1 : 0));
  let balance = orZero(debt.openingBalance);
  let on: string | null = null;
  for (const t of rows) {
    const before = roundMoney(balance);
    balance -= inCurrencyOn(data, paidOnDebt(t) + (t.debtAdjustment ?? 0), t.currency, debt.currency, t.date);
    const after = roundMoney(balance);
    if (before > 0 && after <= 0) on = t.date;
  }
  return { paidOff: true, on: on ?? (debt.paidOffBeforeLedger ? isoLocalDay(new Date(debt.paidOffBeforeLedger)) : null) };
}

/**
 * Phase 2.6.3b -- the transaction ledger with soft-deleted rows excluded.
 * What every normal read (spend totals, lists, category/currency/goal
 * aggregation, recurring-confirm status) is meant to see. The only
 * legitimate readers of the full array (deletedAt included) are the
 * "Recently deleted" recovery view itself and the delete/restore actions
 * that flip the field -- everything else should read through this instead
 * of re-deriving its own `t.deletedAt == null` filter inline.
 */
export function activeTransactions(transactions: readonly StoredTransaction[]): StoredTransaction[] {
  return transactions.filter((t) => t.deletedAt == null);
}

/** TODO 152, PR B: a ledger row with its amount, the only kind a total reads. */
export type CountedTransaction = StoredTransaction & { amount: number };
/** Whether a row's amount is there (a stored figure that isn't a number is missing, never 0). */
export const isCounted = (t: StoredTransaction): t is CountedTransaction => !isMissing(t.amount);
/**
 * TODO 152, PR B (owner, 2026-12-02, M6): the live rows every total, balance and plan counts. A row whose amount is
 * missing is left out of all of them (what each figure would be without it) and stays in the lists, where it says so.
 */
export function countedTransactions(transactions: readonly StoredTransaction[]): CountedTransaction[] {
  return transactions.filter((t): t is CountedTransaction => t.deletedAt == null && isCounted(t));
}

/**
 * Soft-deletes a transaction: stamps deletedAt (and updatedAt), and the
 * restore generation it was deleted in (DI-13 follow-up, session 4) so a
 * later restore from a file can tell this deletion from one made after it.
 * Every soft-delete goes through here.
 */
export function softDelete(d: Pick<LocalFinancials, "deletedKeys" | "revivedKeys">, t: StoredTransaction, at: string): StoredTransaction {
  const gen = restoreGeneration(d);
  return { ...t, deletedAt: at, updatedAt: at, ...(gen ? { deletedGen: gen } : {}) };
}

/**
 * Un-deletes a soft-deleted transaction ("Recently deleted → Restore") as a
 * REVIVAL at the next restore generation (DI-14, session 5; DI-13's
 * mechanism). Clearing deletedAt alone lost to any other device still holding
 * the deleted copy, because the merge ranks a deleted copy above a live one.
 * The revival beats every deletion made at an earlier generation -- every one
 * another device can hold -- and deleting it again (softDelete, at this new
 * generation) beats the revival in turn.
 */
export function undeleteTransaction(d: LocalFinancials, id: string, at: string): LocalFinancials {
  return undeleteTransactions(d, [id], at);
}

/** Several rows at once, at one restore generation (travel slice 1: an exchange's two rows go back together). */
export function undeleteTransactions(d: LocalFinancials, ids: string[], at: string): LocalFinancials {
  const gen = restoreGeneration(d) + 1;
  const which = new Set(ids);
  return {
    ...d,
    transactions: d.transactions.map((t) => {
      if (!which.has(t.id)) return t;
      const { deletedAt: _deletedAt, deletedGen: _deletedGen, ...rest } = t;
      return { ...rest, updatedAt: at };
    }),
    revivedKeys: { ...(d.revivedKeys ?? {}), transactions: { ...(d.revivedKeys?.transactions ?? {}), ...Object.fromEntries(ids.map((id) => [id, gen])) } },
  };
}

/**
 * Scrubs a soft-deleted transaction's sensitive payload and stamps
 * purgedAt -- does NOT remove the row (see purgedAt's own doc comment for
 * why). Keeps only what's needed for merge-safety and the tombstone chain
 * (id, bucket, currency, date, deletedAt, deletedGen) -- everything else that could
 * carry information about what was bought, from whom, or how (amount,
 * description, category, payment method/note/card, and every linking
 * field: recurringId, cycleDate, debtId, goalId, extraForRecurringId,
 * efAmount, debtAdjustment,
 * linkedPaymentId) is dropped, not just the description/amount named when
 * this was designed -- a purge that left a linked debtId or a payment note
 * behind would still be a real, if smaller, version of the same leak.
 * Only meaningful on an already-soft-deleted transaction; callers must
 * gate on deletedAt themselves (matches restoreTransaction's own
 * precedent of leaving that check to the caller, not this function).
 */
export function purgeTransaction(t: StoredTransaction, now: Date = new Date()): StoredTransaction {
  return {
    id: t.id,
    amount: 0,
    currency: t.currency,
    bucket: t.bucket,
    description: "",
    date: t.date,
    deletedAt: t.deletedAt,
    ...(t.deletedGen ? { deletedGen: t.deletedGen } : {}),
    purgedAt: now.toISOString(),
  };
}

// 30 days: long enough that "Recently deleted" stays a real undo window
// (same instinct as Photos/Mail apps' own "recently deleted" retention),
// short enough that "forever" stops being the default -- deferred at
// 2.6.3b's soft-delete launch, decided 2026-09-01.
export const DELETED_TRANSACTION_RETENTION_DAYS = 30;

/**
 * Auto-purges every soft-deleted transaction past the retention window --
 * checked opportunistically on load (no background job needed for a
 * client-only app), not a timer. Already-purged rows are left alone
 * (purgeTransaction is idempotent in effect, but re-running it would
 * pointlessly re-stamp purgedAt with a new timestamp, which would read as
 * "just removed" when it wasn't). Returns the SAME array reference when
 * nothing needs purging, so a caller can cheaply check "did anything
 * change" via reference equality instead of a deep comparison.
 */
export function autoPurgeExpired(
  transactions: StoredTransaction[],
  now: Date = new Date(),
  retentionDays: number = DELETED_TRANSACTION_RETENTION_DAYS,
): StoredTransaction[] {
  const cutoffMs = retentionDays * 24 * 3600 * 1000;
  let changed = false;
  const result = transactions.map((t) => {
    if (t.deletedAt == null || t.purgedAt != null) return t;
    const age = now.getTime() - new Date(t.deletedAt).getTime();
    if (age <= cutoffMs) return t;
    changed = true;
    return purgeTransaction(t, now);
  });
  return changed ? result : transactions;
}

export interface MergeTransactionsResult {
  transactions: StoredTransaction[];
  /** Present only on the second (server) side -- pulled into the merged result. Feeds the "N new transactions added" toast (Phase 2.7 sub-phase 3). */
  addedFromServer: number;
  /** Same id on both sides with genuinely different content, resolved automatically by updatedAt -- surfaced so the caller can say what happened, not resolve it invisibly (docs/ROADMAP.md Phase 2.7's own design note). */
  conflictsResolved: number;
  /** The winning copy of each transaction counted in conflictsResolved (conflicts.length === conflictsResolved, always) -- a bare count can't tell a user WHAT changed (which amount, which description) when a last-writer-wins pick silently overrides an edit; this is what a caller needs to say that, not just that something happened. */
  conflicts: StoredTransaction[];
  /** Item 7: the server's copies taken because only the server's side changed (the fingerprint rule). Empty without a rule. */
  oneSidedFromServer: StoredTransaction[];
  /** Session 9: rows only the server holds (the other device added them). */
  addedRows: StoredTransaction[];
  /** Session 9: rows live here that the server's deleted or purged copy outranked (the other device deleted them), with this device's copy. */
  deletedRows: { server: StoredTransaction; local: StoredTransaction }[];
}

/**
 * Item 7 (owner, session 8): the fingerprint rule for transactions, plan H's
 * rule. `seen` is this device's fingerprint of each transaction as the
 * server held it at the last sync; `fingerprint` leaves out migration-only
 * fields. Which side changed is judged on each side's copy as it was before
 * the merge's own rewrites (`beforeLocal` / `beforeServer`: the card remap),
 * because the record was taken before them too.
 */
export interface TransactionRule {
  seen: Record<string, string>;
  fingerprint: (t: StoredTransaction) => string;
  beforeLocal?: Map<string, StoredTransaction>;
  beforeServer?: Map<string, StoredTransaction>;
}

/**
 * Tombstone rank -- purgedAt outranks deletedAt outranks active,
 * unconditionally, no timestamp comparison. Mirrors purgeTransaction's own
 * doc comment on StoredTransaction.purgedAt one level up: a purge
 * deliberately never removes the row, specifically so this rank can win
 * outright over a stale active or soft-deleted copy from a device that
 * hasn't seen the purge yet. A row with a HIGHER rank is never displaced
 * by a lower-ranked one, regardless of which was touched more recently --
 * a delete or a purge is a deliberate action that must never be silently
 * reverted by an older copy.
 */
function tombstoneRank(t: StoredTransaction): number {
  if (t.purgedAt != null) return 2;
  if (t.deletedAt != null) return 1;
  return 0;
}

/**
 * Resolves one id that exists on both sides. Rank wins first and
 * unconditionally (see tombstoneRank). Only when both sides carry the SAME
 * rank does content get compared at all: genuinely identical content isn't
 * a conflict (nothing to arbitrate), genuinely different content is a real
 * edit-vs-edit conflict, resolved by `updatedAt` -- last-writer-wins,
 * matching the design's own reasoning (docs/ROADMAP.md Phase 2.7): a
 * genuine conflict is rare enough for a two-device personal app that
 * blocking a routine sync on it is worse than an occasional silently-
 * applied "wrong" pick, as long as the caller is TOLD a conflict happened.
 * A missing `updatedAt` sorts as older than any real timestamp -- it's
 * stamped on every write since 2.6.3(c), so a copy that's never been
 * touched again is exactly the one that should lose to one that has.
 *
 * Content and ties use SYNC-1 step 2's helpers (lib/canonical.ts, owner
 * 2026-10-07). "Same content" is compared in key order: plain JSON.stringify
 * counted one record holding its keys in a different order (a migration
 * appends a field, a spread rebuilds a record) as a conflict, and drew a
 * merge notice. Equal edit times (or none) with different content go to
 * the larger canonical text. Until 2026-10-07 they went to whichever copy was
 * passed first, so two devices merging the same pair kept different
 * versions.
 */
function resolveTransactionConflict(a: StoredTransaction, b: StoredTransaction, revivedGen?: number, rule?: TransactionRule): { winner: StoredTransaction; isConflict: boolean; fromServerOnly?: boolean } {
  const rankA = tombstoneRank(a);
  const rankB = tombstoneRank(b);
  // DI-13 follow-up (session 4): a restore from a file revives the live copy
  // over a deletion (or purge) made in an EARLIER restore generation -- one
  // the restoring device never saw. A deletion at the restore's generation or
  // later was made after seeing it, and still wins.
  if (rankA !== rankB && (rankA === 0 || rankB === 0)) {
    const [live, gone] = rankA === 0 ? [a, b] : [b, a];
    if (revivalWins(revivedGen, gone.deletedGen)) return { winner: live, isConflict: false };
  }
  if (rankA !== rankB) return { winner: rankA > rankB ? a : b, isConflict: false };
  if (stableStringify(a) === stableStringify(b)) return { winner: a, isConflict: false };
  const timeA = a.updatedAt ? new Date(a.updatedAt).getTime() : -Infinity;
  const timeB = b.updatedAt ? new Date(b.updatedAt).getTime() : -Infinity;
  const winner = timeA !== timeB ? (timeA > timeB ? a : b) : tieBreak(a, b);
  // Item 7 (owner, session 8): two live copies, after every rank and revival
  // check above. `a` is this device's, `b` the server's. A deleted or purged
  // pair keeps the rule above exactly (pinned: tx-rule.pins.test.ts).
  if (rule && rankA === 0) {
    const fa = rule.fingerprint(rule.beforeLocal?.get(a.id) ?? a);
    const fb = rule.fingerprint(rule.beforeServer?.get(b.id) ?? b);
    const base = rule.seen[a.id];
    if (fa === fb) return { winner, isConflict: false };                                // they differ only in fields a migration adds
    if (base !== undefined && fa === base) return { winner: b, isConflict: false, fromServerOnly: true }; // only the server changed
    if (base !== undefined && fb === base) return { winner: a, isConflict: false };     // only this device changed
  }
  // DI-12 (owner, 2026-10-07): two deletions, or two purges, of one
  // transaction are the same fact whatever their times -- never a conflict.
  // Each device purges on its own load with its own `now`, so two purged
  // copies differ in purgedAt alone, and counting that drew a notice about an
  // empty record. The pick above still makes both sides keep the same copy.
  return { winner, isConflict: rankA === 0 };
}

/**
 * Phase 2.7, sub-phase 1 -- the sync merge engine, pure. Wired since
 * sub-phase 2: mergeFinancials calls it, for the conflict merge
 * (mergeAndPush) and the fetch on open (fetchAndMerge).
 * Design approved 2026-08-26 (docs/ROADMAP.md): union by id, present on
 * one side only is kept, tombstones outrank active copies, a genuine
 * same-id conflict resolves by updatedAt and is reported, not silent.
 *
 * Order-independent in its per-id outcome: which side is "local" only
 * changes which count (addedFromServer) the caller sees, never which content
 * wins. That has held for equal edit times only since 2026-10-07. Before
 * then, resolveTransactionConflict gave an equal-time tie to the first
 * argument, and the symmetry test never paired two equal times, so this
 * comment claimed more than the code did. lib/transaction-tie-break.test.ts
 * pins the tie.
 */
export function mergeTransactions(local: StoredTransaction[], server: StoredTransaction[], revived?: Record<string, number>, rule?: TransactionRule): MergeTransactionsResult {
  const serverById = new Map(server.map((t) => [t.id, t]));
  const localIds = new Set(local.map((t) => t.id));
  const transactions: StoredTransaction[] = [];
  const conflicts: StoredTransaction[] = [];
  const oneSidedFromServer: StoredTransaction[] = [];
  const addedRows: StoredTransaction[] = [];
  const deletedRows: { server: StoredTransaction; local: StoredTransaction }[] = [];
  let addedFromServer = 0;

  for (const l of local) {
    const s = serverById.get(l.id);
    if (!s) { transactions.push(l); continue; }
    const { winner, isConflict, fromServerOnly } = resolveTransactionConflict(l, s, revived?.[l.id], rule);
    if (isConflict) conflicts.push(winner);
    if (fromServerOnly) oneSidedFromServer.push(winner);
    if (winner === s && tombstoneRank(l) === 0 && tombstoneRank(s) > 0) deletedRows.push({ server: s, local: l });
    transactions.push(winner);
  }
  for (const s of server) {
    if (!localIds.has(s.id)) { transactions.push(s); addedFromServer++; addedRows.push(s); }
  }

  return { transactions, addedFromServer, conflictsResolved: conflicts.length, conflicts, oneSidedFromServer, addedRows, deletedRows };
}
