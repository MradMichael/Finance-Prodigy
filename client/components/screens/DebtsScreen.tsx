"use client";

import type { LocalFinancials } from "../../lib/localData";
import { fmtDate, makeToUSDLive, derivedDebtBalance, debtPayoff } from "../../lib/localData";
import type { computeDashboard } from "../../lib/computeDashboard";
import { useTheme } from "../../contexts/ThemeContext";
import { SERIF, NUMS, money, fmtCur } from "./shared";
import { amountMissing, orZero } from "../../lib/amount";
import { missingEdit, debtBalanceMissing, debtTermsMissing } from "../../lib/missing";
import { MissingRowLine, NotCountedLine } from "../MissingLines";
import { t, tn } from "../../lib/words";
import { tx } from "../words";
import { percent } from "../../lib/figures";

export default function DebtsScreen({ financials, dashData, onEdit, onPay }: { financials: LocalFinancials; dashData: ReturnType<typeof computeDashboard>; onEdit: (id: string) => void; onPay: (id: string) => void }) {
  const T = useTheme();
  // Phase 2.6.3a: each debt's balance is derived once here (openingBalance
  // minus every linked, non-deleted transaction), not read from the stored
  // `balance` field -- same computation computeDashboard.ts does for the
  // health score and payoff plan, so this screen's own numbers can't
  // disagree with those.
  const debtBalances = new Map(financials.debts.map((d) => [d.id, derivedDebtBalance(d, financials.transactions, financials)]));
  // Paid-off debts stay in the array for history -- their minPayment is
  // never cleared, so summing over every debt unfiltered keeps counting a
  // payment obligation that no longer exists, and never triggers the
  // debt-free state once the last active debt is paid. A debt is "paid off"
  // once its derived balance reaches 0, not via a separate stored flag (and,
  // since DI-01, session 30, every row below reads it the same way: debtPayoff).
  const activeDebts = financials.debts.filter((d) => (debtBalances.get(d.id) ?? 0) > 0);
  // Summed across debts that may carry different currencies -- USD is the
  // only sensible display for a combined figure (same reasoning as every
  // other cross-record aggregation in Phase 1.4).
  const toUSDLive = makeToUSDLive(financials); // 9-N phase 2: each debt's own currency, at today's rate
  const totalBal  = activeDebts.reduce((s, d) => s + toUSDLive(debtBalances.get(d.id) ?? 0, d.currency), 0);
  const totalMin  = activeDebts.reduce((s, d) => s + toUSDLive(orZero(d.minPayment), d.currency), 0);
  const plan      = dashData.debt.plan;
  // TODO 152, PR B: a debt whose balance is missing is in no total and never paid off, so the screen never says debt-free
  // while one is there; the line under the total names it, and the one under the debt-free date names what the plan leaves out.
  const { debts: notInTotal, debtPlan: notInPlan } = dashData.notCounted;
  const planOnly = notInPlan.filter((n) => !notInTotal.includes(n));

  return (
    <main className="min-h-screen px-4 py-8 md:px-10" style={{ background: T.ink }}>
      <div className="max-w-3xl mx-auto space-y-6">
        <div>
          <p className="text-[10px] uppercase tracking-widest" style={{ color: T.mute }}>ESSA</p>
          <h1 className="text-3xl mt-1" style={SERIF}>{t("Debts")}</h1>
        </div>

        {activeDebts.length === 0 && notInTotal.length > 0 && <NotCountedLine names={notInTotal} className="text-sm" />}
        {activeDebts.length === 0 && notInTotal.length === 0 && (
          <div className="text-center py-20">
            {financials.debts.length > 0 ? (
              // Genuinely earned -- every debt below was paid down to $0,
              // not just never entered (see the "never had any" branch).
              <>
                <p className="text-3xl mb-3" style={SERIF}>{t("Debt-free. 🏁")}</p>
                <p className="text-sm" style={{ color: T.mute }}>{t("Every dollar you earn works for your future.")}</p>
              </>
            ) : (
              <>
                <p className="text-3xl mb-3" style={SERIF}>{t("No debts on record.")}</p>
                <p className="text-sm" style={{ color: T.mute }}>{t("Add one in My Finances if you're tracking a loan, credit card, or anything else you owe.")}</p>
              </>
            )}
          </div>
        )}
        {activeDebts.length > 0 && (
          <>
            {/* Summary cards */}
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl px-4 py-4" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
                <p className="text-[10px] uppercase tracking-widest mb-2" style={{ color: T.mute }}>{t("Total balance")}</p>
                <p className="text-2xl font-medium tabular-nums" style={{ ...SERIF, color: T.coral }}>{money(totalBal)}</p>
              </div>
              <div className="rounded-2xl px-4 py-4" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
                <p className="text-[10px] uppercase tracking-widest mb-2" style={{ color: T.mute }}>{t("Min. payments / mo")}</p>
                <p className="text-2xl font-medium tabular-nums" style={{ ...SERIF, color: T.text }}>{money(totalMin)}</p>
              </div>
            </div>
            <NotCountedLine names={notInTotal} className="text-xs -mt-3" />

            {/* Debt-free date banner */}
            {plan?.feasible && plan.debtFreeDateDisplay && (
              <div className="rounded-2xl p-5" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
                <p className="text-xs uppercase tracking-widest mb-2" style={{ color: T.mute }}>{t("Debt-free date")}</p>
                <p className="text-5xl" style={{ ...SERIF, ...NUMS, color: T.brass }}>{plan.debtFreeDateDisplay}</p>
                <div className="flex flex-wrap gap-x-5 text-xs mt-3" style={{ color: T.mute }}>
                  <span>{tn(plan.months, "{n} months to go", "{n} months to go")}</span>
                  <span>{tx("at {amount}", { amount: <span style={{ color: T.text }}>{t("{amount}/mo", { amount: money(plan.monthlyCommitment) })}</span> })}</span>
                  <span>{tx("lifetime interest {amount}", { amount: <span style={{ color: T.coral }}>{money(plan.totalInterest)}</span> })}</span>
                </div>
                <NotCountedLine names={planOnly} />
              </div>
            )}

            {/* Snowball vs Avalanche comparison */}
            {dashData.debt.comparison && (
              <div className="rounded-2xl p-5" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
                <p className="text-xs uppercase tracking-widest mb-4" style={{ color: T.mute }}>{t("Snowball vs. Avalanche")}</p>
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl p-4" style={{ background: T.panelSoft, border: `1px solid ${T.line}` }}>
                    <p className="text-[10px] uppercase tracking-widest mb-1" style={{ color: T.mute }}>{t("Snowball")}</p>
                    <p className="text-[10px] mb-3" style={{ color: T.mute }}>{t("Smallest balance first")}</p>
                    <p className="text-lg font-semibold tabular-nums" style={{ ...SERIF, color: T.text }}>{tn(dashData.debt.comparison.snowball.months, "{n} mo", "{n} mo")}</p>
                    <p className="text-xs mt-1" style={{ color: T.coral }}>{t("{amount} interest", { amount: money(dashData.debt.comparison.snowball.totalInterest) })}</p>
                  </div>
                  <div className="rounded-xl p-4" style={{ background: T.panelSoft, border: `1px solid ${T.jade}50` }}>
                    <p className="text-[10px] uppercase tracking-widest mb-1" style={{ color: T.jade }}>{t("Avalanche")}</p>
                    <p className="text-[10px] mb-3" style={{ color: T.mute }}>{t("Highest APR first")}</p>
                    <p className="text-lg font-semibold tabular-nums" style={{ ...SERIF, color: T.text }}>{tn(dashData.debt.comparison.avalanche.months, "{n} mo", "{n} mo")}</p>
                    <p className="text-xs mt-1" style={{ color: T.coral }}>{t("{amount} interest", { amount: money(dashData.debt.comparison.avalanche.totalInterest) })}</p>
                  </div>
                </div>
                {dashData.debt.comparison.avalancheSavesVsSnowball > 0 && (
                  <p className="text-xs mt-4" style={{ color: T.jade }}>
                    {t("Avalanche saves {amount} in interest over Snowball on this debt load. The tradeoff is fewer quick wins along the way.", { amount: money(dashData.debt.comparison.avalancheSavesVsSnowball) })}
                  </p>
                )}
              </div>
            )}
          </>
        )}

        {/* Individual debts -- shown whenever any debt exists, even if all
            are paid off (activeDebts.length === 0 above), so payoff history
            doesn't disappear the moment the last active debt is cleared. */}
        {financials.debts.length > 0 && (
          <div className="space-y-3">
            {financials.debts.map((d) => {
                const balanceMissing = debtBalanceMissing(d);
                const balance = balanceMissing ? null : (debtBalances.get(d.id) ?? 0); // TODO 152, PR B: never shown as $0
                const monthlyInt = d.apr === null || balance === null ? null : (d.apr / 100 / 12) * balance; // TODO 152: none from a missing APR or balance
                const payoff = debtPayoff(d, financials.transactions, financials); // DI-01 (session 30): from the balance, not a stored flag
                return (
                  <div key={d.id} className="rounded-2xl p-5 group" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
                    {/* TODO 161 (owner, 2026-12-07): no opacity on a paid-off debt (its muted lines fell under 4.5:1); it looks done
                        through its "Paid off" chip and muted text at full strength. */}
                    <div className="flex justify-between items-start gap-2 mb-3">
                      <p className="font-medium flex items-center gap-1.5 min-w-0" style={{ color: payoff.paidOff ? T.mute : T.text }}>
                        <span className="truncate">{d.name}</span>
                        {payoff.paidOff && (
                          <span className="flex-shrink-0 text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded-full" style={{ background: T.jade + "22", color: T.jade }}>{t("Paid off")}</span>
                        )}
                        <button
                          onClick={() => onEdit(d.id)}
                          aria-label={t("Edit debt")}
                          className="flex-shrink-0 text-[10px] px-1.5 py-0.5 rounded transition-all glyph-hover"
                          style={{ color: T.mute, border: `1px solid ${T.brass}40` }}
                        >✎</button>
                        {!payoff.paidOff && !balanceMissing && (
                          <button
                            onClick={() => onPay(d.id)}
                            aria-label={t("Record a payment")}
                            className="flex-shrink-0 text-[10px] px-1.5 py-0.5 rounded transition-all"
                            style={{ color: T.jade, border: `1px solid ${T.jade}40` }}
                          >{t("pay")}</button>
                        )}
                      </p>
                      <p className="text-xl font-semibold tabular-nums flex-shrink-0" style={{ ...SERIF, color: payoff.paidOff ? T.jade : T.coral }}>{fmtCur(balance, d.currency)}</p>
                    </div>
                    <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs" style={{ color: T.mute }}>
                      <span>{tx("APR {rate}", { rate: <span style={{ color: payoff.paidOff ? T.mute : T.text }}>{d.apr === null ? amountMissing() : percent(d.apr)}</span> })}</span>
                      <span>{tx("Min payment {amount}", { amount: <span style={{ color: payoff.paidOff ? T.mute : T.text }}>{t("{amount}/mo", { amount: fmtCur(d.minPayment, d.currency) })}</span> })}</span>
                      <span>{tx("Monthly interest {amount}", { amount: <span style={{ color: payoff.paidOff ? T.mute : T.coral }}>{fmtCur(monthlyInt, d.currency)}</span> })}</span>
                      {payoff.on && <span style={{ color: T.jade }}>{t("Paid {date}", { date: fmtDate(payoff.on) })}</span>}
                    </div>
                    {(balanceMissing || debtTermsMissing(d)) && <MissingRowLine text={missingEdit()} className="text-xs mt-2" />}
                    {/* PR B2: the payments left out of this debt's balance. */}
                    <NotCountedLine names={dashData.notCounted.debtEntries[d.id] ?? []} className="text-xs mt-2" />
                  </div>
                );
              })}
          </div>
        )}
      </div>
    </main>
  );
}
