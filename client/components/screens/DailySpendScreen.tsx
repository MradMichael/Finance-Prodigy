"use client";
// Plan D (approved by the owner, 2026-12-11): the daily spend page. The budget period day by day in US dollars: bars of
// day-to-day spending with a 7-day average, planned payments marked on their day and listed under the chart (a toggle
// puts them in the bars), the line "day-to-day + planned = total", spending so far against the budget's pace, every
// day in a table so no figure needs the chart, and the choice of which categories are planned payments. Earlier
// periods with the arrows; they don't move (lib/dailySpend.ts has the rule). The calendar view the plan called
// optional is not built. Every sentence is drafted, waiting for the owner (DAILY_TEXT).
import { useState } from "react";
import { allCategories, paydayOf, type LocalFinancials } from "../../lib/localData";
import { currentCycleKey, periodBefore, periodAfter, dayLabel } from "../../lib/period";
import { dailySpend, DAILY_TEXT, type DayRow } from "../../lib/dailySpend";
import { plannedSet, setPlanned } from "../../lib/plannedCategories";
import { cyclesEntriesLeftOut } from "../../lib/missingEntries";
import { useTheme } from "../../contexts/ThemeContext";
import { useScrollFocus } from "../useScrollFocus";
import { NotCountedLine } from "../MissingLines";
import { SERIF, NUMS, money } from "./shared";

const dateOf = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d); };
const cents = (x: number) => money(x, 2);

const W = 600, H = 160, PAD = 4;

export default function DailySpendScreen({ financials, onChange }: { financials: LocalFinancials; onChange: (f: LocalFinancials) => void }) {
  const T = useTheme();
  const tableScrollRef = useScrollFocus();
  const now = new Date();
  const payday = paydayOf(financials);
  const thisKey = currentCycleKey(now, payday);
  const [key, setKey] = useState(thisKey);
  const [includePlanned, setIncludePlanned] = useState(false);
  const r = dailySpend(financials, key, now, { includePlanned });
  const planned = plannedSet(financials);

  const bar = (d: DayRow) => (includePlanned ? d.total : d.dayToDay);
  const n = r.days.length;
  const slot = (W - PAD * 2) / n;
  const top = Math.max(1, ...r.days.map(bar), ...r.days.map((d) => d.average7 ?? 0));
  const y = (v: number) => H - PAD - (Math.max(0, v) / top) * (H - PAD * 2 - 10);
  const avgPoints = r.days.flatMap((d, i) => (d.average7 === null ? [] : [`${PAD + slot * (i + 0.5)},${y(d.average7)}`])).join(" ");

  const paceTop = Math.max(1, r.budget ?? 0, r.total);
  const py = (v: number) => H - PAD - (v / paceTop) * (H - PAD * 2);
  const px = (i: number) => PAD + ((W - PAD * 2) * (i + 1)) / n;
  const spentPoints = r.days.flatMap((d, i) => (d.cumulative === null ? [] : [`${px(i)},${py(d.cumulative)}`])).join(" ");

  const today = r.days.filter((d) => !d.future).at(-1);
  const paceLine = r.budget === null
    ? DAILY_TEXT.noPace
    : r.current
      ? DAILY_TEXT.paceNow(money(today?.pace ?? 0), money(today?.cumulative ?? 0))
      : DAILY_TEXT.pacePast(r.noun, money(r.budget), money(r.total));

  const panel = { background: T.panel, border: `1px solid ${T.line}` };
  const mute = { color: T.mute };

  return (
    <main className="min-h-screen px-4 py-8 md:px-10" style={{ background: T.ink }}>
      <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <p className="text-[10px] uppercase tracking-widest" style={mute}>ESSA</p>
        <h1 className="text-3xl mt-1" style={SERIF}>{DAILY_TEXT.heading}</h1>
        <p className="text-sm mt-2" style={mute}>{DAILY_TEXT.lead(r.noun)}</p>
      </div>

      <section className="rounded-2xl p-5" style={panel}>
        <div className="flex items-center justify-between mb-3">
          <button type="button" aria-label={DAILY_TEXT.earlier(r.noun)} onClick={() => setKey(periodBefore(key, payday))} className="px-3 py-1 rounded" style={{ color: T.text, border: `1px solid ${T.line}` }}>‹</button>
          <p className="text-sm" style={{ color: T.text }}>{r.label}</p>
          <button type="button" aria-label={DAILY_TEXT.later(r.noun)} disabled={key >= thisKey} onClick={() => setKey(periodAfter(key, payday))} className="px-3 py-1 rounded disabled:opacity-40" style={{ color: T.text, border: `1px solid ${T.line}` }}>›</button>
        </div>

        <p className="text-base mb-3" style={{ ...NUMS, color: T.text }}>{DAILY_TEXT.totalLine(cents(r.dayToDay), cents(r.planned), cents(r.total))}</p>

        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" aria-hidden="true">
          {r.days.map((d, i) => d.future ? null : (
            <rect key={d.iso} x={PAD + slot * i + slot * 0.15} y={y(bar(d))} width={slot * 0.7} height={H - PAD - y(bar(d))} fill={T.jade} rx={1} />
          ))}
          {avgPoints && <polyline points={avgPoints} fill="none" stroke={T.brass} strokeWidth={2} />}
          {r.days.map((d, i) => d.plannedItems.length === 0 ? null : (
            <circle key={`p${d.iso}`} cx={PAD + slot * (i + 0.5)} cy={PAD + 4} r={4} fill={T.coral} />
          ))}
        </svg>
        <p className="text-xs mt-1" style={mute}>
          <span style={{ color: T.jade }}>■</span> {includePlanned ? DAILY_TEXT.colTotal : DAILY_TEXT.colDayToDay}
          {"  "}<span style={{ color: T.brass }}>━</span> {DAILY_TEXT.average}
          {"  "}<span style={{ color: T.coral }}>●</span> {DAILY_TEXT.plannedHeading}
        </p>
        <label className="flex items-center gap-2 text-sm mt-3" style={{ color: T.text }}>
          <input type="checkbox" checked={includePlanned} onChange={(e) => setIncludePlanned(e.target.checked)} />
          {DAILY_TEXT.includePlanned}
        </label>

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
      </section>

      <section className="rounded-2xl p-5" style={panel}>
        <h2 className="text-xs uppercase tracking-widest mb-2" style={mute}>{DAILY_TEXT.paceChart}</h2>
        <p className="text-sm mb-3" style={{ ...NUMS, color: T.text }}>{paceLine}</p>
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" aria-hidden="true">
          {r.budget !== null && <line x1={PAD} y1={py(0)} x2={px(n - 1)} y2={py(r.budget)} stroke={T.mute} strokeWidth={1.5} strokeDasharray="5 4" />}
          {spentPoints && <polyline points={`${PAD},${py(0)} ${spentPoints}`} fill="none" stroke={T.jade} strokeWidth={2} />}
        </svg>
      </section>

      <section className="rounded-2xl p-5" style={panel}>
        <h2 className="text-xs uppercase tracking-widest mb-2" style={mute}>{DAILY_TEXT.everyDay}</h2>
        <div ref={tableScrollRef} className="overflow-x-auto">
          <table aria-label={DAILY_TEXT.everyDay} className="w-full text-sm" style={NUMS}>
            <thead>
              <tr>
                <th scope="col" className="text-left font-normal text-xs pb-1" style={mute}>{DAILY_TEXT.colDay}</th>
                <th scope="col" className="text-right font-normal text-xs pb-1 pl-3" style={mute}>{DAILY_TEXT.colDayToDay}</th>
                <th scope="col" className="text-right font-normal text-xs pb-1 pl-3" style={mute}>{DAILY_TEXT.colPlanned}</th>
                <th scope="col" className="text-right font-normal text-xs pb-1 pl-3" style={mute}>{DAILY_TEXT.colTotal}</th>
                <th scope="col" className="text-right font-normal text-xs pb-1 pl-3" style={mute}>{DAILY_TEXT.average}</th>
              </tr>
            </thead>
            <tbody>
              {r.days.map((d) => (
                <tr key={d.iso} style={{ color: d.future ? T.mute : T.text }}>
                  <th scope="row" className="text-left font-normal py-0.5">{dayLabel(dateOf(d.iso))}</th>
                  <td className="text-right py-0.5 pl-3">{cents(d.dayToDay)}</td>
                  <td className="text-right py-0.5 pl-3">{cents(d.planned)}</td>
                  <td className="text-right py-0.5 pl-3">{cents(d.total)}</td>
                  <td className="text-right py-0.5 pl-3">{d.average7 === null ? "" : cents(d.average7)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs mt-3" style={mute}>{DAILY_TEXT.notCounted}</p>
        {r.leftOut.length > 0 && (
          <p className="text-xs mt-1" style={mute}>{DAILY_TEXT.leftOut(r.leftOut.map((x) => `${x.description} (${x.currency}, ${dayLabel(dateOf(x.iso))})`).join(", "))}</p>
        )}
        <NotCountedLine names={cyclesEntriesLeftOut(financials, [key], payday)} className="text-xs mt-1" />
      </section>

      <section className="rounded-2xl p-5" style={panel}>
        <h2 className="text-xs uppercase tracking-widest mb-1" style={mute}>{DAILY_TEXT.choose}</h2>
        <p className="text-xs mb-3" style={mute}>{DAILY_TEXT.chooseLead}</p>
        <div className="grid grid-cols-2 gap-1">
          {allCategories(financials.customCategories).map((c) => (
            <label key={c.value} className="flex items-center gap-2 text-sm" style={{ color: T.text }}>
              <input type="checkbox" checked={planned.has(c.value)} onChange={(e) => onChange(setPlanned(financials, c.value, e.target.checked))} />
              {c.label}
            </label>
          ))}
        </div>
      </section>
      </div>
    </main>
  );
}
