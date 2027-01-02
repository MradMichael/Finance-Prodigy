"use client";

// A rate check on payday (owner, 24 Dec 2026; docs/plans/payday-rate-check.md). In the first week of a cycle, one row
// per rate not checked since payday: Keep it marks it checked, Change opens the Currency screen, Not now hides the card
// for the cycle on this device. Every sentence is a draft for the owner's word.
import { useEffect, useState } from "react";
import type { LocalFinancials } from "../../lib/localData";
import { paydayOf } from "../../lib/localData";
import { currentCycleKey } from "../../lib/period";
import { ratesToCheck, rateQuestion } from "../../lib/paydayRateCheck";
import { useTheme } from "../../contexts/ThemeContext";
import { t } from "../../lib/words";

export const PAYDAY_RATE_CHECK_KEY = "essa_payday_rate_check_hidden";

export default function PaydayRateCheck({ financials, onKeep, onChangeRate }: {
  financials: LocalFinancials; onKeep: (code: string) => void; onChangeRate: () => void;
}) {
  const T = useTheme();
  const now = new Date();
  const key = currentCycleKey(now, paydayOf(financials));
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    let h: string | null = null;
    try { h = localStorage.getItem(PAYDAY_RATE_CHECK_KEY); } catch { /* blocked: shown */ }
    setHidden(h === key);
  }, [key]);
  const rows = ratesToCheck(financials, now);
  if (hidden || rows.length === 0) return null;

  function notNow() {
    try { localStorage.setItem(PAYDAY_RATE_CHECK_KEY, key); } catch { /* blocked: it shows again next time */ }
    setHidden(true);
  }

  return (
    <section aria-label={t("Rate check")} className="rounded-2xl px-5 py-4" style={{ background: T.panel, border: `1px solid ${T.brass}` }}>
      <p className="text-[10px] uppercase tracking-widest" style={{ color: T.mute }}>{t("Payday rate check")}</p>
      {rows.map((r) => (
        <div key={r.code} className="flex flex-wrap items-center justify-between gap-2 py-2" style={{ borderTop: `1px solid ${T.line}` }}>
          <p className="text-sm" style={{ color: T.text }}>{rateQuestion(r)}</p>
          <div className="flex gap-2">
            <button type="button" className="text-sm font-semibold px-3 rounded-xl hover:opacity-90 transition-opacity" style={{ background: T.jade, color: T.ink, minHeight: 44 }} onClick={() => onKeep(r.code)}>{t("Keep it")}</button>
            <button type="button" className="text-sm font-semibold px-3 rounded-xl hover:opacity-90 transition-opacity" style={{ background: T.line, color: T.text, minHeight: 44 }} onClick={onChangeRate}>{t("Change")}</button>
          </div>
        </div>
      ))}
      <button type="button" className="text-xs mt-1 underline" style={{ color: T.mute, minHeight: 44 }} onClick={notNow}>{t("Not now")}</button>
    </section>
  );
}
