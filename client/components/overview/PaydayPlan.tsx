"use client";

// Payday plan (owner, 22 Dec 2026: "Build Payday plan"; plan docs/plans/payday-plan.md). A card on Home for the
// first days of each pay cycle: where the salary goes. "Got it" hides it for the cycle, on this device. Every sentence
// here is a draft for the owner's word.
import { useEffect, useState } from "react";
import type { LocalFinancials } from "../../lib/localData";
import { makeToUSDLive, paydayOf, lbpRateOf } from "../../lib/localData";
import type { DashboardPayload } from "../../lib/computeDashboard";
import { currentCycleKey, cycleBounds } from "../../lib/period";
import { paydayPlan } from "../../lib/paydayPlan";
import { billsBeforePayday, overdueBillsNote } from "../../lib/billsBeforePayday";
import { debtPaymentsDue } from "../../lib/debtPaymentsDue";
import { calendarDayOf } from "../../lib/calendarDay";
import { exchangePlan, exchangeLine } from "../../lib/paydayExchange";
import { followedPlan } from "../../lib/yearPlanFollowed";
import { potName } from "../../lib/yearPlanWords";
import { useTheme } from "../../contexts/ThemeContext";
import { SERIF, money } from "../screens/shared";
import { listedWithMore } from "../../lib/phrases";
import { t, tn } from "../../lib/words";

export const PAYDAY_PLAN_KEY = "essa_payday_plan_hidden";
const DAY_MS = 86_400_000;
const localISO = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

export default function PaydayPlanCard({ data, financials }: { data: DashboardPayload; financials: LocalFinancials }) {
  const T = useTheme();
  const payday = paydayOf(financials);
  const key = currentCycleKey(data.anchor, payday);
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    let h: string | null = null;
    try { h = localStorage.getItem(PAYDAY_PLAN_KEY); } catch { /* blocked: shown */ }
    setHidden(h === key);
  }, [key]);

  const { start, end } = cycleBounds(key, payday);
  const today = midnight(data.anchor);
  const dayOfCycle = Math.round((today.getTime() - midnight(start).getTime()) / DAY_MS);
  const daysLeft = Math.round((midnight(end).getTime() - today.getTime()) / DAY_MS);
  const toUSD = makeToUSDLive(financials);
  const endISO = localISO(end);
  const todayDay = calendarDayOf(data.anchor);
  const bills = billsBeforePayday(financials, todayDay, endISO);
  const overdueNote = overdueBillsNote(bills.filter((b) => b.dueDate < todayDay).length);
  const savingsBills = new Set((financials.recurring ?? []).filter((r) => r.bucket === "SAVINGS").map((r) => r.id));
  // With a year plan, its pay and what it still puts away; without one, the Budget's target (docs/plans/year-plan.md, part 7).
  const followed = followedPlan(financials, data);
  const p = paydayPlan({
    income: followed?.pay ?? data.month.income,
    spentSoFar: data.month.needsSpend + data.month.wantsSpend,
    savingsTarget: followed?.savingsTarget ?? Math.max(0, data.budgetTargets.savings),
    savedSoFar: data.month.savingsContrib,
    // Every bill before payday, not Renewing soon's 7 days (docs/plans/bills-before-payday.md).
    bills: bills.map((r) => ({ id: r.id, name: r.name, amountUSD: toUSD(r.amount, r.currency), dueDate: r.dueDate, saves: savingsBills.has(r.id), overdue: r.dueDate < todayDay })),
    debts: debtPaymentsDue(financials, data.anchor),
    dayOfCycle,
    daysLeft,
  });
  if (!p.show || hidden) return null;
  // Payday exchange plan (docs/plans/payday-exchange.md): dollars to change for the lira bills, less the lira cash held.
  const liraCash = new Set((financials.trackedBalances ?? []).filter((b) => b.paymentMethod === "cash" && b.currency === "LBP").map((b) => b.id));
  const lbpRate = lbpRateOf(financials);
  const exchange = exchangePlan({
    liraBills: bills.filter((b) => b.currency === "LBP").map((b) => b.amount),
    liraOnHand: data.balanceChecks.filter((b) => liraCash.has(b.id) && b.nowNative > 0).reduce((s, b) => s + b.nowNative, 0),
    rate: lbpRate,
  });

  function gotIt() {
    try { localStorage.setItem(PAYDAY_PLAN_KEY, key); } catch { /* blocked: it shows again next time */ }
    setHidden(true);
  }

  const row = (label: string, value: string, sub?: string) => (
    <div className="flex items-baseline justify-between gap-3 py-1.5" style={{ borderTop: `1px solid ${T.line}` }}>
      <span className="text-sm" style={{ color: T.mute }}>{label}{sub && <span className="block text-xs">{sub}</span>}</span>
      <span className="text-sm tabular-nums" style={{ color: T.text }}>{value}</span>
    </div>
  );
  const billNames = listedWithMore(p.billsNamed.map((b) =>
    b.times <= 1 ? b.name
      : b.overdue ? tn(b.times, "{name} ({n} time, {overdue} overdue)", "{name} ({n} times, {overdue} overdue)", { name: b.name, overdue: b.overdue })
        : tn(b.times, "{name} ({n} time)", "{name} ({n} times)", { name: b.name })), p.billsMore);

  const pots = new Map(followed?.plan.pots.map((x) => [x.key, potName(x)]));
  const toPut = followed?.plan.now.toPut.map((x) => pots.get(x.key)!) ?? [];
  const potNames = listedWithMore(toPut.slice(0, 3), Math.max(0, toPut.length - 3));

  return (
    <section aria-label={t("Payday plan")} className="rounded-2xl px-5 py-4" style={{ background: T.panel, border: `1px solid ${T.jade}` }}>
      <p className="text-[10px] uppercase tracking-widest" style={{ color: T.mute }}>{t("Payday plan")}</p>
      {p.perDay !== null ? (
        <p className="text-xl mt-1 tabular-nums" style={{ ...SERIF, color: T.jade }}>{t("{amount} a day to spend", { amount: money(p.perDay) })}</p>
      ) : (
        <p className="text-xl mt-1 tabular-nums" style={{ ...SERIF, color: T.coral }}>{p.short > 0 ? t("Your plan is {amount} short this cycle.", { amount: money(p.short) }) : t("Nothing left to spend this cycle.")}</p>
      )}
      <div className="mt-3">
        {row(t("Salary"), money(p.income))}
        {p.spentSoFar > 0 && row(t("Spent so far"), money(-p.spentSoFar))}
        {p.savedSoFar > 0 && row(t("Saved so far"), money(-p.savedSoFar))}
        {row(t("Bills still due"), money(-p.billsStillDue), p.billsNamed.length ? billNames : undefined)}
        {p.debtsStillDue > 0 && row(t("Debt payments still due"), money(-p.debtsStillDue), listedWithMore(p.debtsNamed, p.debtsMore))}
        {row(t("Still to save"), money(-p.stillToSave), potNames || undefined)}
        {row(t("Left to spend"), money(p.leftToSpend))}
      </div>
      {overdueNote && <p className="text-xs mt-3" style={{ color: T.mute }}>{overdueNote}</p>}
      {exchange && <p className="text-xs mt-3" style={{ color: T.mute }}>{exchangeLine(exchange, lbpRate)}</p>}
      <button onClick={gotIt} className="mt-3 text-xs px-3 py-1.5 rounded-lg" style={{ border: `1px solid ${T.line}`, color: T.mute }}>{t("Got it")}</button>
    </section>
  );
}
