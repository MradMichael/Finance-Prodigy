"use client";

// docs/plans/older-data-keys.md: Profile's button for an account whose data key was made from its password, and for a new
// recovery code that was never confirmed as saved. Nothing shows for any other account. Words: lib/strongerKeyMessages.ts.
import { useEffect, useRef, useState } from "react";
import { useTheme } from "../contexts/ThemeContext";
import Field from "./form/Field";
import { strengthenDataKey } from "../lib/auth";
import { strongerKeyNeed } from "../lib/dataKey";
import { STRONGER_KEY as SAYS } from "../lib/strongerKeyMessages";
import { t } from "../lib/words";

export default function StrongerKey({ userId, codeOnScreen, onCode }: {
  userId: string;
  /** While a new code is shown: read again once it's saved. */
  codeOnScreen: boolean;
  onCode: (code: string, note?: string) => void;
}) {
  const T = useTheme();
  const [need, setNeed] = useState<"key" | "code" | null>(null);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const running = useRef(false);
  useEffect(() => { if (!codeOnScreen) setNeed(strongerKeyNeed(userId)); }, [userId, codeOnScreen]);
  if (!need && !done && !error) return null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (running.current || !need) return;
    running.current = true;
    setBusy(true); setError(""); setDone("");
    try {
      const r = await strengthenDataKey(userId, password);
      if (!r.ok) { setError(r.error); return; }
      setPassword("");
      if (need === "key" && !r.replaced) setError(SAYS.codeOnly);
      else setDone([need === "key" ? SAYS.done : SAYS.codeDone, r.recoveryCode ? "" : SAYS.sameCode, r.fingerprintOff ? SAYS.fingerprintOff : ""].filter(Boolean).join(" "));
      if (r.recoveryCode) onCode(r.recoveryCode, r.note);
      else setNeed(strongerKeyNeed(userId));
    } catch {
      setError(SAYS.failed);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="rounded-2xl p-6 space-y-3" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
      <h2 className="text-sm font-semibold" style={{ color: T.text, fontFamily: "Spectral, Georgia, serif" }}>{SAYS.title}</h2>
      {need && (
        <form onSubmit={submit} className="space-y-4">
          <p className="text-xs" style={{ color: T.mute }}>{need === "key" ? SAYS.intro : SAYS.codeIntro}</p>
          <p className="text-xs" style={{ color: T.mute }}>{need === "key" ? SAYS.what : SAYS.codeWhat}</p>
          <Field label={t("Your password")} type="password" value={password} onChange={setPassword} autoComplete="current-password" />
          <button type="submit" disabled={busy || !password} className="px-5 py-2.5 rounded-xl text-sm font-semibold disabled:opacity-40 disabled:pointer-events-none" style={{ background: T.jade, color: T.ink, minHeight: 44 }}>
            {busy ? SAYS.busy : need === "key" ? SAYS.button : SAYS.codeButton}
          </button>
        </form>
      )}
      <div role="status">
        {error && <p className="text-xs" style={{ color: T.coral }}>{error}</p>}
        {done && <p className="text-xs" style={{ color: T.jade }}>{done}</p>}
      </div>
    </div>
  );
}
