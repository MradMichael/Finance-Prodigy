"use client";
// Plan D (approved by the owner, 2026-12-11): the daily spend page, shown as a calendar (owner, 2026-12-14: "I wanted
// to know the number of each day maybe be in squares"; mockup approved with "Build it"). One square per day of the
// budget period, weeks from Monday, with what was spent that day in whole dollars; a dot marks a planned payment and a
// darker square a day over the daily budget. Tap a day for its entries. On top, spent so far and left per day; under
// it, the planned payments and the choice of which categories are planned. Earlier periods with the arrows; they don't
// move (lib/dailySpend.ts has the rule). Every sentence is drafted, waiting for the owner (DAILY_TEXT).
import { useRef, useState } from "react";
import { allCategories, paydayOf, type LocalFinancials } from "../../lib/localData";
import { currentCycleKey, periodBefore, periodAfter, dayLabel } from "../../lib/period";
import { dailySpend, DAILY_TEXT, type DayRow } from "../../lib/dailySpend";
import type { DashboardPayload } from "../../lib/computeDashboard";
import { followedPlan } from "../../lib/yearPlanFollowed";
import { plannedSet, setPlanned } from "../../lib/plannedCategories";
import { cyclesEntriesLeftOut } from "../../lib/missingEntries";
import { useTheme } from "../../contexts/ThemeContext";
import { calendarOf, leftPerDay, shortMoney } from "../../lib/dailySpend";
import { NotCountedLine } from "../MissingLines";
import { noSpendDays, NO_SPEND_TEXT } from "../../lib/noSpendDays";
import { overdueBillsNote } from "../../lib/billsBeforePayday";
import { SERIF, NUMS, money } from "./shared";
import { series } from "../../lib/phrases";

const dateOf = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d); };
const cents = (x: number) => money(x, 2);

const todayLocalISO = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export default function DailySpendScreen({ financials, dashData, onChange }: {
  financials: LocalFinancials;
  /** For the year plan's figures; without it the Budget's stand. */
  dashData?: DashboardPayload;
  onChange: (f: LocalFinancials) => void;
}) {
  const T = useTheme();
  const now = new Date();
  const payday = paydayOf(financials);
  const thisKey = currentCycleKey(now, payday);
  const [key, setKey] = useState(thisKey);
  const [picked, setPicked] = useState<{ key: string; iso: string } | null>(null);
  const [choosing, setChoosing] = useState(false);
  const detailsRef = useRef<HTMLElement>(null);
  const pick = (iso: string) => {
    setPicked({ key, iso });
    detailsRef.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  };
  const followed = dashData ? followedPlan(financials, dashData) : null;
  const r = dailySpend(financials, key, now, followed ? { budget: followed.toSpend } : {});
  const planned = plannedSet(financials);
  const cal = calendarOf(r, now);
  const left = leftPerDay(r, now);
  const debts = r.debtsPaid + r.debtsDue;
  const due = left === null || (r.billsDue <= 0 && debts <= 0) ? null
    : DAILY_TEXT.takenOff(r.billsDue > 0 ? money(r.billsDue) : null, debts > 0 ? money(debts) : null);
  const forPlan = left !== null && followed && followed.stillToPut > 0 ? DAILY_TEXT.forPlan(money(followed.stillToPut)) : null;
  const takenOff = [due, forPlan].filter(Boolean).join(" ") || undefined;
  const lowNote = (r.budget ?? 0) < r.total + r.debtsPaid ? DAILY_TEXT.overBudget : DAILY_TEXT.dueOverBudget;
  const overdueNote = left === null ? null : overdueBillsNote(r.billsOverdue);
  const todayCell = cal.cells.find((c) => c.today);
  const selectedISO = picked?.key === key ? picked.iso : r.current ? todayCell?.iso ?? null : null;
  const selected: DayRow | undefined = r.days.find((d) => d.iso === selectedISO);
  const ns = noSpendDays(r.days, todayLocalISO(now));
  const noSpendLine = ns.of === 0 ? null : r.current
    ? [NO_SPEND_TEXT.now(ns.count, ns.of), ns.run >= 2 ? NO_SPEND_TEXT.run(ns.run) : ""].filter(Boolean).join(" ")
    : [NO_SPEND_TEXT.past(ns.count, ns.of), ns.longest >= 2 ? NO_SPEND_TEXT.longest(ns.longest) : ""].filter(Boolean).join(" ");

  const panel = { background: T.panel, border: `1px solid ${T.line}` };
  const mute = { color: T.mute };
  const shade = (level: 0 | 1 | 2) => (level === 2 ? `${T.jade}99` : level === 1 ? `${T.jade}33` : "transparent");
  const tiles: { label: string; value: string; low?: boolean; sub?: string }[] = r.current
    ? [
        { label: DAILY_TEXT.spentSoFar, value: money(r.total) },
        { label: DAILY_TEXT.leftPerDay, value: left === null ? DAILY_TEXT.noBudget : money(left), low: left !== null && left < 0, sub: takenOff },
      ]
    : [
        { label: DAILY_TEXT.spent, value: money(r.total) },
        { label: DAILY_TEXT.budget, value: r.budget === null ? DAILY_TEXT.noBudget : money(r.budget) },
      ];

  return (
    <main className="min-h-screen px-3 py-5 md:px-10 md:py-8" style={{ background: T.ink }}>
      <div className="max-w-3xl mx-auto space-y-4 md:space-y-6">
      <div>
        <p className="text-[10px] uppercase tracking-widest" style={mute}>ESSA</p>
        <h1 className="text-2xl md:text-3xl mt-1" style={SERIF}>{DAILY_TEXT.heading}</h1>
        <p className="text-sm mt-1" style={mute}>{DAILY_TEXT.lead(r.noun)}</p>
      </div>

      <section className="rounded-2xl p-3 md:p-5" style={panel}>
        <div className="flex items-center justify-between mb-3">
          <button type="button" aria-label={DAILY_TEXT.earlier(r.noun)} onClick={() => setKey(periodBefore(key, payday))} className="px-3 py-1 rounded" style={{ color: T.text, border: `1px solid ${T.line}` }}>‹</button>
          <p className="text-sm" style={{ color: T.text }}>{r.label}</p>
          <button type="button" aria-label={DAILY_TEXT.later(r.noun)} disabled={key >= thisKey} onClick={() => setKey(periodAfter(key, payday))} className="px-3 py-1 rounded disabled:opacity-40" style={{ color: T.text, border: `1px solid ${T.line}` }}>›</button>
        </div>

        <div className="grid grid-cols-2 gap-2 mb-3">
          {tiles.map((t) => (
            <div key={t.label} className="rounded-xl px-3 py-2" style={{ border: `1px solid ${T.line}` }}>
              <p className="text-xs" style={mute}>{t.label}</p>
              <p className="text-xl mt-1" style={{ ...NUMS, color: t.low ? T.coral : T.text }}>{t.value}</p>
              {t.low && <p className="text-xs" style={{ color: T.coral }}>{lowNote}</p>}
              {t.sub && <p className="text-xs mt-1" style={mute}>{t.sub}</p>}
            </div>
          ))}
        </div>

        {overdueNote && <p className="text-xs mb-3" style={mute}>{overdueNote}</p>}
        {noSpendLine && <p aria-label={NO_SPEND_TEXT.label} className="text-xs mb-3" style={{ ...NUMS, color: T.mute }}>{noSpendLine}</p>}

        <div className="grid grid-cols-7 gap-1 mb-1" aria-hidden="true">
          {DAILY_TEXT.weekdays.map((w) => (
            <p key={w} data-testid="weekday" className="text-[11px] text-center" style={mute}>{w}</p>
          ))}
        </div>
        <ul aria-label={DAILY_TEXT.calendar} className="grid grid-cols-7 gap-1">
          {Array.from({ length: cal.blanks }, (_, i) => <li key={`b${i}`} aria-hidden="true" />)}
          {cal.cells.map((c) => {
            const inner = (
              <>
                <span className="block text-[11px] text-start leading-none" style={mute}>{c.day}</span>
                {c.amount !== null && (
                  <span className="block text-[13px] font-semibold text-center leading-tight mt-1 whitespace-nowrap" style={{ ...NUMS, color: c.amount === 0 ? T.mute : T.text }}>{shortMoney(c.amount)}</span>
                )}
                {c.planned && <span aria-hidden="true" className="absolute top-1 end-1 w-1.5 h-1.5 rounded-full" style={{ background: T.coral }} />}
              </>
            );
            const style = {
              background: shade(c.level),
              border: `${c.today || c.iso === selectedISO ? 2 : 1}px ${c.future ? "dashed" : "solid"} ${c.iso === selectedISO ? T.text : c.today ? T.brass : T.line}`,
            };
            const label = `${dayLabel(dateOf(c.iso))}, ${money(c.amount ?? 0)}${c.planned ? `, ${DAILY_TEXT.plannedNote}` : ""}`;
            return (
              <li key={c.iso} data-iso={c.iso}>
                {c.future ? (
                  <div className="relative rounded-lg px-0.5 py-1 min-h-14" style={style}>{inner}</div>
                ) : (
                  <button type="button" aria-label={label} aria-pressed={c.iso === selectedISO} onClick={() => pick(c.iso)} className="relative w-full rounded-lg px-0.5 py-1 min-h-14" style={style}>{inner}</button>
                )}
              </li>
            );
          })}
        </ul>
        <p className="text-xs mt-2" style={mute}>{DAILY_TEXT.legend}</p>

        <section ref={detailsRef} aria-label={DAILY_TEXT.dayDetails} className="mt-3 rounded-xl p-3 scroll-mb-4" style={{ border: `1px solid ${T.line}` }}>
          {selected === undefined ? (
            <p className="text-sm" style={mute}>{DAILY_TEXT.tapADay}</p>
          ) : (
            <>
              <p className="text-sm mb-2" style={{ ...NUMS, color: T.text }}>{dayLabel(dateOf(selected.iso))} · {cents(selected.total)}</p>
              {selected.entries.length === 0 ? (
                <p className="text-sm" style={mute}>{DAILY_TEXT.nothingSpent}</p>
              ) : (
                <ul className="space-y-1 text-sm" style={NUMS}>
                  {selected.entries.map((e, i) => (
                    <li key={i} className="flex justify-between gap-3" style={{ color: T.text }}>
                      <span>{e.label} <span style={mute}>({e.category}{e.planned ? `, ${DAILY_TEXT.planned}` : ""})</span></span>
                      <span>{cents(e.amount)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </section>

        <h2 className="text-xs uppercase tracking-widest mt-5 mb-2" style={mute}>{DAILY_TEXT.plannedHeading}</h2>
        {r.plannedItems.length === 0 ? (
          <p className="text-sm" style={mute}>{DAILY_TEXT.plannedNone(r.noun)}</p>
        ) : (
          <ul aria-label={DAILY_TEXT.plannedHeading} className="space-y-1 text-sm" style={NUMS}>
            {r.plannedItems.map((p, i) => (
              <li key={`${p.iso}-${i}`} className="flex justify-between gap-3" style={{ color: T.text }}>
                <span>{dayLabel(dateOf(p.iso))} · {p.label} <span style={mute}>({p.category})</span></span>
                <span>{cents(p.amount)}</span>
              </li>
            ))}
          </ul>
        )}

        <p className="text-xs mt-4" style={mute}>{DAILY_TEXT.notCounted}</p>
        {r.leftOut.length > 0 && (
          <p className="text-xs mt-1" style={mute}>{DAILY_TEXT.leftOut(series(r.leftOut.map((x) => `${x.description} (${x.currency}, ${dayLabel(dateOf(x.iso))})`)))}</p>
        )}
        <NotCountedLine names={cyclesEntriesLeftOut(financials, [key], payday)} className="text-xs mt-1" />
      </section>

      <section className="rounded-2xl p-3 md:p-5" style={panel}>
        <button type="button" aria-expanded={choosing} onClick={() => setChoosing(!choosing)} className="w-full flex justify-between text-sm" style={{ color: T.text }}>
          {DAILY_TEXT.chooseButton}<span aria-hidden="true">{choosing ? "▴" : "▾"}</span>
        </button>
        {choosing && (<>
        <p className="text-xs mt-3 mb-1" style={mute}>{DAILY_TEXT.choose}</p>
        <p className="text-xs mb-3" style={mute}>{DAILY_TEXT.chooseLead}</p>
        <div className="grid grid-cols-2 gap-1">
          {allCategories(financials.customCategories).map((c) => (
            <label key={c.value} className="flex items-center gap-2 text-sm" style={{ color: T.text }}>
              <input type="checkbox" checked={planned.has(c.value)} onChange={(e) => onChange(setPlanned(financials, c.value, e.target.checked))} />
              {c.label}
            </label>
          ))}
        </div>
        </>)}
      </section>
      </div>
    </main>
  );
}
