"use client";

// docs/plans/email-code.md: asks for the code emailed to an address. It sends one as it opens. Used at sign-up and before a
// backup starts; whoever shows it says what comes next.
import { useCallback, useEffect, useRef, useState } from "react";
import { useTheme } from "../contexts/ThemeContext";
import Field from "./form/Field";
import { plainDigits } from "../lib/digits";
import { checkEmailCode, sendEmailCode } from "../lib/emailCode";
import { EMAIL_CODE } from "../lib/emailCodeMessages";

/** A code sent within the last minute still works, so being told to wait that long is as good as sent. */
const JUST_SENT_SECONDS = 60;

export default function EmailCodeForm({ email, onConfirmed, onOff, onSkip, onChangeEmail }: {
  email: string;
  onConfirmed: (ticket: string) => void;
  /** The server doesn't ask for codes. */
  onOff: () => void;
  onSkip?: () => void;
  onChangeEmail?: () => void;
}) {
  const T = useTheme();
  const [code, setCode] = useState("");
  const [sending, setSending] = useState(true);
  const [sent, setSent] = useState(false);
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState("");
  const here = useRef(true);
  const off = useRef(onOff);
  useEffect(() => { off.current = onOff; });

  const send = useCallback(async (first: boolean) => {
    setSending(true); setProblem("");
    const r = await sendEmailCode(email);
    if (!here.current) return;
    setSending(false);
    if (r.kind === "off") { off.current(); return; }
    if (r.kind === "sent" || (first && r.kind === "wait" && r.seconds <= JUST_SENT_SECONDS)) { setSent(true); setCode(""); return; }
    setProblem(r.kind === "wait" ? EMAIL_CODE.wait(r.seconds) : r.kind === "unavailable" ? EMAIL_CODE.unavailable : EMAIL_CODE.notSent);
  }, [email]);

  const started = useRef(false);
  useEffect(() => {
    here.current = true;
    if (!started.current) { started.current = true; void send(true); }
    return () => { here.current = false; };
  }, [send]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (checking) return;
    if (code.length !== 6) { setProblem(EMAIL_CODE.sixDigits); return; }
    setChecking(true); setProblem("");
    const r = await checkEmailCode(email, code);
    if (!here.current) return;
    setChecking(false);
    if (r.kind === "right") { onConfirmed(r.ticket); return; }
    if (r.kind === "off") { off.current(); return; }
    setProblem(r.kind === "wrong" ? EMAIL_CODE.wrong(r.triesLeft) : r.kind === "expired" ? EMAIL_CODE.expired
      : r.kind === "wait" ? EMAIL_CODE.wait(r.seconds) : EMAIL_CODE.notChecked);
  }

  const quiet = "py-2.5 rounded-xl text-sm font-semibold disabled:opacity-40";
  const quietStyle = { background: T.panelSoft, color: T.text, border: `1px solid ${T.line}`, minHeight: 44 };
  return (
    <form onSubmit={submit} className="space-y-4">
      <p role="status" className="text-sm leading-relaxed" style={{ color: T.text }}>
        {sending ? EMAIL_CODE.sending(email) : sent ? EMAIL_CODE.sent(email) : ""}
      </p>
      <Field label={EMAIL_CODE.label} value={code} onChange={(v) => { setProblem(""); setCode(plainDigits(v).replace(/\D/g, "").slice(0, 6)); }} autoComplete="one-time-code" inputMode="numeric" />
      <div role="alert">{problem && <p className="text-sm" style={{ color: T.coral }}>{problem}</p>}</div>
      <button type="submit" disabled={checking} className="w-full py-3 rounded-xl text-sm font-semibold disabled:opacity-60" style={{ background: T.jade, color: T.ink }}>
        {checking ? EMAIL_CODE.confirming : EMAIL_CODE.confirm}
      </button>
      <div className="flex gap-3">
        <button type="button" disabled={sending} onClick={() => void send(false)} className={`flex-1 ${quiet}`} style={quietStyle}>{EMAIL_CODE.again}</button>
        {onChangeEmail && <button type="button" onClick={onChangeEmail} className={`flex-1 ${quiet}`} style={quietStyle}>{EMAIL_CODE.changeEmail}</button>}
      </div>
      {onSkip && (
        <div>
          <button type="button" onClick={onSkip} className={`w-full ${quiet}`} style={{ color: T.brass, minHeight: 44 }}>{EMAIL_CODE.skip}</button>
          <p className="text-xs text-center" style={{ color: T.mute }}>{EMAIL_CODE.skipNote}</p>
        </div>
      )}
    </form>
  );
}
