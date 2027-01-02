"use client";

// docs/plans/change-password.md: Profile's form for a new password. The words are in lib/passwordMessages.ts.
import { useRef, useState } from "react";
import { useTheme } from "../contexts/ThemeContext";
import Field from "./form/Field";
import { changePassword } from "../lib/auth";
import { CHANGE_PASSWORD } from "../lib/passwordMessages";
import { t } from "../lib/words";

export default function ChangePassword({ userId }: { userId: string }) {
  const T = useTheme();
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const running = useRef(false);

  function close() {
    setOpen(false); setError("");
    setCurrent(""); setNext(""); setAgain("");
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (running.current) return;
    setError("");
    if (next !== again) { setError(CHANGE_PASSWORD.mismatch); return; }
    running.current = true;
    setBusy(true);
    try {
      const r = await changePassword(userId, current, next);
      if (!r.ok) { setError(r.error); return; }
      close();
      setDone(r.fingerprintOff ? `${CHANGE_PASSWORD.done} ${CHANGE_PASSWORD.fingerprintOff}` : CHANGE_PASSWORD.done);
    } catch {
      setError(CHANGE_PASSWORD.noAnswer);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  const button = "px-5 py-2.5 rounded-xl text-sm font-semibold disabled:opacity-40 disabled:pointer-events-none";
  return (
    <div className="rounded-2xl p-6 space-y-3" style={{ background: T.panel, border: `1px solid ${T.line}` }}>
      <h2 className="text-sm font-semibold" style={{ color: T.text, fontFamily: "Spectral, Georgia, serif" }}>{t("Password")}</h2>
      <p className="text-xs" style={{ color: T.mute }}>{CHANGE_PASSWORD.intro}</p>
      {!open && (
        <button type="button" onClick={() => { setDone(""); setOpen(true); }} className={button} style={{ background: T.line, color: T.text, minHeight: 44 }}>
          {t("Change password")}
        </button>
      )}
      {open && (
        <form onSubmit={submit} className="space-y-4">
          <Field label={t("Current password")} type="password" value={current} onChange={setCurrent} autoComplete="current-password" />
          <Field label={t("New password")} type="password" value={next} onChange={setNext} placeholder={t("At least 10 characters")} autoComplete="new-password" />
          <Field label={t("New password again")} type="password" value={again} onChange={setAgain} autoComplete="new-password" />
          <div className="flex gap-3">
            <button type="submit" disabled={busy || !current || !next || !again} className={button} style={{ background: T.jade, color: T.ink, minHeight: 44 }}>
              {busy ? t("Changing…") : t("Save new password")}
            </button>
            <button type="button" onClick={close} disabled={busy} className={button} style={{ color: T.mute, border: `1px solid ${T.line}`, minHeight: 44 }}>
              {t("Cancel")}
            </button>
          </div>
        </form>
      )}
      <div role="status">
        {error && <p className="text-xs" style={{ color: T.coral }}>{error}</p>}
        {done && <p className="text-xs" style={{ color: T.jade }}>{done}</p>}
      </div>
    </div>
  );
}
