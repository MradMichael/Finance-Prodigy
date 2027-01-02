"use client";

// Year plan (owner, 2 Jan 2027: "Build the new page"; plan docs/plans/year-plan.md). The next 12 pay cycles: what comes in,
// what's spoken for, and the order the rest goes in. Every sentence here is a draft for the owner's word.
import { useMemo, useState } from "react";
import { fmtDate, roundMoney, type LocalFinancials } from "../../lib/localData";
import type { DashboardPayload } from "../../lib/computeDashboard";
import { suggestedLiving, yearPlan, yearPlanPatch, type YearPlan, type YearPlanCycle, type YearPlanPot, type YearPlanSettings } from "../../lib/yearPlan";
import { cycleName, endingLine, leftOutLines, livingLine, movedLine, potLate, potName, potWhen, yearHeadline } from "../../lib/yearPlanWords";
import { keepPlan, movedSince, tidied } from "../../lib/yearPlanEdit";
import { parseAmount } from "../../lib/amount";
import { calendarDayOf } from "../../lib/calendarDay";
import { useTheme } from "../../contexts/ThemeContext";
import { SERIF, fmtCur, money } from "./shared";
import { YearPlanWhatIf } from "./YearPlanWhatIf";
import { YearPlanEditor, type YearPlanDraft } from "./YearPlanEditor";
import { t } from "../../lib/words";

export default function YearPlanScreen({ financials, dashData, onChange }: { financials: LocalFinancials; dashData: DashboardPayload; onChange: (f: LocalFinancials) => void }) {
  const T = useTheme();
  const suggested = useMemo(() => suggestedLiving(financials, dashData), [financials, dashData]);
  const [draft, setDraft] = useState<YearPlanDraft | null>(null);
  const settings = useMemo<YearPlanSettings>(
    () => (draft ? settingsOf(draft) : financials.yearPlan ?? { living: suggested.amount, order: [] }),
    [financials.yearPlan, suggested, draft],
  );
  const plan = useMemo(() => yearPlan(financials, dashData, settings), [financials, dashData, settings]);
  const budgetSavings = roundMoney(Math.max(0, dashData.budgetTargets.savings));
  const noPay = plan.cycles.every((c) => c.pay === 0);
  const headline = yearHeadline(financials, plan);
  const kept = draft ? undefined : financials.yearPlan?.kept;
  const otherCurrencies = plan.pots.some((p) => p.currency !== "USD") || financials.recurring.some((r) => r.currency !== "USD");

  return (
    <main className="min-h-screen px-4 py-8 md:px-10" style={{ background: T.ink }}>
      <div className="max-w-3xl mx-auto space-y-6">

        <div>
          <p className="text-[10px] uppercase tracking-widest" style={{ color: T.mute }}>ESSA</p>
          <h1 className="text-3xl mt-1" style={SERIF}>{t("Year plan")}</h1>
          <p className="text-sm mt-2" style={{ color: T.mute }}>{t("The next 12 pay cycles, with your bills, your living money and your savings in one place.")}</p>
        </div>

        {draft ? (
          <YearPlanEditor
            financials={financials} plan={plan} draft={draft} suggested={suggested.amount} onDraft={setDraft} onCancel={() => setDraft(null)}
            onSave={() => { onChange({ ...financials, ...yearPlanPatch(financials, tidied(settingsOf(draft), plan.cycles[0].key)) }); setDraft(null); }}
            onRemove={financials.yearPlan ? () => { onChange({ ...financials, ...yearPlanPatch(financials, undefined) }); setDraft(null); } : undefined}
          />
        ) : (
          <div>
            {!financials.yearPlan && !noPay && (
              <div className="text-sm mb-2" style={{ color: T.mute }}>
                <p>{t("This is ESSA's suggestion. Change it to make it your plan.")}</p>
                <p className="text-xs mt-1">{t("Once you save or keep it, Payday plan, Day by day and Can I afford it? follow it.")}</p>
              </div>
            )}
            <button
              type="button" className="text-sm px-4 py-2 rounded-xl" style={{ border: `1px solid ${T.brass}`, color: T.brass }}
              onClick={() => setDraft({ living: String(settings.living), settings })}
            >{t("Change the plan")}</button>
          </div>
        )}

        {noPay ? (
          <p className="text-sm" style={{ color: T.mute }}>{t("Set your monthly income in Setup to see your year here, or press Change the plan and type the pay you expect.")}</p>
        ) : (
          <>
            <section aria-label={headline.title} className="rounded-2xl px-5 py-4" style={{ background: T.panel, border: `1px solid ${plan.addsUp ? T.jade : T.brass}` }}>
              <p className="text-xl" style={{ ...SERIF, color: plan.addsUp ? T.jade : T.brass }}>{headline.title}</p>
              {headline.lines.map((line) => <p key={line} className="text-sm mt-1" style={{ color: T.mute }}>{line}</p>)}
              {!draft && (
                <div className="mt-3 pt-3 space-y-2" style={{ borderTop: `1px solid ${T.line}` }}>
                  {kept ? <Since financials={financials} plan={plan} kept={kept} /> : <p className="text-xs" style={{ color: T.mute }}>{t("Keep this plan, and the page tells you later if a goal or a debt moves.")}</p>}
                  <button
                    type="button" className="text-xs px-3 py-1.5 rounded-lg" style={{ border: `1px solid ${T.line}`, color: T.mute }}
                    onClick={() => onChange({ ...financials, ...yearPlanPatch(financials, keepPlan(tidied(settings, plan.cycles[0].key), plan, calendarDayOf(dashData.anchor))) })}
                  >{t("Keep this plan")}</button>
                </div>
              )}
            </section>

            <ThisCycle financials={financials} cycle={plan.cycles[0]} />
            <Order financials={financials} plan={plan} />
            <Months financials={financials} plan={plan} />
            {!draft && <YearPlanWhatIf financials={financials} dashData={dashData} settings={settings} plan={plan} />}
          </>
        )}

        <div className="space-y-1 text-xs" style={{ color: T.mute }}>
          {!noPay && !draft && !financials.yearPlan && <p>{livingLine(suggested)}</p>}
          {!draft && financials.yearPlan && budgetSavings !== plan.cycles[0].setAside && (
            <p>{t("Budget keeps its own savings target, {budget} this cycle. This plan sets aside {plan}.", { budget: money(budgetSavings), plan: money(plan.cycles[0].setAside) })}</p>
          )}
          {leftOutLines(plan).map((line) => <p key={line}>{line}</p>)}
          {!noPay && otherCurrencies && <p>{t("Totals are in dollars, at today's rates.")}</p>}
        </div>
      </div>
    </main>
  );
}

/** What the draft would save. The living money's box can be empty while it's typed in. */
const settingsOf = (d: YearPlanDraft) => ({ ...d.settings, living: parseAmount(d.living) ?? 0 });

/** What moved since "Keep this plan". */
function Since({ financials, plan, kept }: { financials: LocalFinancials; plan: YearPlan; kept: NonNullable<YearPlanSettings["kept"]> }) {
  const T = useTheme();
  const moved = movedSince(kept, plan);
  const since = t("Since you kept this plan on {date}:", { date: fmtDate(kept.on) });
  return (
    <div className="text-sm" style={{ color: T.mute }}>
      <p>{since} {moved.length === 0 && t("Nothing has moved.")}</p>
      {moved.length > 0 && <ul aria-label={since}>{moved.map((m) => <li key={m.pot.key} style={{ color: m.later ? T.coral : T.jade }}>{movedLine(financials, m)}</li>)}</ul>}
    </div>
  );
}

function ThisCycle({ financials, cycle }: { financials: LocalFinancials; cycle: YearPlanCycle }) {
  const T = useTheme();
  const parts = [
    { label: t("Fixed payments"), amount: cycle.fixed, color: T.brass },
    { label: t("Savings and debts"), amount: cycle.setAside, color: T.jade },
    { label: t("Living money"), amount: cycle.living, color: T.sky },
    ...(cycle.spare > 0 ? [{ label: t("Left over"), amount: cycle.spare, color: T.mute }] : []),
  ];
  const whole = parts.reduce((s, p) => s + p.amount, 0);
  return (
    <section aria-label={t("This cycle")} className="rounded-2xl px-5 py-4" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-sm" style={{ color: T.text }}>{t("This cycle")} <span style={{ color: T.mute }}>· {cycleName(financials, cycle.key)}</span></h2>
        <p className="text-sm tabular-nums" style={{ color: T.text }}>{money(cycle.pay)}</p>
      </div>
      {whole > 0 && (
        <div aria-hidden="true" className="flex h-2.5 mt-3 rounded-full overflow-hidden" style={{ background: T.panelSoft }}>
          {parts.map((p) => <div key={p.label} style={{ width: `${(p.amount / whole) * 100}%`, background: p.color }} />)}
        </div>
      )}
      <ul className="mt-3 space-y-1.5">
        {parts.map((p) => (
          <li key={p.label} className="flex items-baseline justify-between gap-3 text-sm">
            <span className="flex items-baseline gap-2" style={{ color: T.mute }}><span aria-hidden="true" className="inline-block w-2 h-2 rounded-full" style={{ background: p.color }} />{p.label}</span>
            <span className="tabular-nums" style={{ color: T.text }}>{money(p.amount)}</span>
          </li>
        ))}
        {cycle.short > 0 && <Figure label={t("Short this cycle by")} value={money(cycle.short)} color={T.coral} />}
      </ul>
    </section>
  );
}

function Figure({ label, value, color }: { label: string; value: string; color?: string }) {
  const T = useTheme();
  return (
    <li className="flex items-baseline justify-between gap-3 text-sm">
      <span style={{ color: color ?? T.mute }}>{label}</span>
      <span className="tabular-nums" style={{ color: color ?? T.text }}>{value}</span>
    </li>
  );
}

function Order({ financials, plan }: { financials: LocalFinancials; plan: YearPlan }) {
  const T = useTheme();
  const now = new Map(plan.cycles[0].pots.map((p) => [p.key, p.amount]));
  const holds = (p: YearPlanPot) => p.own.target === null
    ? t("{amount} owed", { amount: fmtCur(p.own.balance, p.currency) })
    : t("{saved} of {target}", { saved: fmtCur(p.own.balance, p.currency), target: fmtCur(p.own.target, p.currency) });
  return (
    <section aria-label={t("Where it goes, in order")} className="space-y-2.5">
      <h2 className="text-sm" style={{ color: T.text }}>{t("Where it goes, in order")}</h2>
      {plan.pots.length === 0 && <p className="text-sm" style={{ color: T.mute }}>{t("No goal, debt or safety net to fill right now. A goal you add shows up here.")}</p>}
      <ol className="space-y-2.5">
        {plan.pots.map((p, i) => {
          const late = potLate(p), amount = now.get(p.key) ?? 0, pct = p.own.target ? Math.min(100, Math.round((p.own.balance / p.own.target) * 100)) : null;
          return (
            <li key={p.key} aria-label={potName(p)} className="rounded-2xl px-4 py-3.5" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm" style={{ color: T.text }}>{i + 1}. {potName(p)}</p>
                  <p className="text-xs mt-1 tabular-nums" style={{ color: T.mute }}>{holds(p)}</p>
                </div>
                <div className="text-end shrink-0">
                  <p className="text-sm tabular-nums" style={{ color: amount > 0 ? T.jade : T.mute }}>{t("{amount} this cycle", { amount: money(amount) })}</p>
                  <p className="text-xs mt-1" style={{ color: T.mute }}>{potWhen(financials, p)}</p>
                </div>
              </div>
              {pct !== null && (
                <div className="h-1.5 mt-2 rounded-full overflow-hidden" style={{ background: T.panelSoft }} role="progressbar" aria-label={t("{name} saved", { name: potName(p) })} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                  <div className="h-full" style={{ width: `${pct}%`, background: T.jade }} />
                </div>
              )}
              {late && <p className="text-xs mt-2" style={{ color: T.coral }}>{late}</p>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function Months({ financials, plan }: { financials: LocalFinancials; plan: YearPlan }) {
  const T = useTheme();
  const [open, setOpen] = useState<string | null>(null);
  const pots = new Map(plan.pots.map((p) => [p.key, p]));
  const after = (p: YearPlanPot, balance: number, ready: boolean) => p.kind === "debt"
    ? (ready ? t("Paid off") : t("{amount} owed after it", { amount: money(balance) }))
    : (ready ? t("Ready") : t("{amount} saved after it", { amount: money(balance) }));
  return (
    <section aria-label={t("Month by month")}>
      <h2 className="text-sm" style={{ color: T.text }}>{t("Month by month")}</h2>
      <p className="text-xs mt-1" style={{ color: T.mute }}>{t("What goes to savings and debts in each cycle. Open one to see the rest.")}</p>
      <ul className="mt-2.5 rounded-2xl overflow-hidden" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
        {plan.cycles.map((c, i) => {
          const shown = open === c.key;
          return (
            <li key={c.key} style={i > 0 ? { borderTop: `1px solid ${T.line}` } : undefined}>
              <button type="button" aria-expanded={shown} onClick={() => setOpen(shown ? null : c.key)} className="w-full flex items-baseline justify-between gap-3 px-4 py-3 text-start text-sm">
                <span style={{ color: T.text }}>{cycleName(financials, c.key)}</span>
                <span className="tabular-nums text-end" style={{ color: c.short > 0 ? T.coral : T.text }}>{c.short > 0 ? t("{amount} short", { amount: money(c.short) }) : money(c.setAside)}</span>
              </button>
              {shown && (
                <div className="px-4 pb-3.5">
                  <ul className="space-y-1.5">
                    <Figure label={t("Income")} value={money(c.pay)} />
                    <Figure label={t("Fixed payments")} value={money(c.fixed)} />
                    <Figure label={t("Living money")} value={money(c.living)} />
                    {c.pots.filter((x) => x.amount > 0 || x.ready).map((x) => {
                      const p = pots.get(x.key)!;
                      return (
                        <li key={x.key} className="flex items-baseline justify-between gap-3 text-sm">
                          <span style={{ color: T.mute }}>{potName(p)}<span className="block text-xs">{after(p, x.balance, x.ready)}</span></span>
                          <span className="tabular-nums" style={{ color: T.jade }}>{money(x.amount)}</span>
                        </li>
                      );
                    })}
                    {c.savedElsewhere > 0 && <Figure label={t("Other savings")} value={money(c.savedElsewhere)} />}
                    {c.spare > 0 && <Figure label={t("Left over")} value={money(c.spare)} />}
                  </ul>
                  {c.ending.map((e) => <p key={e.name} className="text-xs mt-2" style={{ color: T.mute }}>{endingLine(financials, plan, i, e)}</p>)}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
