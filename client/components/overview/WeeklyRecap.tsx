"use client";

// Weekly recap (owner, 23 Dec 2026: "Continue with the improvements"; plan docs/plans/weekly-recap.md). A card on Home
// with last week's day-to-day spending against the usual week. "Hide until next week" hides it for this week, on this
// device. Every sentence here is a draft for the owner's word.
import { useEffect, useState } from "react";
import { fmtDate, type LocalFinancials } from "../../lib/localData";
import { weeklyRecap } from "../../lib/weeklyRecap";
import { useTheme } from "../../contexts/ThemeContext";
import { SERIF, money } from "../screens/shared";
import { t } from "../../lib/words";

export const WEEKLY_RECAP_KEY = "essa_weekly_recap_hidden";

export const RECAP_TEXT = {
  get heading() { return t("Last week"); },
  range: (from: string, to: string) => t("{from} to {to}", { from, to }),
  spent: (amount: string) => t("You spent {amount} day to day.", { amount }),
  less: (diff: string, usual: string) => t("That's {diff} less than your usual week ({usual}).", { diff, usual }),
  more: (diff: string, usual: string) => t("That's {diff} more than your usual week ({usual}).", { diff, usual }),
  same: (usual: string) => t("About the same as your usual week ({usual}).", { usual }),
  get noUsual() { return t("Once you have a few full weeks, ESSA will compare them."); },
  planned: (amount: string) => t("Planned payments, kept apart: {amount}.", { amount }),
  get hide() { return t("Hide until next week"); },
};

export default function WeeklyRecapCard({ financials }: { financials: LocalFinancials }) {
  const T = useTheme();
  const r = weeklyRecap(financials, new Date());
  const weekKey = r?.weekKey ?? "";
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    let h: string | null = null;
    try { h = localStorage.getItem(WEEKLY_RECAP_KEY); } catch { /* blocked: shown */ }
    setHidden(h === weekKey);
  }, [weekKey]);
  if (!r || hidden) return null;

  function hide() {
    try { localStorage.setItem(WEEKLY_RECAP_KEY, weekKey); } catch { /* blocked: it shows again next time */ }
    setHidden(true);
  }

  let compare: string;
  let tone = T.mute;
  if (r.usual === null || r.diff === null) compare = RECAP_TEXT.noUsual;
  else if (Math.abs(r.diff) < Math.max(1, r.usual * 0.05)) compare = RECAP_TEXT.same(money(r.usual));
  else if (r.diff < 0) { compare = RECAP_TEXT.less(money(-r.diff), money(r.usual)); tone = T.jade; }
  else { compare = RECAP_TEXT.more(money(r.diff), money(r.usual)); tone = T.brass; }

  return (
    <section aria-label={RECAP_TEXT.heading} className="rounded-2xl px-5 py-4" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
      <p className="text-[10px] uppercase tracking-widest" style={{ color: T.mute }}>{RECAP_TEXT.heading}</p>
      <p className="text-xs mt-0.5 tabular-nums" style={{ color: T.mute }}>{RECAP_TEXT.range(fmtDate(r.from), fmtDate(r.to))}</p>
      <p className="text-xl mt-2 tabular-nums" style={{ ...SERIF, color: T.text }}>{RECAP_TEXT.spent(money(r.spent))}</p>
      <p className="text-sm mt-1 tabular-nums" style={{ color: tone }}>{compare}</p>
      {r.planned > 0 && <p className="text-xs mt-1 tabular-nums" style={{ color: T.mute }}>{RECAP_TEXT.planned(money(r.planned))}</p>}
      <button onClick={hide} className="mt-3 text-xs px-3 py-1.5 rounded-lg" style={{ border: `1px solid ${T.line}`, color: T.mute }}>{RECAP_TEXT.hide}</button>
    </section>
  );
}
