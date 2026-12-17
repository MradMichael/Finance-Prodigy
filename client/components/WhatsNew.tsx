"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useTheme } from "../contexts/ThemeContext";
import { RELEASES, WHATS_NEW, notesToShow, readSeen, storeSeen } from "../lib/whatsNew";
import { isUpdateWaiting, subscribeUpdateWaiting } from "../lib/updateWaiting";

/**
 * What's new (plan docs/plans/whats-new.md): once after an update, what changed, in a few lines. Got it closes it for
 * that version. Decided once, when Home first has the account's data: a new account sees nothing. It waits while
 * the Reload notice or the "Update ESSA" screen (`blocked`) is up. Wording is a draft for the owner's word.
 */
export default function WhatsNew({ hasData, blocked }: { hasData: boolean; blocked: boolean }) {
  const T = useTheme();
  const reloadUp = useSyncExternalStore(subscribeUpdateWaiting, isUpdateWaiting, () => false);
  const [plan] = useState(() => notesToShow(RELEASES, readSeen(), hasData));
  const [closed, setClosed] = useState(false);

  useEffect(() => { if (plan.markNow && plan.seen) storeSeen(plan.seen); }, [plan]);

  if (closed || blocked || reloadUp || plan.show.length === 0) return null;
  const lines = plan.show.flatMap((r) => r.lines);
  return (
    <div
      role="dialog"
      aria-labelledby="whats-new-title"
      className="fixed left-1/2 -translate-x-1/2 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:bottom-4 z-50 w-[calc(100%-2rem)] max-w-md rounded-2xl px-4 py-3 shadow-lg"
      style={{ background: T.panel, border: `1px solid ${T.brass}60` }}
    >
      <p id="whats-new-title" className="text-sm font-semibold mb-1.5" style={{ color: T.text }}>{WHATS_NEW.title}</p>
      <ul className="text-sm list-disc pl-5 space-y-1 mb-3" style={{ color: T.text }}>
        {lines.map((line, i) => <li key={i}>{line}</li>)}
      </ul>
      <div className="flex justify-end">
        <button
          onClick={() => { if (plan.seen) storeSeen(plan.seen); setClosed(true); }}
          className="text-xs font-semibold px-3 py-1.5 rounded-full hover:opacity-90"
          style={{ background: T.jade, color: T.ink }}
        >
          {WHATS_NEW.ok}
        </button>
      </div>
    </div>
  );
}
