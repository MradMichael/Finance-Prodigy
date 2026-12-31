"use client";

// docs/plans/older-data-keys.md: Home's note that Profile can replace this device's data key. "Not now" puts it off for two
// weeks, per account on this device. Words: lib/strongerKeyMessages.ts.
import { useEffect, useState } from "react";
import { useTheme } from "../contexts/ThemeContext";
import { strongerKeyNeed } from "../lib/dataKey";
import { STRONGER_KEY as SAYS } from "../lib/strongerKeyMessages";

export const strongerKeyLater = (userId: string) => `essa_stronger_key_later_${userId}`;
const LATER_MS = 14 * 86_400_000;

/** Put off for this very need: a code still to save is said even when the key's note was put off. */
function putOff(userId: string, need: string | null): boolean {
  try {
    const [which, at] = (localStorage.getItem(strongerKeyLater(userId)) ?? "").split("|");
    return which === need && Date.now() - Date.parse(at) < LATER_MS;
  } catch { return false; }
}

export default function StrongerKeyNote({ userId, onOpenProfile }: { userId: string; onOpenProfile: () => void }) {
  const T = useTheme();
  const [need, setNeed] = useState<"key" | "code" | null>(null);
  useEffect(() => { const n = strongerKeyNeed(userId); setNeed(putOff(userId, n) ? null : n); }, [userId]);
  if (!need) return null;

  const later = () => {
    try { localStorage.setItem(strongerKeyLater(userId), `${need}|${new Date().toISOString()}`); } catch { /* shown again next time */ }
    setNeed(null);
  };
  return (
    <section aria-labelledby="stronger-key-title" className="rounded-2xl p-4" style={{ background: T.jade + "12", border: `1px solid ${T.jade}30` }}>
      <h2 id="stronger-key-title" className="text-sm font-semibold mb-1" style={{ color: T.text }}>{need === "key" ? SAYS.homeTitle : SAYS.homeCodeTitle}</h2>
      <p className="text-sm mb-3" style={{ color: T.text }}>{need === "key" ? SAYS.homeText : SAYS.homeCodeText}</p>
      <div className="flex gap-2">
        <button type="button" onClick={onOpenProfile} className="text-xs font-semibold px-3 py-1.5 rounded-lg hover:opacity-90" style={{ background: T.jade, color: T.ink, minHeight: 44 }}>{SAYS.openProfile}</button>
        <button type="button" onClick={later} className="text-xs px-3 py-1.5 rounded-lg" style={{ color: T.text, minHeight: 44 }}>{SAYS.notNow}</button>
      </div>
    </section>
  );
}
