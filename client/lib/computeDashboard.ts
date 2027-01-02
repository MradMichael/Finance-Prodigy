import { spentByBucket, spendingEffect, totalSpent } from "./spending";
import type { LocalFinancials, BudgetRuleKey, StoredDebt, StoredTransaction, StoredRecurring, TrackedBalance, Currency, PeriodCloseAcknowledgement, CountedTransaction } from "./localData";
import { goalProgress, goalAchievement, goalPercent, acknowledgementFor, historizedRecurringContribution, nextConfirmTarget, recurringAmountDue, BUDGET_RULES, paydayOf, salaryDayFor, SALARY_EARLY_MAX_DAYS, incomeForCycle, makeToUSDForMonth, makeToUSDOn, makeToUSDLive, inCurrencyOn, liveRateFor, budgetPctForMonth, toUSD as toUSDShared, floorCustomSplit, derivedEfBalance, derivedDebtBalance, activeTransactions, countedTransactions, parseLocalDate, isRecurringActive, movesTrackedBalance, lbpRateOf, ledgerCodes, roundMoney } from "./localData";
import { paydayToday, currentCycleKey, calendarKeyForDate, transactionsInCycle, cycleProgress, cycleBounds, periodBefore, periodAfter, cycleKeyForISO, periodNoun, cycleLabel, type CycleKey, type CalendarKey, type CalendarHistory } from "./period";
import { simulateDebtPayoff, type DebtInput } from "./debtEngine";
import { calendarDayOf, dayStart, addDays } from "./calendarDay";
import { rateAge } from "./rateAge";
import { currencyMeta } from "./currencyBook";
export { computeSpendByCurrency } from "./spendByCurrency"; // 9-N phase 4b: its own file, so this one keeps one pass over the rows per period
import { orZero, isMissing } from "./amount";
import { netWorthBreakdown, type NetWorthBreakdown } from "./netWorthBreakdown";
import { keptAccount, savingsCameIn } from "./keptIn";
import { rateChangeSince, type RateChange } from "./rateGainLoss";
import { achievedWhenFrom, type GoalAchievedWhen } from "./goalAchieved";
import { debtBalanceMissing, debtTermsMissing, goalMissing, goalSavedMissing, holdingsNotCounted } from "./missing";
import { billsThisCycle } from "./billsBeforePayday";
import { billPayments } from "./billPayments";
import { debtPaymentsDue } from "./debtPaymentsDue";
import { entriesLeftOut, entryName, safetyNetName, shareWasSet, goalEntriesLeftOut, cyclesEntriesLeftOut, holdingsEntriesLeftOut, walletEntriesLeftOut } from "./missingEntries";
import { dollars, fixed, percent, written, monthLong } from "./figures";
import { bucketName, thePeriod, thisPeriod } from "./phrases";
import { t, tn } from "./words";

interface Projection {
  pctComplete: number; monthsRemaining: number; requiredMonthly: number;
  paceRatio: number; onTrack: boolean; targetDateDisplay: string;
}

export interface DashboardPayload {
  user: { name: string; currency: string; payoffStrategy: "SNOWBALL" | "AVALANCHE" };
  /**
   * The CURRENT CYCLE, not the calendar month. At startDay 1 they are the
   * same; above it, `month` is the month the cycle STARTS in, which is why
   * nothing should render it directly -- use periodLabel.
   */
  period: { year: number; month: number };
  /** The current cycle named as a range ("27 Sep - 26 Oct"), or a plain month name at startDay 1. */
  periodLabel: string;
  /**
   * 2.4.81 -- the single instant every forward-looking figure in the app is
   * measured from. Computed once here and read by every consumer instead of
   * each one calling `new Date()` for itself.
   *
   * This exists because three separate mechanisms used to produce the dates
   * in Projections' two side-by-side comparison grids -- the cascade's own
   * `addMonths(new Date(), cursor)`, `projectCompletion`'s defaulted `asOf`,
   * and this file's `now` behind `debt.plan` -- and they coincided only by
   * accident of all resolving to today. Any change to when projections start
   * would have moved one column of a `grid-cols-2` and left the other,
   * putting two dates a month apart side by side under a layout that asserts
   * they are comparable. Sourcing it from the payload makes cross-screen
   * agreement (Projections, Journey, Overview, Debts) structural rather than
   * coincidental: they all read the same field off the same object.
   *
   * Deliberately still "now". Whether projections should instead start next
   * month is an open product decision and is NOT settled by this field --
   * only made changeable in one place.
   */
  anchor: Date;
  /** Any transaction ever logged, not scoped to this month — distinct from month.totalSpend, which also counts pro-rated recurring payments even when nothing's actually been logged. */
  hasLoggedTransactions: boolean;
  budgetRule: BudgetRuleKey;
  /** Resolved needs/wants/savings percentages (sum to 100) for THIS month, as currently configured — snapshotted by the caller into budgetRuleHistory so past months can be judged against the split that was actually in effect then. */
  budgetTargetPct: { needs: number; wants: number; savings: number };
  budgetTargets: { needs: number; wants: number; savings: number };
  budgetRollover: { needs: number; wants: number; savings: number };
  /** budgetTargets + budgetRollover, floored at 0 — what BucketRow/budgetPace actually judge spend against. */
  effectiveBudgetTargets: { needs: number; wants: number; savings: number };
  budgetPace: {
    bucket: "NEEDS" | "WANTS" | "SAVINGS"; label: string;
    pctOfMonthElapsed: number; pctOfBudgetUsed: number; projectedPct: number;
    status: "ok" | "watch" | "over"; message: string;
  }[];
  health: {
    score: number; grade: string;
    /** ERR-06 (session 22; approved and merged in session 23, b173718): false until there's income and at least one entry. Before that
     *  two sub-scores read 100 from nothing (0% of $0 on essentials, no debt payments) and a new
     *  account scored 44, "Gaining ground". The score and grade are still computed; nothing shows them. */
    measured: boolean;
    components: { key: string; label: string; score: number; weight: number; detail: string }[];
  };
  encouragements: string[];
  streaks: { key: string; label: string; count: number; message: string }[];
  month: {
    income: number; needsSpend: number; wantsSpend: number; savingsContrib: number;
    totalSpend: number; netCashFlow: number; savingsRatePct: number;
  };
  emergencyFund: {
    targetMonths: number; targetAmount: number; balance: number;
    coverageMonths: number; pctFunded: number; remaining: number;
  };
  debt: {
    totalBalance: number; count: number;
    plan: {
      feasible: boolean; months: number; debtFreeDateDisplay: string | null;
      totalInterest: number; monthlyCommitment: number; warning?: string;
    } | null;
    comparison: {
      snowball: { feasible: boolean; months: number; totalInterest: number; debtFreeDateDisplay: string | null };
      avalanche: { feasible: boolean; months: number; totalInterest: number; debtFreeDateDisplay: string | null };
      avalancheSavesVsSnowball: number;
    } | null;
  };
  goals: {
    id: number; name: string; emoji: string | null; type: string;
    /** Session 52: the stored goal's own id. `id` is only this list's numbering (1, 2, ...); look a goal up by this. */
    storedId: string;
    /** TODO 152: null when stored as not-a-number. PR B: currentAmount is null when the saved figure is (goalSavedMissing). */
    targetAmount: number | null; currentAmount: number | null; currency: Currency; projection: Projection;
    /** TODO 152, PR B (M3): its target or saved figure is missing (goalMissing): no percent, pace or payment; never achieved. */
    missing: boolean;
    paused: boolean;
    /** Phase 2.8.3: the one rule (goalAchievement): achieved, and since when (a local day; null when nothing dates it). */
    achieved: boolean; achievedOn: string | null;
    /** TODO 155: what an achieved goal says about when (lib/goalAchieved.ts); null when it isn't achieved. */
    achievedWhen: GoalAchievedWhen | null;
    /** TODO 152, PR B3a: the entries left out of its saved figure (none for a goal whose saved figure is missing: it's named itself). */
    leftOut: string[];
  }[];
  sixMonthTrend: { ymKey: number; income: number; spend: number; savingsContrib: number }[];
  /**
   * CALENDAR-keyed, unlike every other history (2.4.87). TODO 152, PR B3b (N4): a point's `leftOut`, the entries its figure
   * left out: a stored month's as stored, this month's from netWorthEntries (none when nothing is left out).
   */
  netWorthTrend: CalendarHistory<{ value: number; leftOut?: string[] }>;
  upcomingRenewals: {
    id: string; name: string; emoji: string; amount: number; currency: Currency;
    dueDate: string; dueInDays: number;
    /** Count of unconfirmed past-due cycles, collapsed to one entry per item, never one per missed cycle. 0 means this entry is a plain upcoming (not yet due) renewal. */
    overdueCount: number;
  }[];
  balanceChecks: {
    id: string; name: string; currency: string;
    /** expected/actual/discrepancy are normalized to USD, like every other cross-cutting total in this payload — `currency` is the balance's own native currency, kept for display labeling only. */
    /** Live running total (starting balance minus every transaction since), as of right now. */
    expected: number;
    /** DI-06 (session 30): the same figure in the balance's own currency (trackedBalanceNow): Balance Check's "Expected now", and what net worth counts (at today's rate). */
    nowNative: number;
    actual: number | null; actualDate: string | null;
    /** actual - expectedAsOfCheck, when actual is known -- judged against what was expected AT THE MOMENT actual was confirmed, not today's live `expected`. Logging a new transaction after a confirmed-accurate check-in moves `expected` but not `actual`, which isn't a real discrepancy -- it just means the check-in predates that transaction. */
    discrepancy: number | null;
    /** Net effect (in USD) of transactions logged after actualDate -- 0 when there's been no activity since the last check, or no check has ever been done. */
    changeSinceCheck: number;
    /**
     * 2.4.124 / period close Phase 2. The acknowledgement that currently
     * applies to this gap, or null.
     *
     * Computed ONCE, here, and read by BOTH surfaces that verdict on a gap
     * -- BalanceCheckScreen's badge and the balance-check alert below.
     * Deliberate, and the whole point: two surfaces deriving it
     * independently is exactly the cross-surface disagreement this project
     * keeps logging. One derived value cannot disagree with itself.
     *
     * It does NOT touch `discrepancy`, which stays the frozen figure. An
     * acknowledged gap is still a gap; only its status changes.
     */
    acknowledged: PeriodCloseAcknowledgement | null;
  }[];
  netWorth: {
    assets: number;
    liabilities: number;
    total: number;
    /** Item 4a (session 25): null with no monthly income set (nothing to measure against). */
    tier: string | null;
    tierColor: "jade" | "brass" | "coral" | "mute";
    suggestions: string[];
    /** Each item behind `assets` and `liabilities`; their `shown` figures add up exactly to those two totals. */
    breakdown: Omit<NetWorthBreakdown, "assetsUSD" | "liabilitiesUSD">;
    /** What rate changes since payday did to what's held outside dollars (docs/plans/rate-gain-loss.md); null for none. */
    rateChange: RateChange | null;
  };
  /**
   * A prioritized, actionable subset of signals already computed above for
   * their own cards (budgetPace, emergencyFund, debt.plan, upcomingRenewals,
   * balanceChecks) -- surfaced together so the user doesn't have to go
   * check every screen individually to notice something needs attention.
   * `screen` is a plain string (not the UI's Screen type, to keep this a
   * pure data layer) -- callers cast it when navigating.
   */
  alerts: { id: string; severity: "critical" | "warning"; message: string; screen: string }[];
  /**
   * TODO 152, PR B (owner, 2026-12-02, M4): the rows each total leaves out because a figure is missing, by name, for the line
   * under it ("Not counted, amount missing: ..."). netWorth: assets, debts with no balance, goals with no saved figure, tracked
   * balances. debts: debts with no balance. plan: debts out of the payoff plan (no balance, or a balance with its APR or minimum
   * missing, M7) and goals with either figure missing. goals: goals with either figure missing. recurring: recurring payments
   * with no amount. holdings: net worth's, less the debts (Currency's "Cash & assets, by currency"). debtPlan: plan's debts, for
   * the line beside a debt-free date.
   *
   * PR B2 (owner, 2026-12-02, E0 to E3): an entry whose amount is missing, named ("Gum (01/12/2026)"). debtEntries: by debt id,
   * the payments left out of that debt's balance (a debt whose balance is missing is named itself instead). safetyNet: the
   * entries left out of the safety net ("share unknown" when the share is missing too). These join debts, debtPlan and plan.
   * netWorthEntries: both, once each, for the line under net worth; kept apart from netWorth, which alone makes this month a
   * gap (M5): an entry doesn't (PR B).
   */
  //
  // PR B3a (owner, 2026-12-03): goals, holdings, plan and netWorthEntries add the entries left out of a goal's saved figure
  // and of a tracked balance's expected one. walletEntries: by tracked balance id. month: this cycle's (M1, any type);
  // sixMonths: the six cycles the cash-flow chart and Statistics cover.
  notCounted: {
    netWorth: string[]; debts: string[]; debtPlan: string[]; plan: string[]; goals: string[]; recurring: string[]; holdings: string[];
    debtEntries: Record<string, string[]>; safetyNet: string[]; netWorthEntries: string[];
    walletEntries: Record<string, string[]>; month: string[]; sixMonths: string[];
  };
  /** N5 (TODO 152, PR B3a): the months a comparison may take as its base, and whether this month leaves something out (C1). */
  netWorthBase: NetWorthBase;
}

/** A projected local date as DD/MM/YYYY (Q26, owner, session 22: one date format everywhere; it was DD-MM-YYYY). */
export function dateFmt(d: Date) {
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
}

/**
 * AUD-04 (external audit, 2026-08-28): a HISTORICAL month used to check a
 * recurring item's activity at that month's first day only (`monthStart`
 * alone) -- an item starting mid-month (e.g. the 10th) read as "not yet
 * active" for that whole month, undercounting real historical spend in
 * the trend chart, budget rollover, and savings streak alike (all three
 * shared this same single-point-in-time check). isRecurringActive's own
 * active window is contiguous, so checking BOTH the month's first and
 * last day catches an item active at either edge -- covers "starts
 * mid-month" (this finding's exact repro) without changing behavior for
 * an item already active the whole month. (An item that both starts AND
 * is exhausted/ends entirely within this same single month -- shorter-
 * lived than its own recurrence period -- isn't covered by a two-point
 * check; not a case a monthly-or-slower recurring item is expected to
 * produce.) The CURRENT month is unaffected -- it already evaluates as of
 * `now`, exactly like `month.totalSpend` at the top of this function.
 */
export function historizedRecurAsOf(r: StoredRecurring, cycleStart: Date, cycleEnd: Date): Date {
  if (isRecurringActive(r, cycleStart)) return cycleStart;
  // Last day of THIS CYCLE, not of cycleStart's calendar month. Under a
  // 27th payday the cycle beginning 27 Aug ends 26 Sep, and "31 Aug" is
  // neither its last day nor even inside it once the month is short.
  // `cycleEnd` is exclusive (cycleBounds' own convention), so step back one.
  return new Date(cycleEnd.getFullYear(), cycleEnd.getMonth(), cycleEnd.getDate() - 1);
}

/**
 * The core "expected" arithmetic balanceChecks below already computed
 * inline: starting balance minus every relevant transaction (already
 * gathered and date-filtered by the caller) since. Extracted so it has
 * exactly one implementation, callable from a pre-grouped `relevantTx`
 * list (this function, used by computeDashboard's own hot loop, which
 * groups all tracked balances' transactions once via a Map to stay O(n)
 * total) or from scratch (trackedBalanceExpected below, for a one-off
 * caller with no grouping to reuse).
 */
function expectedFromRelevantTx(
  tb: Pick<TrackedBalance, "startingBalance" | "startingDate" | "currency">,
  relevantTx: CountedTransaction[],
  // Plan J (merged in session 23, bafa688): each row and the starting balance at the rate in effect on its own day.
  toUSDOn: (amount: number, currency: string | undefined, day: string) => number,
  creditsUSD: number,
): number {
  return Math.round(rawExpectedFromRelevantTx(tb, relevantTx, toUSDOn, creditsUSD) * 100) / 100;
}

/**
 * What comes into a balance without an entry of its own on it, in USD: the salary paid into it, and what savings
 * brought in (lib/keptIn.ts). `asOfDay` stops both at a past day; without it the salary runs to `today` and saving, like the
 * balance's own entries, has no last day.
 */
function creditsUSD(
  tb: Pick<TrackedBalance, "id" | "paymentMethod" | "cardId" | "currency" | "startingDate" | "startingAt" | "startingImportId">, data: LocalFinancials,
  toUSDOn: (amount: number, currency: string | undefined, day: string) => number, today: string, asOfDay?: string,
): number {
  return salaryCreditUSD(tb, data, asOfDay ?? today) + savingsCameIn(tb, data, asOfDay).reduce((s, c) => s + toUSDOn(c.amount, c.currency, c.day), 0);
}

/**
 * T2 (owner, session 33, DECISIONS_PENDING 13 (b)): what "Salary paid into" adds to a balance's expected
 * figure, in USD -- each payday after the balance's baseline day, through `throughDay`, adds that cycle's
 * Setup income (incomeHistory, as incomeForMonth reads it). The baseline day itself isn't credited: a
 * balance entered or closed on payday is taken to hold that day's salary already. A payday is a cycle's
 * first day under the current payday setting; TODO 171, A2: or the day it came, up to SALARY_EARLY_MAX_DAYS early (salaryDayFor).
 * Part of creditsUSD, which rawExpectedFromRelevantTx requires, so no entry point
 * can leave it out.
 */
/**
 * The month at a glance, stated once (docs/plans/pdf-spent-saved.md): Home's month cards and its "Left" line, and the
 * PDF report's "This month", read these figures, so the two can't drift apart.
 *   spent            Needs + Wants (T3, session 33): what was spent, before saving.
 *   saved            what went to savings, with its rate (savings over income).
 *   spentPastIncome  spent minus income: positive when spending alone went past the income.
 *   spentPctOfIncome spent as a share of income, rounded (meaningful only while spending is within income).
 *   left             income minus spending and saving: negative when the two together went past the income.
 */
export function monthSummary(month: Pick<DashboardPayload["month"], "income" | "needsSpend" | "wantsSpend" | "savingsContrib" | "savingsRatePct" | "totalSpend">) {
  const spent = month.needsSpend + month.wantsSpend;
  return {
    spent,
    saved: month.savingsContrib,
    savedPct: month.savingsRatePct,
    spentPastIncome: spent - month.income,
    spentPctOfIncome: Math.round(spent / month.income * 100),
    left: month.income - month.totalSpend,
  };
}
export type MonthSummary = ReturnType<typeof monthSummary>;

/** The line under Spent (T3, owner's subline): by how much spending passed the income, or its share of income. */
export function monthSpentLine(s: MonthSummary, money: (n: number) => string): string {
  return s.spentPastIncome >= 0.5 ? t("{amount} more than your income", { amount: money(s.spentPastIncome) }) : t("{percent} of income, before saving", { percent: percent(s.spentPctOfIncome) });
}

/** Income minus Spent and Saved: what's left, or how far spending and saving went past the income. */
export function monthLeftLine(s: MonthSummary, money: (n: number) => string): string {
  return s.left <= -0.5 ? t("Spending and saving went {amount} past your income", { amount: money(-s.left) }) : t("Left after spending and saving: {amount}", { amount: money(Math.max(0, s.left)) });
}

export function salaryCreditUSD(tb: Pick<TrackedBalance, "id" | "startingDate">, data: LocalFinancials, throughDay: string): number {
  return salaryCredits(tb, data, throughDay).reduce((s, c) => s + c.usd, 0);
}

/** salaryCreditUSD's credits one by one: the day each salary came and its amount in USD. */
function salaryCredits(tb: Pick<TrackedBalance, "id" | "startingDate">, data: LocalFinancials, throughDay: string): { day: string; usd: number }[] {
  if (!data.salaryIntoBalanceId || data.salaryIntoBalanceId !== tb.id) return [];
  const startDay = paydayOf(data);
  let key = cycleKeyForISO(tb.startingDate, startDay);
  const credits: { day: string; usd: number }[] = [];
  for (let i = 0; i < 1200; i++) {
    key = periodAfter(key, startDay);
    // TODO 171, A2: the day the salary came, when it came up to SALARY_EARLY_MAX_DAYS early; otherwise payday. Credited once, that day.
    // An early salary on or before the baseline day is taken as already held, as payday's is.
    // Review of 12 Dec: salary days aren't always in order. After a payday change leaves a short period, the next
    // period's early salary can come before the short period's own payday. Paydays are in order, and no salary comes
    // more than SALARY_EARLY_MAX_DAYS before its payday, so stop only once a payday is that far past `throughDay`.
    const payday = calendarDayOf(cycleBounds(key, startDay).start);
    if (addDays(payday, -SALARY_EARLY_MAX_DAYS) > throughDay) break;
    const day = salaryDayFor(data, key);
    if (day <= throughDay && day > tb.startingDate) credits.push({ day, usd: incomeForCycle(data.incomeHistory, key, data.income) });
  }
  return credits;
}

/**
 * Fix 5 (formula audit): a tracked balance's ledger figure in its own currency. The starting balance as entered, a row
 * in the balance's currency as it is, and a row or salary credit in another currency at its own day's rate. Added up in
 * dollars and turned back at one day's rate, a lira balance drifted whenever the rate moved between its rows.
 */
function rawExpectedNative(
  tb: Pick<TrackedBalance, "id" | "paymentMethod" | "cardId" | "startingBalance" | "startingDate" | "startingAt" | "startingImportId" | "currency">,
  relevantTx: CountedTransaction[],
  data: LocalFinancials,
  throughDay: string,
): number {
  const cur = tb.currency ?? "USD";
  const moved = relevantTx.reduce((s, t) => s + (t.bucket === "INCOME" || t.bucket === "TRANSFER" ? -1 : 1) * inCurrencyOn(data, t.amount, t.currency, cur, t.date), 0);
  const salary = salaryCredits(tb, data, throughDay).reduce((s, c) => s + inCurrencyOn(data, c.usd, "USD", cur, c.day), 0);
  const saved = savingsCameIn(tb, data).reduce((s, c) => s + inCurrencyOn(data, c.amount, c.currency, cur, c.day), 0);
  return orZero(tb.startingBalance) - moved + salary + saved;
}

/**
 * The same figure unrounded. DI-06 (session 30): a lira balance's figure in
 * lira is built from this, not from the cent-rounded dollars, which put a
 * lira reading up to half a cent's worth out (L£447 at 89,500).
 */
function rawExpectedFromRelevantTx(
  tb: Pick<TrackedBalance, "startingBalance" | "startingDate" | "currency">,
  relevantTx: CountedTransaction[],
  toUSDOn: (amount: number, currency: string | undefined, day: string) => number,
  // creditsUSD for this balance -- money in, raising expected like an INCOME row.
  credits: number,
): number {
  // INCOME transactions received on this same payment method put money IN,
  // so they subtract from "spent" (raising the expected balance) instead
  // of adding to it like every other bucket does. TRANSFER (2.4.55) gets
  // the SAME treatment, not the opposite -- its `amount` is signed to match
  // efAmount's own polarity (positive = this pool gained, negative = this
  // pool lost), which means a positive TRANSFER amount must REDUCE spentOf
  // (raising expected) exactly like INCOME's positive amount already does.
  // Deliberately not reusing the "+1, sign already baked into amount"
  // shortcut a first draft of this used -- that version's polarity was the
  // opposite of efAmount's, undocumented drift a future reader would have
  // had no way to catch from the code alone.
  const spentOf = relevantTx.reduce((s, t) => s + (t.bucket === "INCOME" || t.bucket === "TRANSFER" ? -1 : 1) * toUSDOn(t.amount, t.currency, t.date), 0);
  const startingUSD = toUSDOn(orZero(tb.startingBalance), tb.currency, tb.startingDate);
  return startingUSD - spentOf + credits;
}

/**
 * AUD-02 (external audit, 2026-08-28): a single tracked balance's live
 * "expected" figure, computed standalone from a full LocalFinancials --
 * for a one-off caller outside computeDashboard's own hot loop.
 * ImportStatement.tsx's commit() uses this to compute a real
 * expectedAtCheckUSD from the transactions actually being imported,
 * instead of trusting the bank statement's raw closing balance
 * unconditionally -- correct only if every statement row was imported,
 * not true the moment a "possible duplicate" row is left unchecked. Same
 * formula computeDashboard's own balanceChecks uses (expectedFromRelevantTx
 * above), so the two can't independently drift.
 */
/**
 * `trackedBalanceExpected` as it stood at a past INSTANT -- what the ledger
 * expected this balance to hold at the end of a cycle being closed late.
 *
 * 🔴 WHY THIS EXISTS, and why Phase 2 did not need it. Phase 2 closes the
 * CURRENT cycle, where "after the baseline" and "up to now" coincide, so the
 * live figure is the right one. Closing August on 5 October they diverge:
 * the live figure already has 27 Sep - 5 Oct spending subtracted, while the
 * user is being asked what the account held on 26 September. Subtracting one
 * moment from the other does not give a stale discrepancy, it gives a
 * meaningless one.
 *
 * The cut-off is by transaction DATE against the instant's local day, with
 * no createdAt tiering. That asymmetry against isAfterBalanceBaseline is
 * deliberate: the baseline side has to break ties on the boundary day
 * because two things happened on one date and only the clock separates them
 * (2.4.65). Here there is no tie -- `date` is a real-world date, so a
 * transaction dated 26 Sep belongs to the cycle ending 26 Sep whenever it
 * was typed.
 */
export function trackedBalanceExpectedAsOf(
  tb: Pick<TrackedBalance, "id" | "paymentMethod" | "cardId" | "startingBalance" | "startingDate" | "startingAt" | "startingImportId" | "currency">,
  data: LocalFinancials,
  asOfInstant: string,
): number {
  const cutoff = localDayOfInstant(asOfInstant);
  const relevantTx = countedTransactions(data.transactions ?? []).filter((t) => movesTrackedBalance(t, tb, data.trackedBalances) && t.date <= cutoff);
  const toUSDOn = makeToUSDOn(data);
  return expectedFromRelevantTx(tb, relevantTx, toUSDOn, creditsUSD(tb, data, toUSDOn, cutoff, cutoff));
}

/**
 * TODO 152, PR B3a: the entries left out of trackedBalanceExpectedAsOf's figure: the ones that move the balance, dated up to the
 * instant's local day (the same cut-off), whose amount is missing.
 */
export function trackedBalanceLeftOutAsOf(
  tb: Pick<TrackedBalance, "id" | "paymentMethod" | "cardId" | "startingDate" | "startingAt" | "startingImportId" | "currency">,
  data: LocalFinancials,
  asOfInstant: string,
): string[] {
  return walletEntriesLeftOut(tb, data, localDayOfInstant(asOfInstant));
}

/** An ISO instant's LOCAL calendar day. Transaction dates are local. */
function localDayOfInstant(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export function trackedBalanceExpected(
  tb: Pick<TrackedBalance, "id" | "paymentMethod" | "cardId" | "startingBalance" | "startingDate" | "startingAt" | "startingImportId" | "currency">,
  data: LocalFinancials,
): number {
  const toUSDOn = makeToUSDOn(data);
  return expectedFromRelevantTx(tb, relevantTxOf(tb, data), toUSDOn, creditsUSD(tb, data, toUSDOn, calendarDayOf(new Date())));
}

function relevantTxOf(tb: Pick<TrackedBalance, "id" | "paymentMethod" | "cardId" | "startingDate" | "startingAt" | "currency">, data: LocalFinancials): CountedTransaction[] {
  return countedTransactions(data.transactions ?? []).filter((t) => movesTrackedBalance(t, tb, data.trackedBalances)); // TODO 152, PR B3a: the one rule
}

/**
 * DI-06 (owner, session 30, DECISIONS_PENDING entry 2 (a)): a tracked
 * balance's current balance, as Balance Check's "Expected now" shows it -- the
 * one figure net worth, the currency screen's holdings and Balance Check read.
 * `expectedUSDRaw` is the ledger's figure, unrounded (rawExpectedFromRelevantTx:
 * each row at its own day's rate). A lira balance reads it in lira at its last check's day's
 * rate, or its start day's before any check (COPY-06's rule); `usdToday`
 * values that at today's rate, as every held lira figure is (assets, goals;
 * 2.4.90's stock rule). A dollar balance is its figure in both.
 */
export function trackedBalanceNow(
  tb: Pick<TrackedBalance, "currency">,
  nativeRaw: number,
  data: LocalFinancials,
): { native: number; usdToday: number } {
  if (!tb.currency || tb.currency === "USD") { const usd = roundMoney(nativeRaw); return { native: usd, usdToday: usd }; }
  if (tb.currency === "LBP") {
    const native = Math.round(nativeRaw);
    return { native, usdToday: toUSDShared(native, "LBP", lbpRateOf(data)) };
  }
  // 9-N phase 2: another currency rounded to its own decimals, and in dollars at today's rate. With no rate today it is
  // left out (0), never priced at 89,500.
  const live = liveRateFor(data, tb.currency);
  if (live === null) return { native: 0, usdToday: 0 };
  const scale = 10 ** currencyMeta(tb.currency).decimals;
  const native = Math.round(nativeRaw * scale) / scale;
  return { native, usdToday: native / live };
}

/** trackedBalanceNow for a caller outside computeDashboard's loop (the currency screen's holdings). */
export function trackedBalanceNowOf(tb: TrackedBalance, data: LocalFinancials): { native: number; usdToday: number } {
  return trackedBalanceNow(tb, rawExpectedNative(tb, relevantTxOf(tb, data), data, calendarDayOf(new Date())), data);
}

/**
 * 2.4.55 sub-phase 3 -- Overview's past-month review card, extracted from
 * StatisticsScreen.tsx's own local `periodTotals` so a third screen doesn't
 * grow a third independent copy of this exact math. One deliberate
 * improvement over the version this replaces: StatisticsScreen's original
 * converted LBP transactions at TODAY's flat `lbpRate`, not the rate in
 * effect during the reviewed month -- every other historized total in this
 * file (sixMonthTrend, budgetRollover) already uses `toUSDForMonth`, and a
 * past month's own review should be no less accurate than those. A genuine
 * behavior change for StatisticsScreen's own comparison table once it's
 * wired to call this instead of its local copy, not a silent one -- flagged
 * here and in the commit, not hidden.
 *
 * `recurAsOf` is the caller's call, same as it always was: StatisticsScreen
 * passes `now` for the current month and the 1st of last month for its
 * comparison row; Overview's past-month selector passes the 1st of
 * whichever month was chosen, since by definition a "review a past month"
 * selection is already closed.
 */
export function periodTotals(
  data: LocalFinancials, ym: CycleKey, recurAsOf: Date,
): { income: number; needs: number; wants: number; savings: number } {
  const startDay = paydayOf(data);
  const toUSDForMonth = makeToUSDForMonth(data);
  // R4 (session 56): the period's rows from the index (lib/period.ts), then the live ones: the same rows, in the same order.
  const tx = countedTransactions(transactionsInCycle(data.transactions ?? [], ym, startDay)); // TODO 152, PR B: a missing amount is left out
  // Session 19: the shared spending rule (lib/spending.ts): a change-back nets against Wants; income, transfers and other reimbursements stay out.
  const toUSDOn = makeToUSDOn(data); // plan J (merged in session 23, bafa688): what each row cost, on its own day
  const spent = spentByBucket(tx, (t) => toUSDOn(t.amount, t.currency, t.date));
  const salary = incomeForCycle(data.incomeHistory, ym, data.income);
  const txIncome = tx.filter((t) => t.bucket === "INCOME").reduce((s, t) => s + toUSDOn(t.amount, t.currency, t.date), 0);
  const out = { income: salary + txIncome, needs: spent.needs, wants: spent.wants, savings: spent.savings };
  for (const r of data.recurring ?? []) {
    const usd = toUSDForMonth(historizedRecurringContribution(r, ym, recurAsOf, startDay), r.currency, ym);
    if (r.bucket === "NEEDS") out.needs += usd;
    else if (r.bucket === "WANTS") out.wants += usd;
    else out.savings += usd;
  }
  return out;
}

/**
 * Converts StoredDebt[] to the currency-blind DebtInput[] debtEngine.ts
 * expects -- the ONE place this conversion happens (Phase 1.4). Previously
 * two independent, near-identical construction sites existed here and in
 * ProjectionsScreen.tsx; debtEngine.ts itself has zero currency awareness
 * anywhere in its amortization loop and stays that way deliberately (it's
 * already a pure, tested engine -- converting at this boundary is lower
 * risk than teaching the simulation loop about currency). Filters
 * balance > 0, matching the convention used everywhere else a debt list
 * gets aggregated (DebtsScreen's activeDebts, totalMinPayments above) --
 * harmless either way since simulateDebtPayoff re-filters internally, but
 * one behavior, not two slightly different ones.
 *
 * Phase 2.6.3a: balance comes from derivedDebtBalance(d, transactions, data), not
 * d.balance -- the stored field stops being read anywhere debt payoff math
 * happens.
 */
/** The months of net worth stored with a figure (TODO 152: one stored without stays stored, and is left out here). */
export function storedMonths(d: Pick<LocalFinancials, "netWorthHistory">): CalendarHistory<{ value: number; leftOut?: string[] }> {
  return (d.netWorthHistory ?? []).flatMap((h) => (isMissing(h.value) ? [] : [{ ...h, value: h.value }]));
}

/** TODO 152, PR B3a (N5): a month stored with a figure and no mark of an entry left out (`leftOut`, written from B3b). */
export function completeMonths(d: Pick<LocalFinancials, "netWorthHistory">): CalendarHistory {
  return storedMonths(d).filter((h) => !(Array.isArray(h.leftOut) && h.leftOut.length > 0)).map(({ ym, value, at }) => ({ ym, value, ...(at ? { at } : {}) }));
}

export interface NetWorthBase {
  /** The latest complete month before this one: Overview's "up on last month". */
  latest: { ym: CalendarKey; value: number } | null;
  /** The earliest: Journey's "You started at"; firstTracked when no month was stored before it (a gap or a marked one). */
  earliest: { ym: CalendarKey; value: number; firstTracked: boolean } | null;
  /** C1: this month's own figure leaves something out (a row's figure missing, or an entry), so it's compared with nothing. */
  incomplete: boolean;
}

/** N5 (owner, 2026-12-03): a comparison's base, from the months stored before this calendar month. */
export function comparisonBase(d: Pick<LocalFinancials, "netWorthHistory">, now: Date, incomplete: boolean): NetWorthBase {
  const thisYm = calendarKeyForDate(now);
  const before = (d.netWorthHistory ?? []).filter((h) => h.ym < thisYm);
  const complete = completeMonths(d).filter((h) => h.ym < thisYm).sort((a, b) => a.ym.localeCompare(b.ym));
  if (complete.length === 0) return { latest: null, earliest: null, incomplete };
  const first = complete[0], last = complete[complete.length - 1];
  return {
    latest: { ym: last.ym, value: last.value },
    earliest: { ym: first.ym, value: first.value, firstTracked: !before.some((h) => h.ym < first.ym) },
    incomplete,
  };
}

/** N5: a calendar month as a comparison names it: "October", with its year when it isn't this one ("October 2025"). */
export function monthNamed(ym: CalendarKey, now: Date): string {
  const [y, m] = ym.split("-").map(Number);
  return y === now.getFullYear() ? monthLong(m) : `${monthLong(m)} ${y}`;
}

export function toDebtInputs(debts: StoredDebt[], lbpRate: number, transactions: StoredTransaction[], data: LocalFinancials): DebtInput[] {
  const toUSDLive = makeToUSDLive({ lbpRate, rates: data.rates }); // 9-N phase 2: each debt's own currency, at today's rate
  return debts
    .map((d) => ({ d, balance: derivedDebtBalance(d, transactions, data) }))
    // TODO 152, PR B (M7): a debt with its balance, APR or minimum missing is out of the payoff plan (orZero below is for the type).
    .filter(({ d, balance }) => balance > 0 && !debtBalanceMissing(d) && !debtTermsMissing(d))
    .map(({ d, balance }) => ({
      id: d.id, name: d.name,
      balance: toUSDLive(balance, d.currency),
      aprPct: orZero(d.apr),
      minimumPayment: toUSDLive(orZero(d.minPayment), d.currency),
    }));
}

/**
 * CurrencyScreen's "cash & assets, by currency" split: assets, tracked
 * balances, and goals (each locked to its own currency since Phase 1.4) --
 * a saved goal balance is a real currency holding, same bucket as an asset
 * or tracked balance. The emergency fund stays out (always USD, no currency
 * field of its own). Debts are deliberately excluded, not just forgotten --
 * a liability moves the OPPOSITE direction from an asset when LBP devalues
 * (cheaper to repay in USD terms, not "exposed" the way an LBP asset is);
 * netting it into this sum would understate real exposure, not double-count.
 *
 * DI-06 (owner, session 30): a tracked balance counts at its current figure
 * (trackedBalanceNow), the one net worth counts. It was the last confirmed
 * figure (`actualBalance ?? startingBalance`), so spending since the check-in
 * didn't reduce "cash & assets". A goal kept in a tracked balance is in that balance's figure (lib/keptIn.ts).
 */
export function computeHoldingsByCurrency(data: LocalFinancials, lbpRate: number): { usdAssets: number; lbpAssets: number; others: { code: string; native: number; usd: number }[]; holdingsTotalUSD: number } {
  // TODO 152, PR B: a tracked balance with no starting figure is left out (its figure would be its spending alone).
  const trackedNative = (b: TrackedBalance) => (isMissing(b.startingBalance) ? 0 : trackedBalanceNowOf(b, data).native);
  const heldIn = (code: string) => data.assets.filter((a) => a.currency === code).reduce((s, a) => s + orZero(a.value), 0)
    + data.trackedBalances.filter((b) => b.currency === code).reduce((s, b) => s + trackedNative(b), 0)
    + data.goals.filter((g) => g.currency === code && !keptAccount(data, g.keptIn)).reduce((s, g) => s + goalProgress(g, data), 0);
  const usdAssets = heldIn("USD");
  const lbpAssets = heldIn("LBP");
  // 9-N phase 4a: each other currency held, in its own units and in dollars at today's rate, in the order first met.
  // One with no rate is left out (never priced at 89,500 or one-for-one), as net worth leaves it out.
  const codes: string[] = [];
  for (const c of [...data.assets, ...data.trackedBalances, ...data.goals].map((x) => x.currency ?? "USD")) {
    if (c !== "USD" && c !== "LBP" && !codes.includes(c)) codes.push(c);
  }
  const others = codes.flatMap((code) => {
    const live = liveRateFor({ lbpRate, rates: data.rates }, code);
    if (live === null) return [];
    const native = heldIn(code);
    return [{ code, native, usd: native / live }];
  });
  const holdingsTotalUSD = toUSDShared(usdAssets, "USD", lbpRate) + toUSDShared(lbpAssets, "LBP", lbpRate) + others.reduce((s, o) => s + o.usd, 0);
  return { usdAssets, lbpAssets, others, holdingsTotalUSD };
}


export function computeDashboard(input: LocalFinancials): DashboardPayload {
  // Normalize arrays so partial objects from sync/patch never crash.
  // Phase 2.6.3b: also drops soft-deleted transactions here, once, so every
  // read below (spend totals, trend, rollover, streaks, balance checks,
  // recurring-confirm status, ledger derivation) sees a clean ledger without
  // each site needing its own deletedAt filter. The only legitimate reader
  // of the full array (deletedAt included) is the "Recently deleted" view
  // itself, which reads financials.transactions directly, never through
  // computeDashboard.
  // TODO 152, PR B (owner, 2026-12-02, M6): and drops each row whose amount is missing (countedTransactions), so every total
  // below is what it would be without it. The lists show it, from financials.transactions.
  const data: Omit<LocalFinancials, "transactions"> & { transactions: CountedTransaction[] } = {
    ...input,
    transactions:     countedTransactions(input.transactions ?? []),
    goals:            input.goals            ?? [],
    debts:            input.debts            ?? [],
    recurring:        input.recurring        ?? [],
    cards:            input.cards            ?? [],
    assets:           input.assets           ?? [],
    trackedBalances:  input.trackedBalances  ?? [],
    netWorthHistory:  input.netWorthHistory  ?? [],
  };
  // TODO 152, PR B3a: the whole ledger, for the one rule that reads the entries left out (goalAchievement); `data` holds the
  // counted rows only.
  const ledger = { ...data, transactions: input.transactions ?? [] } as LocalFinancials;

  // The one anchor -- see DashboardPayload.anchor. Everything time-relative
  // in this file, and every consumer of the payload, measures from this.
  const now = new Date();
  // The user's payday, or 1 when unset. Read once; every period call below
  // takes it explicitly (Phase 2a made that a compile error to omit).
  const startDay = paydayOf(data);
  // Hoisted here rather than defined beside budgetPace, which is where it
  // used to live: the encouragement strings ~300 lines below also need it,
  // and a noun that only exists in the bottom third of this function is a
  // standing invitation to write "month" in the top two thirds -- which is
  // exactly what happened (2.4.100).
  const noun = periodNoun(paydayToday(startDay));
  const period = thisPeriod(noun);

  // ── Budget rule targets ──────────────────────────────────────────
  const ruleKey: BudgetRuleKey = data.budgetRule ?? "50-30-20";
  const baseRule = BUDGET_RULES[ruleKey];
  // Floored so a pre-MIN_SPLIT_PCT stored value (e.g. needs=0, saved before
  // BudgetScreen's slider floor/heal existed, or on a device that hasn't
  // opened Budget since) can't leak a broken split into Overview/Financial
  // Health/Safety Net -- those never mount BudgetScreen's own heal effect,
  // so this is the one place all of them are guaranteed to read a sane value.
  const budgetTargetPct = ruleKey === "custom"
    ? floorCustomSplit(data.budgetCustomNeeds ?? 50, data.budgetCustomWants ?? 30)
    : { needs: baseRule.needs, wants: baseRule.wants, savings: baseRule.savings };
  // Cycle-derived, not calendar-derived: on 28 Sep under a 27th payday the
  // active period began 27 Sep, and a header reading "September" beside
  // figures describing 27 Sep - 26 Oct is the two-meanings-one-label problem
  // 2.4.87 exists to prevent.
  const currentCycle = currentCycleKey(now, startDay);
  const [cycleYear, cycleMonth] = currentCycle.split("-").map(Number);
  const month = cycleMonth;
  const prefix = currentCycleKey(now, startDay);

  // Same historized-lookup pattern as incomeForMonth/toUSDForMonth, for the
  // budget-rule split — otherwise changing your budget rule today silently
  // rewrites which past months' rollover/savings-streak judged themselves
  // against, using a target they were never actually held to at the time.
  const budgetTargetPctForMonth = (ym: CycleKey) => budgetPctForMonth(data.budgetRuleHistory, ym, budgetTargetPct);

  const lbpRate = lbpRateOf(data);
  const toUSD = makeToUSDLive(data); // 9-N phase 2: any currency at today's rate (LBP exactly as before)

  // For judging a PAST month: use the income/LBP-rate/budget-rule that were
  // actually in effect that month, not whatever they are today. A raise, an
  // updated exchange rate (LBP is volatile enough that this happens often),
  // or a budget-rule change would otherwise silently rewrite what past
  // months looked like every time this recomputes. Falls back to the
  // current value for months before any history was recorded (accounts
  // predating this, or genuinely the first month), so this only improves
  // accuracy going forward, not retroactively.
  // Raw (unfloored) like the current-month income/incomeSafe split below —
  // display sites (e.g. sixMonthTrend) use this directly; only the one
  // division site (the savings-streak check) needs the floored version.
  const toUSDForMonth = makeToUSDForMonth(data);
  // Plan J (merged in session 23, bafa688): every transaction at the rate in effect on its own day, this cycle's included (2.4.90's
  // residual: a rate edit no longer re-prices what's already entered). Recurring items keep their cycle's rate.
  const toUSDOn = makeToUSDOn(data);
  // Base salary for that month plus any one-off INCOME transactions logged
  // in it (a gift, a reimbursement) -- both are real money that month, so
  // "effective income" for every downstream ratio/target/trend should
  // reflect both, not just the fixed Setup figure. No caller of
  // incomeForMonth wants the un-boosted salary alone, so this is folded in
  // at the source instead of threading a second figure through every site.
  // The period's rows by cycle (transactionsInCycle, isInCycle's rule), not date.startsWith(ym): `ym` is a CYCLE key,
  // and String.prototype.startsWith takes a plain string, so the brand does not stop a cycle key being used as a
  // calendar prefix. Identical at startDay 1; one period out at any other value.
  const incomeTxForMonth = (ym: CycleKey) => transactionsInCycle(data.transactions ?? [], ym, startDay)
    .filter((t) => t.bucket === "INCOME")
    .reduce((s, t) => s + toUSDOn(t.amount, t.currency, t.date), 0);
  const incomeForMonth = (ym: CycleKey) => incomeForCycle(data.incomeHistory, ym, data.income) + incomeTxForMonth(ym);
  const incomeForMonthSafe = (ym: CycleKey) => Math.max(incomeForMonth(ym), 1);

  const monthTx = transactionsInCycle(data.transactions ?? [], prefix, startDay);

  // Recurring contributions this month -- historized (Phase 2.5): a
  // grandfathered pre-cutover item still uses the old live-estimate
  // accrual; a confirm-on-due item contributes 0 here, because a confirmed
  // cycle is already a real transaction, already counted by monthTx below.
  const activeRecurring = (data.recurring ?? []);
  const recurNeeds   = activeRecurring.filter((r) => r.bucket === "NEEDS").reduce((s, r)   => s + toUSD(historizedRecurringContribution(r, prefix, now, startDay), r.currency), 0);
  const recurWants   = activeRecurring.filter((r) => r.bucket === "WANTS").reduce((s, r)   => s + toUSD(historizedRecurringContribution(r, prefix, now, startDay), r.currency), 0);
  const recurSavings = activeRecurring.filter((r) => r.bucket === "SAVINGS").reduce((s, r) => s + toUSD(historizedRecurringContribution(r, prefix, now, startDay), r.currency), 0);

  // Session 19: the shared spending rule (lib/spending.ts): a change-back nets against Wants; income, transfers and other reimbursements stay out.
  const monthSpent = spentByBucket(monthTx, (t) => toUSDOn(t.amount, t.currency, t.date));
  const needsSpend  = monthSpent.needs   + recurNeeds;
  const wantsSpend  = monthSpent.wants   + recurWants;
  const savingsContrib = monthSpent.savings + recurSavings;
  const totalSpend  = needsSpend + wantsSpend + savingsContrib;
  // One-off INCOME transactions this month (a gift, a reimbursement) — real
  // money on top of the fixed Setup salary, so it belongs in `income`
  // itself rather than a side figure only some callers remember to add.
  const incomeTx = monthTx.filter((t) => t.bucket === "INCOME").reduce((s, t) => s + toUSDOn(t.amount, t.currency, t.date), 0);
  // `income` stays the RAW stored value (+ any logged income transactions)
  // everywhere it's displayed or used as a multiplier (month.income,
  // netCashFlow, budget targets) so a fresh $0-income account reads as $0,
  // not a phantom $1. `incomeSafe` exists only to keep the ratio
  // calculations below from dividing by zero.
  const income      = data.income + incomeTx;
  const incomeSafe  = Math.max(income, 1); // guard div-by-zero (ratios only)
  const netCashFlow = income - totalSpend;
  const savingsRatePct = (savingsContrib / incomeSafe) * 100;

  // ── Health components ────────────────────────────────────────────
  const targetSavingsPct = budgetTargetPct.savings;
  const targetNeedsPct   = budgetTargetPct.needs / 100;
  // Saving counts toward the score only up to what income left after Needs and Wants; the rest went past the income.
  const savingCovered = Math.max(0, Math.min(savingsContrib, income - needsSpend - wantsSpend));
  const savingPastIncome = savingsContrib - savingCovered;
  const coveredSavingsPct = (savingCovered / incomeSafe) * 100;
  const savingsScore = targetSavingsPct > 0 ? Math.min(100, (coveredSavingsPct / targetSavingsPct) * 100) : 100;
  const needsPct = needsSpend / incomeSafe;
  const needsScore = needsPct <= targetNeedsPct ? 100 : Math.max(0, 100 - (needsPct - targetNeedsPct) * 400);

  // Uses the BUDGETED needs allocation (income × needs%), not this month's
  // partial actual spend — needsSpend only reflects however many days have
  // elapsed so far (understating a typical month early on, or overstating
  // it once a lump-sum recurring bill lands — the same "partial month"
  // issue fixed in budgetPace below), so "how many months does my
  // emergency fund cover" would otherwise shift day to day for reasons
  // that have nothing to do with the fund itself. Falls back to the old
  // logic only when there's no income yet to budget against.
  // The monthly income is Setup's: a bonus or a gift logged this cycle doesn't make essentials cost more
  // (docs/plans/four-from-the-audit.md, 3). With none in Setup, what was logged is all there is to go by.
  const efIncome = data.income > 0 ? data.income : income;
  const efMonthlyBase = efIncome > 0 ? efIncome * targetNeedsPct : needsSpend;
  const efTarget  = data.emergencyFundTargetMonths * efMonthlyBase;
  // Phase 2.6.3a: derived from emergencyFundOpeningBalance + every linked,
  // non-deleted transaction's efAmount, not read from the stored (and
  // previously directly-mutated) emergencyFundBalance field.
  const efBalance = derivedEfBalance(data);
  // 0 to 100: a balance below 0 reads, and scores, as an empty fund.
  const efPct     = efTarget > 0 ? Math.max(0, Math.min(100, (efBalance / efTarget) * 100)) : 0;
  const efScore   = efPct;

  // Phase 2.6.3a: each debt's balance is derived once here (openingBalance
  // minus every linked, non-deleted transaction), not read from the stored
  // `balance` field -- shared by every site below that needs a per-debt
  // balance, so it isn't recomputed once per site per debt.
  const debtBalances = new Map(data.debts.map((d) => [d.id, derivedDebtBalance(d, data.transactions, data)]));

  // Paid-off debts stay in the array for history -- their minPayment isn't
  // cleared, so summing over all debts unfiltered would keep counting a
  // payment obligation that no longer exists. A debt is "paid off" once its
  // derived balance reaches 0, not via a separate stored flag.
  // Converted per-debt before summing (Phase 1.4) -- debts can now be LBP,
  // and this feeds debtPressurePct, a ratio against USD income.
  const totalMinPayments = data.debts.filter((d) => (debtBalances.get(d.id) ?? 0) > 0).reduce((s, d) => s + toUSD(orZero(d.minPayment), d.currency), 0);
  const debtPressurePct  = totalMinPayments / incomeSafe;
  const debtScore = Math.max(0, 100 - debtPressurePct * 400);

  /**
   * Per-goal remaining/requirement, shared by the health-score average
   * below and the goals[] projection array further down -- previously two
   * independently-computed, structurally identical blocks (the code's own
   * comment already warned they could drift). Phase 1.4 sharpens that risk:
   * `req` (rem/ms) is in the goal's OWN currency, and needs opposite
   * treatment for two different consumers. `req` itself (native currency)
   * is what GoalsScreen seeds its "quick amount" contribution buttons
   * from -- converting it to USD would make an LBP goal's quick-add button
   * suggest a USD-scale number that then gets added UNconverted to an LBP
   * currentAmount. `reqUSD` is what pace/onTrack compare against
   * savingsContrib (a USD aggregate) -- using native `req` there instead
   * would be off by roughly the LBP rate. One function computing both,
   * called from both sites, is what makes them structurally incapable of
   * disagreeing -- not just tested to currently agree.
   */
  const goalRequirement = (g: LocalFinancials["goals"][number]) => {
    const rem = Math.max(0, orZero(g.targetAmount) - goalProgress(g, data));
    const rawMs = Math.round((new Date(g.targetDate).getTime() - now.getTime()) / (30.44 * 24 * 3600 * 1000));
    const ms = Math.max(1, rawMs); // safe denominator -- never displayed directly
    const req = rem / ms; // native currency -- GoalsScreen's quick-add seed
    const reqUSD = toUSD(req, g.currency); // for comparing against savingsContrib (USD)
    return { rem, rawMs, ms, req, reqUSD };
  };

  /**
   * 2.4.44, formula fix. The old per-goal pace compared EACH goal's own
   * requirement against the WHOLE Savings pool independently -- three
   * goals each individually affordable while their SUM exceeds what's
   * actually being saved, the same trap Projections' allocateGoalCapacity
   * (F3) was built to close. This closes it here too, but NOT by reusing
   * that engine: allocateGoalCapacity answers "if I dedicate $X, what
   * happens" for an amount and priority order the user chooses.
   * goalPace/goalScore answer "how did this month actually go" -- money
   * already spent, with no priority ever expressed. Ranking goals by
   * deadline and funding one ahead of another would assert an intention
   * that was never there; instead every still-open active goal shares ONE
   * aggregate coverage ratio (total real Savings / total required), so two
   * goals each 60% covered both read 60% -- honest, and never disguises a
   * shortfall as one goal "on pace" and another arbitrarily "behind."
   */
  // TODO 152, PR B (M3): a goal with its target or saved figure missing has no requirement and no pace.
  const activeGoalReqsUSD = data.goals
    .filter((g) => !g.pausedAt && !goalMissing(g))
    .reduce((s, g) => s + goalRequirement(g).reqUSD, 0);
  const goalCoverageRatio = activeGoalReqsUSD > 0 ? Math.min(1, savingsContrib / activeGoalReqsUSD) : 1;

  const goalPace = (g: LocalFinancials["goals"][number]) => {
    const { rem, rawMs, ms, req, reqUSD } = goalRequirement(g);
    const pace = rem <= 0 ? 1 : goalCoverageRatio;
    return { rem, rawMs, ms, req, reqUSD, pace };
  };

  // Paused goals stay in data.goals (and in the `goals` display array above)
  // for history, but are excluded here the same way paid-off debts are
  // excluded from totalMinPayments above -- an intentionally-stalled goal
  // shouldn't drag down the pace score of goals you're actively working.
  const goalScores = data.goals.filter((g) => !g.pausedAt && !goalMissing(g)).map((g) => goalPace(g).pace);
  const hasActiveGoals = goalScores.length > 0;
  // 2.4.49-adjacent (usability zero-state audit, 2026-08-31): with zero
  // active goals there is nothing to average, so avgGoalPace/goalScore used
  // to fall back to a hardcoded 0.5/50 -- a fabricated "average" standing in
  // for a real measurement, both on GoalsScreen's own card (fixed there,
  // see GoalsScreen.tsx) and here, silently baked into the headline health
  // score. A fabricated input is worse than a missing one: when there's
  // nothing to measure, goalScore doesn't exist and its 10% weight is
  // redistributed across the four sub-scores that ARE real, instead of
  // being spent on a constant.
  const avgGoalPace = hasActiveGoals ? goalScores.reduce((s, v) => s + v, 0) / goalScores.length : 0;
  const goalScore   = hasActiveGoals ? Math.min(100, avgGoalPace * 100) : 0;
  // Weights sum to 1 either way -- goals' 0.10 is dropped and the remaining
  // four scaled up by 1/0.90 so "no active goals" never caps the best
  // achievable score below 100.
  const W = hasActiveGoals
    ? { savings: 0.25, needs: 0.20, ef: 0.25, debt: 0.20, goals: 0.10 }
    : { savings: 0.25 / 0.90, needs: 0.20 / 0.90, ef: 0.25 / 0.90, debt: 0.20 / 0.90, goals: 0 };

  const totalScore = Math.round(
    savingsScore * W.savings + needsScore * W.needs + efScore * W.ef + debtScore * W.debt + goalScore * W.goals,
  );
  const grade =
    totalScore >= 80 ? t("Thriving")
    : totalScore >= 60 ? t("Building momentum")
    : totalScore >= 40 ? t("Gaining ground")
    : t("Starting strong");

  // ── Encouragements ───────────────────────────────────────────────
  const enc: string[] = [];
  if (data.income === 0) {
    enc.push(t("Set your monthly income in the panel. That one number unlocks everything else."));
  } else if (netCashFlow < -0.5) {
    // Spending and saving went past the income: no cheer about saving, and no first-entry prompt either.
    enc.push(t("Spending and saving went past your income {period}. What's left after spending is what can be saved.", { period }));
  } else if (targetSavingsPct > 0 && savingsRatePct >= targetSavingsPct) {
    enc.push(t("{percent} saved {period}: at or above your {target} target. Every extra dollar is compounding quietly in the background.", { period, percent: percent(savingsRatePct, 1), target: percent(targetSavingsPct) }));
  } else if (targetSavingsPct > 0 && savingsRatePct >= targetSavingsPct / 2) {
    enc.push(t("Saving {percent} {period}. You're {points} points from your {target} target, closer than you think.", { period, percent: percent(savingsRatePct, 1), points: fixed(targetSavingsPct - savingsRatePct, 1), target: percent(targetSavingsPct) }));
  } else if (savingsRatePct > 0) {
    enc.push(t("{percent} saved {period}. Small, but it's real. The habit matters more than the amount right now.", { period, percent: percent(savingsRatePct, 1) }));
  }
  if (efPct >= 100) {
    enc.push(t("Safety net fully funded. You've built the buffer that lets you take smart risks."));
  } else if (efPct >= 50) {
    enc.push(t("Safety net is {percent} built and past halfway. The hard part is behind you.", { percent: percent(Math.round(efPct)) }));
  } else if (efPct > 0) {
    enc.push(t("Safety net at {percent}. Even a partial buffer changes how you handle surprises.", { percent: percent(Math.round(efPct)) }));
  }
  if (data.debts.length === 0 && data.income > 0) {
    enc.push(t("Zero debts. Every dollar you earn goes to your future, not your past."));
  } else if (debtPressurePct > 0.25) {
    enc.push(t("Debt payments are {percent} of income, a priority worth attacking. Add extra payments in the debt section to see the timeline shrink.", { percent: percent(Math.round(debtPressurePct * 100)) }));
  }
  if (enc.length === 0) {
    enc.push(t("Log your first transaction below. The picture sharpens quickly once data starts flowing in."));
  }

  // ── Debt plan (real per-debt amortization, not an average-APR estimate) ──
  // Converted per-debt (Phase 1.4) -- feeds nwLiabilities and debt.totalBalance,
  // both USD-scale figures. Phase 2.6.3a: reads the derived balance, not d.balance.
  const totalDebtBalance = data.debts.reduce((s, d) => s + toUSD(debtBalances.get(d.id) ?? 0, d.currency), 0);
  let debtPlan = null;
  let debtComparison: DashboardPayload["debt"]["comparison"] = null;
  if (data.debts.length > 0 && totalDebtBalance > 0) {
    // A steady monthly figure: 30% of the budget's saving room (salary times the savings share), so the date
    // doesn't move as the period's money is spent.
    const extra = Math.max(0, data.income * (targetSavingsPct / 100) * 0.3);
    const monthlyPayment = totalMinPayments + extra;
    const debtInputs: DebtInput[] = toDebtInputs(data.debts, lbpRate, data.transactions, data);
    // TODO 152, PR B (M7): with every debt out of the plan, there's no plan (an empty one would read as debt-free today).
    if (debtInputs.length === 0) { /* no plan */ } else if (monthlyPayment > 0) {
      const chosen = simulateDebtPayoff(debtInputs, extra, "AVALANCHE", now);
      debtPlan = {
        feasible: chosen.feasible, months: chosen.months,
        debtFreeDateDisplay: chosen.debtFreeDate ? dateFmt(new Date(chosen.debtFreeDate)) : null,
        totalInterest: chosen.totalInterest,
        monthlyCommitment: Math.round(chosen.monthlyCommitment),
        ...(chosen.warning ? { warning: chosen.warning } : {}),
      };

      const snowball = simulateDebtPayoff(debtInputs, extra, "SNOWBALL", now);
      const avalanche = chosen;
      debtComparison = {
        snowball: { feasible: snowball.feasible, months: snowball.months, totalInterest: snowball.totalInterest, debtFreeDateDisplay: snowball.debtFreeDate ? dateFmt(new Date(snowball.debtFreeDate)) : null },
        avalanche: { feasible: avalanche.feasible, months: avalanche.months, totalInterest: avalanche.totalInterest, debtFreeDateDisplay: avalanche.debtFreeDate ? dateFmt(new Date(avalanche.debtFreeDate)) : null },
        avalancheSavesVsSnowball: Math.round((snowball.totalInterest - avalanche.totalInterest) * 100) / 100,
      };
    } else {
      debtPlan = { feasible: false, months: 0, debtFreeDateDisplay: null, totalInterest: 0, monthlyCommitment: 0, warning: t("Monthly income is fully consumed by needs and wants. Try trimming wants to free up cash for debt.") };
    }
  }

  // ── Goals ────────────────────────────────────────────────────────
  const goals = data.goals.map((g, i) => {
    // AUD-03 (external audit, 2026-08-28): targetDate ("YYYY-MM-DD") parses
    // as UTC midnight by spec, but dateFmt below formats with LOCAL
    // getters -- for a negative-UTC-offset user, UTC midnight of the target
    // date is still the previous calendar day locally, showing the date one
    // day early. parseLocalDate (localData.ts) fixes the same class of
    // mismatch elsewhere in this codebase already.
    const td = parseLocalDate(g.targetDate);
    // Same goalPace() the health-score average above already used for this
    // goal -- structurally the same numbers, not just independently
    // re-derived to (hopefully) match.
    const { rawMs, req, pace } = goalPace(g);
    const achievement = goalAchievement(g, ledger);
    const missing = goalMissing(g);
    return {
      id: i + 1, storedId: g.id, name: g.name, emoji: g.emoji || null, type: "SAVINGS",
      targetAmount: g.targetAmount, currentAmount: goalSavedMissing(g) ? null : goalProgress(g, data), currency: g.currency,
      paused: !!g.pausedAt, missing,
      achieved: achievement.achieved, achievedOn: achievement.on, achievedWhen: achievedWhenFrom(g, achievement),
      leftOut: goalSavedMissing(g) ? [] : goalEntriesLeftOut(g.id, input),
      // TODO 152, PR B (M3): a goal with a figure missing has no percent or pace; no screen shows this projection.
      projection: missing ? { pctComplete: 0, monthsRemaining: Math.max(0, rawMs), requiredMonthly: 0, paceRatio: 0, onTrack: false, targetDateDisplay: dateFmt(td) } : {
        // targetAmount of exactly 0 (e.g. a goal saved before an amount was
        // entered) would otherwise divide 0/0 into NaN — treat it as met.
        // Phase 2.8.3: 100 only when achieved, else at most 99 (goalPercent).
        pctComplete: goalPercent(goalProgress(g, data), orZero(g.targetAmount), achievement.achieved),
        // Raw (only floored at 0, not 1) — an overdue goal should read "0 mo
        // left", not the misleading "1 mo left" the div-by-zero-safe `ms`
        // above would otherwise leak into display.
        monthsRemaining: Math.max(0, rawMs),
        // Native currency, deliberately NOT converted -- see goalPace's own
        // comment. GoalsScreen seeds its quick-add contribution buttons
        // directly from this number, which must match the goal's own
        // currency, the same currency a contribution gets added to.
        requiredMonthly: Math.round(req),
        paceRatio: Math.round(pace * 100) / 100,
        onTrack: pace >= 0.9,
        targetDateDisplay: dateFmt(td),
      },
    };
  });

  // ── Balance reconciliation — "did I forget to log a payment?" ──────
  // Expected = starting balance minus every transaction on this payment
  // method since the starting date. Only sees the transaction ledger, so
  // debt payments and un-"extra"'d recurring charges aren't reflected —
  // a real gap, not a bug (see TrackedBalance's doc comment). Each
  // transaction converts at the LBP rate that was in effect *for its own
  // month*, not today's rate — otherwise updating the rate would silently
  // shift the expected balance for every LBP transaction ever logged.
  //
  // startingBalance/actualBalance are entered (and tb.currency-labeled) in
  // the balance's own native currency, which can be LBP — but `spent` above
  // is already normalized to USD, like every other cross-cutting total in
  // this function. Comparing a raw LBP starting balance against a USD spend
  // figure produced a nonsensical expected/discrepancy for LBP-tracked
  // balances, so convert starting/actual to USD too (at the rate in effect
  // for each one's own date) before doing any arithmetic on them.
  // Grouped by (paymentMethod, cardId) ONCE, not re-filtered from the full
  // transaction array once per tracked balance -- that was O(trackedBalances
  // x all-time-transactions), the one truly unbounded scan in this file
  // (grows forever with account age, unlike the fixed-iteration-count loops
  // elsewhere). Each balance's own lookup below only ever touches
  // transactions that could possibly apply to it.
  type Tx = (typeof data.transactions)[number];
  const txByPaymentKey = new Map<string, Tx[]>();
  for (const t of data.transactions) {
    const key = `${t.paymentMethod ?? ""}|${t.paymentMethod === "card" ? (t.cardId ?? "") : ""}`;
    const bucket = txByPaymentKey.get(key);
    if (bucket) bucket.push(t); else txByPaymentKey.set(key, [t]);
  }
  // TODO 152, PR B: a tracked balance with no starting figure is left out (its figure would be its spending alone); Balance
  // Check says so on its row.
  const balanceChecks: DashboardPayload["balanceChecks"] = data.trackedBalances.filter((tb) => !isMissing(tb.startingBalance)).map((tb) => {
    const key = `${tb.paymentMethod}|${tb.paymentMethod === "card" ? (tb.cardId ?? "") : ""}`;
    const relevantTx = (txByPaymentKey.get(key) ?? []).filter((t) => movesTrackedBalance(t, tb, data.trackedBalances)); // TODO 152, PR B3a: the one rule, on its group
    const expectedRaw = rawExpectedFromRelevantTx(tb, relevantTx, toUSDOn, creditsUSD(tb, data, toUSDOn, calendarDayOf(now)));
    const expected = roundMoney(expectedRaw);
    const actual = tb.actualBalance != null
      // CUR-04 (plan J): at the rate on the check's own day, which a later edit can't move; it was the cycle's.
      ? toUSDOn(tb.actualBalance, tb.currency, localDayOfInstant(tb.actualBalanceDate ?? tb.startingDate))
      : null;
    // A transaction logged AFTER the last actual check-in moves `expected`
    // forward without touching `actual` (a fixed snapshot from whenever the
    // user last confirmed it) -- comparing actual against today's live
    // `expected` would flag that as a "mismatch" purely because time (and
    // new, correctly-logged activity) has passed, not because anything is
    // actually wrong. Judge the discrepancy against what was expected AS OF
    // the check-in instead.
    //
    // That "as of" figure comes from tb.expectedAtCheckUSD, captured
    // directly at the moment of confirming (see updateActualBalance in
    // InputPanel.tsx and ImportStatement.tsx's commit), NOT reconstructed
    // here by filtering transactions before/after the check date. An
    // earlier version tried the date-filter approach and it's unreliable
    // by construction: actualBalanceDate is a full timestamp but a
    // transaction only stores a date (no time of day), so a same-day
    // transaction can't be reliably ordered before/after the exact moment
    // of the check either way.
    const expectedAsOfCheck = tb.expectedAtCheckUSD ?? expected;
    const changeSinceCheck = Math.round((expected - expectedAsOfCheck) * 100) / 100;
    return {
      id: tb.id, name: tb.name, currency: tb.currency, expected,
      nowNative: trackedBalanceNow(tb, rawExpectedNative(tb, relevantTx, data, calendarDayOf(now)), data).native,
      actual, actualDate: tb.actualBalanceDate ?? null,
      discrepancy: actual != null ? Math.round((actual - expectedAsOfCheck) * 100) / 100 : null,
      changeSinceCheck,
      acknowledged: acknowledgementFor(
        tb,
        actual != null ? Math.round((actual - expectedAsOfCheck) * 100) / 100 : null,
        data.periodCloses,
      ),
    };
  });

  // ── What isn't counted (TODO 152, PR B, M4) ──────────────────────
  // Ahead of net worth: N5's comparisons read it (PR B3a).
  const named = <R extends { name: string }>(rows: readonly R[], missing: (r: R) => boolean) => rows.filter(missing).map((r) => r.name);
  const assetMissing = (a: { value: number | null }) => isMissing(a.value);
  const balanceMissing = (b: { startingBalance: number | null }) => isMissing(b.startingBalance);
  // M7: out of the plan with no balance, or with a balance and its APR or minimum missing (a paid-off one isn't in any plan).
  const debtOutOfPlan = (d: StoredDebt) => debtBalanceMissing(d) || ((debtBalances.get(d.id) ?? 0) > 0 && debtTermsMissing(d));
  // PR B2: the entries left out. A payment counts against a debt whose balance is there (one whose balance is missing is named
  // itself); one with a safety-net share set is left out of the safety net too, and named as the safety net names it wherever
  // the two meet (the plan, net worth).
  const leftOut = entriesLeftOut(input); // input's ledger: `data`'s holds the counted rows only
  const plain = (t: StoredTransaction) => entryName(t, data.customCategories);
  const asShown = (t: StoredTransaction) => (shareWasSet(t) ? safetyNetName(t, data.customCategories) : plain(t));
  const counted = new Map(data.debts.filter((d) => !debtBalanceMissing(d)).map((d) => [d.id, d]));
  const onDebts = leftOut.filter((t) => t.debtId != null && counted.has(t.debtId));
  const onPlanDebts = onDebts.filter((t) => !debtOutOfPlan(counted.get(t.debtId!)!));
  const onNet = leftOut.filter(shareWasSet);
  const debtEntries: Record<string, string[]> = {};
  for (const t of onDebts) (debtEntries[t.debtId!] ??= []).push(plain(t));
  // PR B3a: an entry feeding a goal whose saved figure is there, and one moving a tracked balance with a starting figure (its
  // own rule, movesTrackedBalance); a goal or a balance whose own figure is missing is named itself (PR B). Where figures meet
  // (net worth, the plan) each entry is named once, as the safety net names it when it's one of its own too.
  const goalsCounted = new Set(data.goals.filter((g) => !goalSavedMissing(g)).map((g) => g.id));
  const onGoals = leftOut.filter((t) => t.goalId != null && goalsCounted.has(t.goalId));
  const balancesCounted = data.trackedBalances.filter((b) => !balanceMissing(b));
  const walletEntries: Record<string, string[]> = {};
  for (const b of balancesCounted) { const on = leftOut.filter((t) => movesTrackedBalance(t, b, data.trackedBalances)); if (on.length > 0) walletEntries[b.id] = on.map(plain); }
  const onWallets = leftOut.filter((t) => balancesCounted.some((b) => movesTrackedBalance(t, b, data.trackedBalances)));
  const eachOnce = (...lists: StoredTransaction[][]) => [...new Set(lists.flat())]; // first-seen order
  const netWorthEntries = eachOnce(onDebts, onNet, onGoals, onWallets).map(asShown);
  const notCounted: DashboardPayload["notCounted"] = {
    netWorth: [...named(data.assets, assetMissing), ...named(data.debts, debtBalanceMissing), ...named(data.goals, goalSavedMissing), ...named(data.trackedBalances, balanceMissing)],
    debts: [...named(data.debts, debtBalanceMissing), ...onDebts.map(plain)],
    debtPlan: [...named(data.debts, debtOutOfPlan), ...onPlanDebts.map(plain)],
    plan: [...named(data.debts, debtOutOfPlan), ...onPlanDebts.map(asShown), ...named(data.goals, goalMissing), ...eachOnce(onNet, onGoals).filter((t) => !onPlanDebts.includes(t)).map(asShown)],
    goals: [...named(data.goals, goalMissing), ...onGoals.map(plain)],
    recurring: named(data.recurring, (r) => isMissing(r.amount)),
    holdings: [...holdingsNotCounted(data), ...holdingsEntriesLeftOut(input)],
    debtEntries,
    safetyNet: onNet.map(asShown),
    netWorthEntries,
    walletEntries,
    // M1: any type, dated in this cycle; and in the six the cash-flow chart and Statistics cover.
    month: cyclesEntriesLeftOut(input, [currentCycle], startDay),
    sixMonths: cyclesEntriesLeftOut(input, Array.from({ length: 6 }, (_, i) => periodBefore(currentCycle, startDay, 5 - i)), startDay),
  };

  // ── Net worth ─────────────────────────────────────────────────────
  // Phase 2.6.3a: reuses the same derived efBalance computed above, not a
  // second direct read of data.emergencyFundBalance -- one number, not two
  // that happen to currently agree.
  // DI-06 (owner, session 30, DECISIONS_PENDING entry 2 (a)): tracked cash and
  // bank balances are in net worth, each at its current figure
  // (balanceChecks' nowNative, at today's rate). A pool below zero is owed,
  // so it counts under liabilities; the total is the same either way.
  // Net worth breakdown (owner, 2026-12-12): the two totals are the sums of the items the card lists under them
  // (netWorthBreakdown), so the list and the totals can't disagree. The items are the same figures as before.
  const nwBreakdown = netWorthBreakdown({ data, efBalance, debtBalance: (id) => debtBalances.get(id) ?? 0, tracked: balanceChecks });
  const nwAssets      = nwBreakdown.assetsUSD;
  const nwLiabilities = nwBreakdown.liabilitiesUSD;
  const nwTotal       = nwAssets - nwLiabilities;
  const cycleStart = cycleBounds(currentCycle, startDay).start;
  const nwRateChange = rateChangeSince(input, [
    ...nwBreakdown.assets.map((i) => ({ native: i.native, currency: i.currency, owed: false })),
    ...nwBreakdown.liabilities.map((i) => ({ native: i.native, currency: i.currency, owed: true })),
  ], `${cycleStart.getFullYear()}-${String(cycleStart.getMonth() + 1).padStart(2, "0")}-${String(cycleStart.getDate()).padStart(2, "0")}`);

  type NWColor = "jade" | "brass" | "coral" | "mute";
  // COPY-09 (session 22; approved and merged in session 23, b173718): the advice was fixed per tier and never read the data it
  // talks about ("Set a goal..." beside two goals; "shrinking each month" with no look at the
  // trend; "ahead of most people your age" with no age). Each line now reads what it claims,
  // or claims less.
  // N5 (TODO 152, PR B3a; owner, 2026-12-03): the base is the latest complete month before this one (a figure, no mark of
  // an entry left out). "last month" when it's the calendar month before this one; otherwise it's named ("in October",
  // "October 2025" in another year). C1: no comparison while this month's own figure leaves something out.
  const netWorthBase = comparisonBase(data, now, notCounted.netWorth.length > 0 || notCounted.netWorthEntries.length > 0);
  const nwBase = netWorthBase.incomplete ? null : netWorthBase.latest;
  const nwUpOnLastMonth = nwBase !== null && nwTotal > nwBase.value;
  const nwSince = nwBase === null || nwBase.ym === calendarKeyForDate(new Date(now.getFullYear(), now.getMonth() - 1, 1)) ? null : monthNamed(nwBase.ym, now);
  const hasActiveGoalsForAdvice = data.goals.some((g) => !g.pausedAt);
  // Sorted ascending by `max` (the upper bound each tier applies below);
  // the last row's `max` is Infinity so every net worth lands somewhere.
  // Item 4a (owner, session 25; plan "NET WORTH BANDS"): `max` is in MONTHS
  // of Setup's monthly income, not dollars, so the same tier means the same
  // thing at $800 a month and at $3,000. Thresholds approved by the owner.
  const NET_WORTH_TIERS: { max: number; tier: string; tierColor: NWColor; suggestions: string[] }[] = [
    {
      max: -6, tier: t("Heavy debt load"), tierColor: "coral",
      suggestions: [
        t("Target the highest-APR debt first: that's where interest is burning fastest."),
        t("Every dollar above the minimum payment is money that stops compounding against you."),
        t("Even a little extra each month cuts months off your payoff date. Run the numbers in Debts."), // item 4a (approved, session 26)
      ],
    },
    {
      max: -2, tier: t("Rebuilding"), tierColor: "coral",
      suggestions: [
        nwUpOnLastMonth ? (nwSince ? t("You're climbing: your net worth is higher than in {month}.", { month: nwSince }) : t("You're climbing: your net worth is higher than last month.")) : t("Every month you owe a little less brings zero closer."), // the owner's wording (session 23); N5 (B3a)
        t("A small side income for a few months, even a little each month, speeds this up."), // item 4a: the owner's words (session 26)
        t("Once you clear the debt, redirect that minimum payment into savings automatically."),
      ],
    },
    {
      max: -0.5, tier: t("Closing the gap"), tierColor: "brass",
      suggestions: [
        t("You're within reach of zero. A few focused months can get you there."),
        t("Direct any extra income straight at your smallest remaining debt to build momentum."),
        nwUpOnLastMonth ? (nwSince ? t("You've cut the deficit since {month}. This is the home stretch, not the starting line.", { month: nwSince }) : t("You've cut the deficit since last month. This is the home stretch, not the starting line.")) : t("This is the home stretch, not the starting line."), // N5 (B3a)
      ],
    },
    {
      max: 0, tier: t("Almost positive"), tierColor: "brass",
      suggestions: [
        t("You're close to zero: that milestone shifts your psychology entirely."),
        t("Focus on one debt at a time to cross into positive territory fast."),
        t("Celebrate each debt closed: that freed cash is your first wealth-building tool."),
      ],
    },
    {
      max: 1, tier: t("Breaking even"), tierColor: "brass",
      suggestions: [
        t("Your liabilities are covered. Now every dollar saved is pure net worth growth."),
        efBalance > 0 ? t("Keep growing your safety net: it's your first true asset.") : t("Start your safety net: it's your first true asset."),
        // Item 4a (approved, session 26): one month of income, not a fixed $5,000.
        hasActiveGoalsForAdvice ? t("Keep funding your goals; a month of income in savings changes how you handle surprises.") : t("Set a goal to save one month of income; that buffer changes how you handle surprises."),
      ],
    },
    {
      max: 6, tier: t("Foundation builder"), tierColor: "jade",
      suggestions: [
        t("You're past breaking even. Keep the momentum going."),
        t("Compound growth starts to matter here. Even modest returns make a difference at this size."), // item 4a (approved, session 26)
        t("Consider diversifying: savings, goals, and if applicable, low-risk investments."),
      ],
    },
    {
      max: 24, tier: t("Growing wealth"), tierColor: "jade",
      suggestions: [
        t("Significant position: you have real financial resilience now."),
        t("At this level, optimizing income is often more powerful than cutting expenses."),
        t("Consider whether your money is working as hard as you are."),
      ],
    },
    {
      max: Infinity, tier: t("Wealth building"), tierColor: "jade",
      suggestions: [
        t("Strong financial foundation. Protect it with diversification."),
        t("Focus shifts from accumulation to optimization and preservation."),
        t("Reinvesting returns rather than spending them is what separates this level from the next."),
      ],
    },
  ];
  // No income set: nothing to divide by, so no tier and no advice (ERR-06's
  // rule: no judgement without the input it needs). The figure still shows.
  const nwMonths = data.income > 0 ? nwTotal / data.income : null;
  const nwData = nwMonths === null
    ? { max: null, tier: null, tierColor: "mute" as NWColor, suggestions: [] as string[] }
    : NET_WORTH_TIERS.find((t) => nwMonths < t.max)!;

  // ── Six-month trend ───────────────────────────────────────────────
  const sixMonthTrend = Array.from({ length: 6 }, (_, i) => {
    // Walked by CYCLE KEY, not by stepping a Date anchored on the 1st.
    // `cycleKeyForDate(new Date(y, m, 1), 27)` returns the PREVIOUS cycle --
    // the 1st is before the payday -- so the day-1 anchor shifted this whole
    // chart back one period, and `year` being the calendar year while
    // `month` is cycle-derived shifted it a further twelve at a December
    // cycle. PR 2 follow-up: stepped with periodBefore, which passes over a
    // month a payday change skipped (day 0), so the chart never shows it.
    const mo = periodBefore(currentCycle, startDay, 5 - i);
    const [moY, moM] = mo.split("-").map(Number);
    const ymKey = moY * 100 + moM;
    const isCurrent = i === 5;
    const { start: cycStart, end: cycEnd } = cycleBounds(mo, startDay);
    const tx = transactionsInCycle(data.transactions, mo, startDay);
    // INCOME transactions aren't spend -- they're already folded into
    // moIncome below via incomeForMonth. Summing them here too would
    // inflate the spend line by exactly what should be inflating income.
    // TRANSFER (2.4.55) isn't spend either -- it's money moving between the
    // owner's own pools, and inflating this line by its (possibly negative,
    // for an incoming leg) amount would misrepresent both a transfer's
    // outgoing leg (real money, but not spend) and its incoming leg (a
    // negative amount, which would make the chart's own "spend" line
    // absurdly negative).
    // Session 19: the shared spending rule (lib/spending.ts): a change-back nets against Wants; income, transfers and other reimbursements stay out.
    const txSpend = totalSpent(tx, (t) => toUSDOn(t.amount, t.currency, t.date));
    // Recurring payments (rent, subscriptions, etc.) don't create a
    // transaction row each month, so counting only logged transactions
    // understated every month's real spend — evaluate each recurring
    // item as of that historical month, same as the current-month totals do.
    // For the CURRENT month specifically, evaluate as of `now` (today),
    // matching the top-of-function totalSpend calc — using day-1 here too
    // would disagree with month.totalSpend for any item that starts/ends
    // partway through the current month.
    const recurAsOf = (r: StoredRecurring) => isCurrent ? now : historizedRecurAsOf(r, cycStart, cycEnd);
    const recurSpend = activeRecurring.reduce((s, r) => s + toUSDForMonth(historizedRecurringContribution(r, mo, recurAsOf(r), startDay), r.currency, mo), 0);
    const sp = txSpend + recurSpend;
    // Savings-only slice of the same spend, for a real per-month savings
    // rate (savingsContrib / income) — kept separate from `spend`
    // (needs+wants+savings combined, used for the income-vs-spend cash-
    // flow chart) so Journey's savings-rate arc uses the exact same
    // formula as Overview/Budget's month.savingsRatePct instead of
    // approximating it via leftover cash flow, which disagreed once spend
    // was fully allocated across all three buckets.
    const txSavings = tx.filter((t) => t.bucket === "SAVINGS").reduce((s, t) => s + toUSDOn(t.amount, t.currency, t.date), 0);
    const recurSavings = activeRecurring.filter((r) => r.bucket === "SAVINGS").reduce((s, r) => s + toUSDForMonth(historizedRecurringContribution(r, mo, recurAsOf(r), startDay), r.currency, mo), 0);
    const savingsContrib = txSavings + recurSavings;
    // Raw (unfloored) income for display, same reasoning as the current-
    // month income/incomeSafe split — a genuinely $0 past month should
    // read as $0 on the chart, not a phantom $1 from the div-by-zero guard.
    const moIncome = isCurrent ? income : incomeForMonth(mo);
    return { ymKey, income: isCurrent ? income : (sp > 0 ? moIncome : 0), spend: sp, savingsContrib };
  });

  // ── Budget rollover — unspent (or overspent) carries into this month ──
  // Uses the income/LBP-rate/budget-rule that were actually in effect each
  // past month (via incomeForMonth/toUSDForMonth/budgetTargetPctForMonth)
  // rather than today's values — skips months with no real activity at all
  // (no logged transaction AND no active recurring item) so a blank month
  // before the account had any data doesn't distort the running total.
  // Computed before budget pace below so the pace warnings judge spend
  // against the same rollover-adjusted target the Budget screen displays,
  // instead of two different numbers.
  const budgetRollover = { needs: 0, wants: 0, savings: 0 };
  {
    const monthsBack = Math.min(11, month - 1); // back to January of this year, capped at 11
    for (let i = monthsBack; i >= 1; i--) {
      const ym = periodBefore(currentCycle, startDay, i);
      const { start: cycStart, end: cycEnd } = cycleBounds(ym, startDay);
      const tx = transactionsInCycle(data.transactions, ym, startDay);
      const spend = { needs: 0, wants: 0, savings: 0 };
      for (const t of tx) {
        // INCOME transactions already boosted moIncome via incomeForMonth
        // below — counting them here too (the old catch-all landed anything
        // that wasn't NEEDS/WANTS in "savings") would double-count them as
        // both extra income AND extra savings rollover. TRANSFER (2.4.55)
        // gets the same exclusion, for the same reason the catch-all is
        // dangerous: it isn't a savings contribution just because it isn't
        // NEEDS/WANTS, and its amount can be negative (an incoming leg),
        // which would otherwise corrupt spend.savings with a negative term.
        // Session 19: the shared spending rule (lib/spending.ts): a change-back nets against Wants; income, transfers and other reimbursements stay out.
        const e = spendingEffect(t);
        if (!e) continue;
        const amt = e.sign * toUSDOn(t.amount, t.currency, t.date);
        if (e.bucket === "NEEDS") spend.needs += amt;
        else if (e.bucket === "WANTS") spend.wants += amt;
        else spend.savings += amt;
      }
      // Recurring bills don't create a transaction row, so a past month's
      // real spend was understated (sometimes all the way to "skip this
      // month entirely" below) whenever nothing was also manually logged
      // that month — the same gap already handled for the *current*
      // month's needsSpend/wantsSpend/savingsContrib above.
      let recurActive = false;
      for (const r of activeRecurring) {
        const amt = toUSDForMonth(historizedRecurringContribution(r, ym, historizedRecurAsOf(r, cycStart, cycEnd), startDay), r.currency, ym);
        if (amt <= 0) continue;
        recurActive = true;
        if (r.bucket === "NEEDS") spend.needs += amt;
        else if (r.bucket === "WANTS") spend.wants += amt;
        else spend.savings += amt;
      }
      if (tx.length === 0 && !recurActive) continue;
      const moIncome = incomeForMonth(ym);
      const moTargetPct = budgetTargetPctForMonth(ym);
      const moTargetAmt = {
        needs:   moIncome * moTargetPct.needs   / 100,
        wants:   moIncome * moTargetPct.wants   / 100,
        savings: moIncome * moTargetPct.savings / 100,
      };
      budgetRollover.needs   += clampMonthlyRolloverDelta(moTargetAmt.needs   - spend.needs,   moTargetAmt.needs);
      budgetRollover.wants   += clampMonthlyRolloverDelta(moTargetAmt.wants   - spend.wants,   moTargetAmt.wants);
      budgetRollover.savings += clampMonthlyRolloverDelta(moTargetAmt.savings - spend.savings, moTargetAmt.savings);
    }
  }

  // ── Budget pace — proactive "on track to exceed" warnings ──────────
  // Phase 1: cycleProgress at startDay 1 returns exactly these two values.
  // Phase 2 is where they stop being day-of-calendar-month -- routed through
  // the primitive now so that change is a constant, not a rewrite here.
  const { daysInto: daysElapsed, daysInCycle: daysInMonth } = cycleProgress(now, startDay);
  const bucketSpend = { NEEDS: needsSpend, WANTS: wantsSpend, SAVINGS: savingsContrib };
  // Floored at 0 — a deficit rolling in from past months (or a 0%-allocated
  // bucket) should never push the *target itself* negative, which would
  // make "$0 spent" read as "over budget" and make every ratio nonsensical.
  const bucketTargetAmt = {
    NEEDS: Math.max(0, income * budgetTargetPct.needs / 100 + budgetRollover.needs),
    WANTS: Math.max(0, income * budgetTargetPct.wants / 100 + budgetRollover.wants),
    SAVINGS: Math.max(0, income * budgetTargetPct.savings / 100 + budgetRollover.savings),
  };
  // Projecting a full month's spend from only the first handful of days
  // grossly overreacts to ordinary lumpy spending (one grocery run, one
  // subscription renewal) — real report: $276 of Wants logged by day 8
  // read as "you'll exceed it by ~$610", a bigger overage than a bucket
  // that had already spent 90% of its budget, purely because day 8 of 31
  // is a 3.9x extrapolation multiplier on whatever happened to land early.
  // 10 days (roughly a third of a month) keeps that multiplier under 3.1x
  // and gives spending a few more data points to average out before a
  // specific dollar claim is made. Below this threshold, flag it lightly
  // without a specific dollar claim instead.
  const MIN_DAYS_FOR_PROJECTION = 10;
  // A bill is paid once, not a little every day, so only day-to-day spending
  // is spread over the cycle (docs/plans/bills-not-daily.md). Bills are added
  // at what they cost: the ones paid (as entries, or as recurNeeds/recurWants/
  // recurSavings, already each item's full monthly amount) and this cycle's
  // still due, and so are the debt minimums still due (docs/plans/debts-in-forecast.md).
  // Paying one early leaves the forecast as it was. A bill left from an earlier
  // cycle stays out: it has its own overdue alert. Savings are the same, all of
  // them: each is made once (docs/plans/savings-counted-once.md).
  const bucketRecur = { NEEDS: recurNeeds, WANTS: recurWants, SAVINGS: recurSavings };
  const billsPaid = spentByBucket(monthTx.filter(billPayments(data, calendarDayOf(now))), (t) => toUSDOn(t.amount, t.currency, t.date));
  // A bill counted in bucketRecur this cycle isn't due as well.
  const accrued = new Set(activeRecurring.filter((r) => historizedRecurringContribution(r, prefix, now, startDay) > 0).map((r) => r.id));
  const billsDue = { NEEDS: 0, WANTS: 0, SAVINGS: 0 };
  for (const b of billsThisCycle(data, now)) {
    if (!b.earlier && !accrued.has(b.id)) billsDue[b.bucket] += b.amountUSD;
  }
  const debtsDue = { NEEDS: 0, WANTS: 0, SAVINGS: 0 };
  for (const d of debtPaymentsDue(data, now)) {
    if (d.bucket) debtsDue[d.bucket] += d.amountUSD;
  }
  const budgetPace: DashboardPayload["budgetPace"] = (["NEEDS", "WANTS", "SAVINGS"] as const)
    .filter((b) => bucketTargetAmt[b] > 0)
    .map((b) => {
      const spend = bucketSpend[b];
      const target = bucketTargetAmt[b];
      const recurContrib = bucketRecur[b];
      const paid = b === "NEEDS" ? billsPaid.needs : b === "WANTS" ? billsPaid.wants : spend - recurContrib;
      const due = billsDue[b] + debtsDue[b];
      const dayToDay = ((spend - recurContrib - paid) / daysElapsed) * daysInMonth;
      const projectedSpend = dayToDay + recurContrib + paid + due;
      const pctOfMonthElapsed = Math.round((daysElapsed / daysInMonth) * 100);
      const pctOfBudgetUsed = Math.round((spend / target) * 100);
      const projectedPct = Math.round((projectedSpend / target) * 100);
      const reliableProjection = daysElapsed >= MIN_DAYS_FOR_PROJECTION;

      if (b === "SAVINGS") {
        // Savings is a floor, not a ceiling — clearing it early is good news.
        const status = pctOfBudgetUsed >= 100 ? "ok" : "watch";
        const message = pctOfBudgetUsed >= 100
          ? t("Savings target already met {period}.", { period })
          : Math.round(due) > 0
          ? t("{percent} of {period}'s savings target met so far, and {projected} with the {amount} of savings still due.", { percent: percent(pctOfBudgetUsed), period, projected: percent(projectedPct), amount: written(`$${Math.round(due)}`) })
          : t("{percent} of {period}'s savings target met so far.", { percent: percent(pctOfBudgetUsed), period });
        return { bucket: b, label: bucketName(b), pctOfMonthElapsed, pctOfBudgetUsed, projectedPct, status, message };
      }

      let status: "ok" | "watch" | "over" = "ok";
      let message: string;
      const overBy = Math.round(projectedSpend - target);
      const dueWords = stillDueWords(billsDue[b], debtsDue[b]);
      if (spend >= target) {
        status = "over";
        message = t("{bucket} budget is already used up, with {percent} of {period} left.", { bucket: bucketName(b), percent: percent(Math.max(0, 100 - pctOfMonthElapsed)), period: thePeriod(noun) });
      } else if (reliableProjection && overBy >= 1) {
        status = "watch";
        // Was `it's only the ${ordinal(daysElapsed)}` -- an ordinal reads as a
        // calendar date, and under a payday cycle day 10 is the 6th of the
        // following month. The number was true of the cycle and false of the
        // sentence it sat in.
        const values = { percent: percent(pctOfBudgetUsed), bucket: bucketName(b), amount: written(`$${overBy}`) };
        message = dueWords
          ? tn(daysElapsed, "{percent} of {bucket} budget spent and you're only {n} day in. At this rate, with {due}, you'll exceed it by ~{amount}.", "{percent} of {bucket} budget spent and you're only {n} days in. At this rate, with {due}, you'll exceed it by ~{amount}.", { ...values, due: dueWords })
          : tn(daysElapsed, "{percent} of {bucket} budget spent and you're only {n} day in. At this rate, you'll exceed it by ~{amount}.", "{percent} of {bucket} budget spent and you're only {n} days in. At this rate, you'll exceed it by ~{amount}.", values);
      } else if (!reliableProjection && dueWords && spend + due >= target) {
        status = "watch";
        message = t("{percent} of {bucket} budget spent, and the {due} would use up the rest.", { percent: percent(pctOfBudgetUsed), bucket: bucketName(b), due: dueWords });
      } else if (!reliableProjection && dayToDay >= target) {
        status = "watch";
        message = t("{percent} of {bucket} budget spent already, this early in {period}. Worth keeping an eye on.", { percent: percent(pctOfBudgetUsed), bucket: bucketName(b), period: thePeriod(noun) });
      } else {
        message = t("{bucket} spending is on pace ({used} used, {elapsed} of {period} elapsed).", { bucket: bucketName(b), used: percent(pctOfBudgetUsed), elapsed: percent(pctOfMonthElapsed), period: thePeriod(noun) });
      }
      return { bucket: b, label: bucketName(b), pctOfMonthElapsed, pctOfBudgetUsed, projectedPct, status, message };
    });

  // ── Streaks ─────────────────────────────────────────────────────────
  let savingsStreak = 0;
  // Gated on targetSavingsPct alone, not today's income — each month below
  // already resolves its OWN historical income via incomeForMonthSafe, so a
  // real past streak shouldn't vanish just because CURRENT income happens
  // to be $0 (e.g. between jobs, or not yet re-entered after a reset).
  if (targetSavingsPct > 0) {
    for (let i = 1; i <= 12; i++) {
      const ym = periodBefore(currentCycle, startDay, i);
      const { start: cycStart, end: cycEnd } = cycleBounds(ym, startDay);
      const tx = transactionsInCycle(data.transactions, ym, startDay);
      let monthSavings = tx.filter((t) => t.bucket === "SAVINGS").reduce((s, t) => s + toUSDOn(t.amount, t.currency, t.date), 0);
      // Recurring bills don't create a transaction row, so a past month's
      // real savings contribution was understated (sometimes all the way to
      // "treat this as a blank month and end the streak" below) whenever
      // nothing was also manually logged that month — the same gap already
      // fixed in budgetRollover above.
      let recurActive = false;
      for (const r of activeRecurring) {
        if (r.bucket !== "SAVINGS") continue;
        const amt = toUSDForMonth(historizedRecurringContribution(r, ym, historizedRecurAsOf(r, cycStart, cycEnd), startDay), r.currency, ym);
        if (amt <= 0) continue;
        recurActive = true;
        monthSavings += amt;
      }
      if (tx.length === 0 && !recurActive) break;
      // Uses the budget-rule split that was actually in effect that month,
      // not today's — otherwise changing rules retroactively rewrites which
      // past months count toward the streak.
      const moTargetPct = budgetTargetPctForMonth(ym).savings;
      if ((monthSavings / incomeForMonthSafe(ym)) * 100 >= moTargetPct) savingsStreak++;
      else break;
    }
  }
  const streaks: DashboardPayload["streaks"] = [];
  if (savingsStreak >= 2) {
    streaks.push({
      key: "savings-streak", label: t("Savings streak"), count: savingsStreak,
      message: noun === "month"
        ? tn(savingsStreak, "🔥 {n} month in a row hitting your savings target.", "🔥 {n} months in a row hitting your savings target.")
        : tn(savingsStreak, "🔥 {n} cycle in a row hitting your savings target.", "🔥 {n} cycles in a row hitting your savings target."),
    });
  }

  // ── Upcoming renewals ────────────────────────────────────────────────
  const RENEWAL_WINDOW_DAYS = 7;
  // Today as a calendar day (session 4): the recurring engine takes days,
  // not instants. todayMidnight is that day's UTC midnight -- the basis
  // occurrences are built on -- so dueInDays is a whole number of days in
  // every zone. (Anchoring it to LOCAL midnight, as this once did, skewed
  // dueInDays by the UTC offset.)
  const today = calendarDayOf(now);
  const todayMidnight = dayStart(today);
  const upcomingRenewals: DashboardPayload["upcomingRenewals"] = data.recurring
    .map((r) => {
      const target = nextConfirmTarget(r, data.transactions, data, today);
      if (!target) return null; // nothing left to confirm -- exhausted or not yet started
      const dueInDays = Math.round((target.dueDate.getTime() - todayMidnight.getTime()) / (24 * 3600 * 1000));
      // Overdue never ages out of visibility -- only a plain (not yet due)
      // upcoming cycle is subject to the 7-day window.
      if (target.overdueCount === 0 && dueInDays > RENEWAL_WINDOW_DAYS) return null;
      const amount = recurringAmountDue(r, data.transactions, data); // the last payment of a capped bill can be smaller
      if (isMissing(amount)) return null; // TODO 152 (nextConfirmTarget gives none: here for the type)
      return { id: r.id, name: r.name, emoji: r.emoji, amount, currency: r.currency, dueDate: target.dueDate.toISOString().slice(0, 10), dueInDays, overdueCount: target.overdueCount };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => a.dueInDays - b.dueInDays); // overdue items have negative dueInDays -- sort first for free, most-overdue first

  // ── Net worth trend — today's value merged into the persisted history ──
  // (Persisting the snapshot back into storage happens in the caller —
  // this function stays pure/side-effect-free.)
  // netWorthHistory is the one CALENDAR-keyed series (2.4.87) -- point-in-time
  // snapshots, not as-of values. Different constructor on purpose; the two
  // key spaces do not mix, and the compiler now enforces that.
  const currentYm: CalendarKey = calendarKeyForDate(now);
  // TODO 152, PR B (M5): while a figure net worth counts is missing, this month has no figure (a gap), as it's stored.
  const netWorthTrend = [...storedMonths(data).filter((h) => h.ym !== currentYm), ...(notCounted.netWorth.length > 0 ? [] : [{ ym: currentYm, value: Math.round(nwTotal), ...(notCounted.netWorthEntries.length > 0 ? { leftOut: notCounted.netWorthEntries } : {}) }])]
    .sort((a, b) => a.ym.localeCompare(b.ym))
    .slice(-12);

  // ── Alerts ──────────────────────────────────────────────────────
  // Every signal here was already computed above for its own card
  // (budgetPace, emergencyFund, debt plan, upcomingRenewals, balanceChecks)
  // -- this just prioritizes the ones worth surfacing together, instead of
  // leaving them scattered across screens the user has to go check one by one.
  const alerts: DashboardPayload["alerts"] = [];
  for (const bp of budgetPace) {
    // SAVINGS never reaches "over" (it's a floor, not a ceiling -- see its
    // own branch above) and is "watch" for most of the month by design,
    // simply meaning "target not fully met yet" -- alerting on that would
    // fire constantly for nearly every user, nearly every day, for a
    // status that isn't actually urgent the way overspending NEEDS/WANTS is.
    if (bp.bucket === "SAVINGS") continue;
    if (bp.status === "over") {
      alerts.push({ id: `budget-${bp.bucket}`, severity: "critical", message: t("{bucket} is over budget {period}", { bucket: bp.label, period }), screen: "budget" });
    } else if (bp.status === "watch") {
      alerts.push({ id: `budget-${bp.bucket}`, severity: "warning", message: t("{bucket} is on pace to go over budget", { bucket: bp.label }), screen: "budget" });
    }
  }
  if (efTarget > 0 && efPct < 50) {
    alerts.push({ id: "ef-underfunded", severity: efPct < 25 ? "critical" : "warning", message: t("Safety net is only {percent} funded", { percent: percent(Math.round(efPct)) }), screen: "setup" });
  }
  if (debtPlan?.warning) {
    alerts.push({ id: "debt-infeasible", severity: "critical", message: debtPlan.warning, screen: "debts" });
  }
  for (const r of upcomingRenewals) {
    if (r.overdueCount > 0) {
      const message = tn(r.overdueCount, "{name} is overdue", "{name} is {n} payments overdue", { name: r.name });
      alerts.push({ id: `renewal-${r.id}`, severity: "critical", message, screen: "overview" });
    } else if (r.dueInDays === 0) {
      alerts.push({ id: `renewal-${r.id}`, severity: "critical", message: t("{name} is due today", { name: r.name }), screen: "overview" });
    } else if (r.dueInDays <= 3) {
      alerts.push({ id: `renewal-${r.id}`, severity: "warning", message: tn(r.dueInDays, "{name} is due in {n} day", "{name} is due in {n} days", { name: r.name }), screen: "overview" });
    }
  }
  // Rate staleness. Mirrors the indicator on CurrencyScreen exactly -- same
  // threshold, same "never edited means nothing to call stale" rule -- and
  // exists because rate editing moved off Setup: without it the warning
  // would only be visible on the screen a user opens when they are already
  // thinking about the rate, which is when it is least likely to be stale.
  // Phase 3 commit 1: rateAge says how old the rate is and when that is stale,
  // the same function the indicator reads (calendar days, COPY-08; never
  // edited is null, so nothing fires).
  const rateAgeNow = rateAge(data.lbpRateUpdatedAt, now);
  if (rateAgeNow?.level === "stale") {
    alerts.push({ id: "rate-stale", severity: "warning", message: staleRate("LBP", rateAgeNow.ageDays), screen: "currency" });
  }
  // Rate reminders (owner, 24 Dec 2026; docs/plans/rate-reminders.md): each added currency gets the lira's warning.
  for (const code of ledgerCodes(data)) {
    if (code === "USD" || code === "LBP") continue;
    const age = rateAge(data.rates?.[code]?.updatedAt, now);
    if (age?.level === "stale") alerts.push({ id: `rate-stale-${code}`, severity: "warning", message: staleRate(code, age.ageDays), screen: "currency" });
  }
  // Dollar share (owner, 24 Dec 2026; docs/plans/dollar-share.md): less than half of what you own in dollars.
  if (nwBreakdown.assetsUSD > 0 && nwBreakdown.assets.some((i) => i.currency !== "USD" && !i.noRate)) {
    const inDollars = nwBreakdown.assets.filter((i) => i.currency === "USD").reduce((s, i) => s + i.usd, 0);
    const pct = Math.round((inDollars / nwBreakdown.assetsUSD) * 100);
    if (inDollars / nwBreakdown.assetsUSD < 0.5) alerts.push({ id: "dollar-share", severity: "warning", message: t("Only {percent} of what you own is in dollars", { percent: percent(pct) }), screen: "currency" });
  }
  // Cash below zero (docs/plans/cash-recount.md): Net worth asks for a recount, and so does this. One line for a balance.
  const belowZero = new Set(nwBreakdown.recount.map((i) => i.id));
  for (const i of nwBreakdown.recount) {
    alerts.push({ id: `below-zero-${i.id}`, severity: "warning", message: t("{name} is below zero, so it's worth a recount", { name: i.name }), screen: "balancecheck" });
  }
  for (const bc of balanceChecks) {
    if (belowZero.has(bc.id)) continue;
    // Matches the same "meaningful" threshold as a rounding/timing blip vs
    // a real mismatch worth flagging -- $5 is small enough to catch a real
    // missed transaction, large enough to ignore currency-conversion noise.
    // Period close Phase 2: an acknowledged gap is explained, so it stops
    // interrupting on Overview. Reads the SAME derived value the badge does;
    // neither surface recomputes it.
    if (bc.acknowledged == null && bc.discrepancy != null && Math.abs(bc.discrepancy) >= 5) {
      alerts.push({ id: `balance-${bc.id}`, severity: "warning", message: t("{name} doesn't match what you logged", { name: bc.name }), screen: "balancecheck" });
    }
  }
  // Critical first, otherwise keep each category's own natural order
  // (budget -> EF -> debt -> renewals -> balance checks) rather than
  // re-sorting warnings arbitrarily.
  alerts.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "critical" ? -1 : 1));

  const savedOf = { percent: percent(coveredSavingsPct, 1), target: percent(targetSavingsPct), amount: dollars(Math.round(savingPastIncome)) };
  const savedDetail = savingPastIncome >= 0.5
    ? t("{percent} of income saved (target {target} of income); {amount} of saving went past your income", savedOf)
    : t("{percent} of income saved (target {target} of income)", savedOf);

  return {
    user: { name: data.userName || t("You"), currency: "USD", payoffStrategy: "AVALANCHE" },
    period: { year: cycleYear, month },
    periodLabel: cycleLabel(currentCycle, startDay),
    // An entry whose amount is missing is still an entry (the lists show it); measured below counts only what's counted.
    hasLoggedTransactions: activeTransactions(input.transactions ?? []).length > 0,
    health: {
      score: totalScore, grade,
      measured: income > 0 && (data.transactions ?? []).length > 0,
      components: [
        // 2.4.54: this target is the plain budget-rule percentage, NOT the
        // same basis as the Budget panel's dollar target (effectiveBudgetTargets,
        // which is rollover-adjusted and floored at 0) -- the two can
        // legitimately disagree (100/100 here, $0 there), and previously said
        // nothing to indicate they're different numbers.
        { key: "savings", label: t("Savings against target"), score: Math.round(savingsScore), weight: Math.round(W.savings * 100), detail: savedDetail },
        { key: "needs",   label: t("Needs discipline"), score: Math.round(needsScore), weight: Math.round(W.needs * 100), detail: t("Essentials take {percent} of income (target ≤{target})", { percent: percent(Math.round(needsPct * 100)), target: percent(budgetTargetPct.needs) }) },
        { key: "ef",      label: t("Safety net"), score: Math.round(efScore), weight: Math.round(W.ef * 100), detail: t("Safety net {percent} funded", { percent: percent(Math.round(efPct)) }) },
        { key: "debt",    label: t("Debt pressure"), score: Math.round(debtScore), weight: Math.round(W.debt * 100), detail: t("Debt payments are {percent} of income", { percent: percent(Math.round(debtPressurePct * 100)) }) },
        // 2.4.44: closed. The old copy ("Average pace across N active
        // goals") read as if each goal earned its own credit -- fixed
        // first as a copy change, then (see goalPace/goalRequirement above)
        // as the formula itself: goalPace now shares one aggregate
        // coverage ratio across every active goal instead of comparing
        // each against the WHOLE Savings pool independently. "Shared
        // across" is no longer just honest about the input; it's what the
        // math actually does.
        // 2.4.49-adjacent: weight is 0, not 10, when there are no active
        // goals -- score 0 paired with weight 10 would read as "failing,"
        // when the truth is "not measured" (see the totalScore comment
        // above for the full reasoning).
        { key: "goals",   label: t("Goal momentum"), score: Math.round(goalScore), weight: Math.round(W.goals * 100), detail: hasActiveGoals ? tn(goalScores.length, "Paced against your total Savings, shared across {n} active goal", "Paced against your total Savings, shared across {n} active goals") : t("No active goals yet — not counted toward your score") },
      ],
    },
    encouragements: enc,
    streaks,
    month: { income, needsSpend, wantsSpend, savingsContrib, totalSpend, netCashFlow, savingsRatePct },
    emergencyFund: {
      targetMonths: data.emergencyFundTargetMonths,
      targetAmount: Math.round(efTarget),
      balance: efBalance,
      coverageMonths: efMonthlyBase > 0 ? Math.round((efBalance / efMonthlyBase) * 10) / 10 : 0,
      pctFunded: Math.round(efPct),
      remaining: Math.max(0, Math.round(efTarget - efBalance)),
    },
    notCounted,
    netWorthBase,
    debt: { totalBalance: totalDebtBalance, count: data.debts.filter((d) => (debtBalances.get(d.id) ?? 0) > 0).length, plan: debtPlan, comparison: debtComparison },
    goals,
    sixMonthTrend,
    netWorthTrend,
    upcomingRenewals,
    balanceChecks,
    alerts,
    budgetPace,
    budgetRollover,
    effectiveBudgetTargets: { needs: bucketTargetAmt.NEEDS, wants: bucketTargetAmt.WANTS, savings: bucketTargetAmt.SAVINGS },
    netWorth: { assets: Math.round(nwAssets), liabilities: Math.round(nwLiabilities), total: Math.round(nwTotal), ...nwData, breakdown: { assets: nwBreakdown.assets, liabilities: nwBreakdown.liabilities, recount: nwBreakdown.recount, keptUnsaid: nwBreakdown.keptUnsaid, keptShort: nwBreakdown.keptShort }, rateChange: nwRateChange },
    anchor: now,
    budgetRule: ruleKey,
    budgetTargetPct,
    budgetTargets: {
      needs:   income * (budgetTargetPct.needs   / 100),
      wants:   income * (budgetTargetPct.wants   / 100),
      savings: income * (budgetTargetPct.savings / 100),
    },
  };
}

const staleRate = (code: string, days: number) => tn(days, "{code} rate hasn't been updated in {n} day", "{code} rate hasn't been updated in {n} days", { code });

/** "$200 of bills and $300 of debt payments still due"; null when there's nothing to name. */
function stillDueWords(bills: number, debts: number): string | null {
  const values = { bills: written(`$${Math.round(bills)}`), debts: written(`$${Math.round(debts)}`) };
  if (Math.round(bills) > 0 && Math.round(debts) > 0) return t("{bills} of bills and {debts} of debt payments still due", values);
  if (Math.round(bills) > 0) return t("{bills} of bills still due", values);
  return Math.round(debts) > 0 ? t("{debts} of debt payments still due", values) : null;
}

/**
 * How a single bucket's actual-vs-target should read for display -- shared
 * by BudgetScreen.tsx and FinancialDashboard.tsx's BucketRow, both of which
 * used to compute "over"/"headroom" locally and neither of which carried
 * budgetPace's own two carve-outs above (inside computeDashboard): a target
 * rolled to $0 (or below) by rollover math is "zeroed", not a real ceiling
 * to compare against (matches budgetPace's own `bucketTargetAmt[b] > 0`
 * exclusion); and SAVINGS is a floor, not a ceiling -- clearing it is "met",
 * never "over", no matter by how much (matches budgetPace's own SAVINGS
 * branch). NEEDS/WANTS keep the display sites' own existing strict
 * `actual > target` boundary for "over" -- deliberately NOT budgetPace's
 * own `>=`; unifying that boundary too was never asked for and isn't part
 * of this fix.
 */
export function bucketDisplayState(
  bucket: "NEEDS" | "WANTS" | "SAVINGS", target: number, actual: number,
):
  | { kind: "zeroed" }
  | { kind: "met" }
  | { kind: "under"; headroom: number }
  | { kind: "over"; over: number } {
  if (target <= 0) return { kind: "zeroed" };
  if (bucket === "SAVINGS") {
    return actual >= target ? { kind: "met" } : { kind: "under", headroom: target - actual };
  }
  return actual > target ? { kind: "over", over: actual - target } : { kind: "under", headroom: target - actual };
}

/**
 * Balance Check's "Mismatch" badge is driven by `discrepancy` -- a frozen
 * snapshot from the moment of the last check-in that never changes
 * afterward. `changeSinceCheck` is live and drifts as new transactions are
 * logged, but right at the instant a reanchor completes (before any new
 * activity), changeSinceCheck is numerically IDENTICAL to discrepancy --
 * both are measuring the same reanchor jump from two different reference
 * points (see reanchorTrackedBalance in localData.ts: startingBalance
 * resets to actual, so the live `expected` and the frozen `expectedAsOfCheck`
 * start out equal). Displaying that restated number as "$X added/spent
 * since that check-in" reads as new information explaining the mismatch,
 * when it's circular -- the same figure under a different name.
 *
 * This isolates the real, ledger-only activity since the check-in
 * (netActivitySinceCheck = changeSinceCheck - discrepancy, which is exactly
 * 0 the instant a reanchor completes) and derives how much of the original
 * gap that real activity has offset (residual) -- clamped so it can shrink
 * toward zero as offsetting activity accrues, but never overshoots past
 * zero, and never grows beyond the original discrepancy even if activity
 * keeps compounding in the same direction. That compounding is real,
 * ledger-visible spending/income, not a bigger version of the original
 * mystery -- conflating the two would just relocate the same
 * self-contradiction the caller exists to remove.
 *
 * `explainedByActivity` narrowing toward true is a live re-estimate, not
 * confirmation the original gap's cause was found -- `discrepancy` can be a
 * forgotten cash withdrawal or a data-entry error that a coincidentally
 * offsetting paycheck happens to numerically mask. Callers should word this
 * as "would currently look resolved," not "was explained."
 */
export function balanceCheckReconciliation(
  discrepancy: number, changeSinceCheck: number,
): { sameSign: boolean; explainedByActivity: boolean; residual: number; netActivitySinceCheck: number } {
  const sign = Math.sign(discrepancy);
  const sameSign = Math.sign(changeSinceCheck) === sign;
  const residual = Math.round((sameSign ? sign * Math.min(Math.abs(changeSinceCheck), Math.abs(discrepancy)) : 0) * 100) / 100;
  const explainedByActivity = Math.abs(residual) < Math.abs(discrepancy);
  const netActivitySinceCheck = Math.round((changeSinceCheck - discrepancy) * 100) / 100;
  return { sameSign, explainedByActivity, residual, netActivitySinceCheck };
}

/**
 * Bounds a single past month's contribution to the running `budgetRollover`
 * accumulator to [-monthlyTargetAmt, +monthlyTargetAmt] -- a month can never
 * bank a credit or accrue a deficit larger than exactly one month's worth of
 * its own target. Without this, a single extreme month (a huge one-off
 * expense, or any real activity against a $0-target month) swings the
 * running total by the full, uncapped amount, and that swing persists
 * undamped for every later month -- concretely, a $0-target month (no
 * income recorded, or 0% allocated to that bucket) with real spend against
 * it used to drive the accumulator negative by the full spent amount,
 * eventually crushing a later month's target to $0 and making a normal
 * contribution read as "over" it.
 *
 * This bounds a single month's swing only -- it is not a decay or a reset.
 * A genuine multi-month pattern of modest deltas (each individually within
 * its own month's bound) still compounds additively across months exactly
 * as before.
 *
 * `monthlyTargetAmt` is assumed non-negative (an income * pct / 100
 * figure) -- callers never pass a negative target.
 */
export function clampMonthlyRolloverDelta(delta: number, monthlyTargetAmt: number): number {
  const clamped = Math.max(-monthlyTargetAmt, Math.min(monthlyTargetAmt, delta));
  return clamped === 0 ? 0 : clamped; // normalizes -0 (clamping a negative delta against a $0 target) to +0
}
