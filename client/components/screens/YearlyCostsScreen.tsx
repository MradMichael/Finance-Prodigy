"use client";

// Yearly costs set aside (owner, 21 Dec 2026: "Build everything till the end"; plan docs/plans/yearly-set-aside.md).
// Bills that come every few months or once a year, spread into a monthly amount. The one write is the goal the person
// asks for, built like Wishlist's "Save toward this". Every sentence here is a draft for the owner's word.
import type { LocalFinancials } from "../../lib/localData";
import { FREQ_LABELS, buildNewGoal, edited, lbpRateOf } from "../../lib/localData";
import { yearlyCosts, type YearlyCostRow } from "../../lib/yearlyCosts";
import { useTheme } from "../../contexts/ThemeContext";
import { SERIF, money, fmtCur } from "./shared";
import { PrimaryBtn } from "../form/Primitives";
import { NotCountedLine } from "../MissingLines";
import { t, tn } from "../../lib/words";

const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

export default function YearlyCostsScreen({ financials, onChange }: { financials: LocalFinancials; onChange: (f: LocalFinancials) => void }) {
  const T = useTheme();
  const { rows, monthlyTotal, notCounted } = yearlyCosts(financials, new Date());

  function saveAsGoal(row: YearlyCostRow) {
    const goal = buildNewGoal({
      name: row.name, emoji: row.emoji, targetAmount: row.amount, openingAmount: 0,
      currency: row.currency, targetDate: row.nextDue,
    }, lbpRateOf(financials));
    onChange({ ...financials, goals: [...financials.goals, edited(goal)] });
  }

  return (
    <main className="min-h-screen px-4 py-8 md:px-10" style={{ background: T.ink }}>
      <div className="max-w-3xl mx-auto space-y-6">

        <div>
          <p className="text-[10px] uppercase tracking-widest" style={{ color: T.mute }}>ESSA</p>
          <h1 className="text-3xl mt-1" style={SERIF}>{t("Yearly costs")}</h1>
          <p className="text-sm mt-2" style={{ color: T.mute }}>{t("Bills that come every few months or once a year, spread over the months between them.")}</p>
        </div>

        {rows.length > 0 && (
          <div className="rounded-2xl px-5 py-4" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
            <p className="text-[10px] uppercase tracking-widest" style={{ color: T.mute }}>{t("Put aside each month")}</p>
            <p className="text-2xl font-medium tabular-nums mt-0.5" style={{ ...SERIF, color: T.text }}>{money(monthlyTotal)}</p>
            <p className="text-xs mt-1" style={{ color: T.mute }}>{t("Set this much aside each month and none of these bills lands on one cycle.")}</p>
            <NotCountedLine names={notCounted} />
          </div>
        )}
        {rows.length === 0 && <NotCountedLine names={notCounted} className="text-sm" />}

        {rows.length === 0 ? (
          <div className="text-center py-16">
            <p className="text-sm" style={{ color: T.mute }}>{t("No bills that come every few months or once a year yet.")}</p>
            <p className="text-xs mt-2" style={{ color: T.mute }}>{t("Add one in Recurring as Every 2 months, Quarterly, Every 6 months or Yearly.")}</p>
          </div>
        ) : (
          <ul aria-label={t("Yearly costs")} className="space-y-2.5">
            {rows.map((r) => (
              <li key={r.id} aria-label={r.name} className="rounded-2xl px-4 py-3.5 space-y-2" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm" style={{ color: T.text }}>{r.emoji} {r.name}</p>
                    <p className="text-xs mt-1" style={{ color: T.mute }}>
                      {FREQ_LABELS[r.frequency]} · {tn(r.monthsLeft, "due {date}, in {n} month", "due {date}, in {n} months", { date: dmy(r.nextDue) })}
                    </p>
                  </div>
                  <p className="text-sm tabular-nums text-end" style={{ color: T.text }}>
                    {fmtCur(r.amount, r.currency)}
                    {r.currency !== "USD" && <span className="block text-xs" style={{ color: T.mute }}>{money(r.amountUSD)}</span>}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <p style={{ color: T.mute }}>{t("Spread out")}<span className="block text-sm tabular-nums" style={{ color: T.text }}>{t("{amount} a month", { amount: money(r.spreadOut) })}</span></p>
                  <p style={{ color: T.mute }}>{t("To be ready on time")}<span className="block text-sm tabular-nums" style={{ color: T.text }}>{t("{amount} a month", { amount: money(r.readyPerMonth) })}</span></p>
                </div>
                {r.goal ? (
                  <div>
                    <div className="h-1.5 rounded-full overflow-hidden" style={{ background: T.panelSoft }} role="progressbar" aria-label={t("{name} saved", { name: r.name })} aria-valuenow={r.goal.pct} aria-valuemin={0} aria-valuemax={100}>
                      <div className="h-full" style={{ width: `${r.goal.pct}%`, background: T.jade }} />
                    </div>
                    <p className="text-xs mt-1 tabular-nums" style={{ color: T.mute }}>{t("Saved {saved} of {amount} in its goal", { saved: money(r.goal.savedUSD), amount: money(r.amountUSD) })}</p>
                  </div>
                ) : (
                  <PrimaryBtn onClick={() => saveAsGoal(r)} color={T.brass}>{t("Save for it as a goal")}</PrimaryBtn>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}
