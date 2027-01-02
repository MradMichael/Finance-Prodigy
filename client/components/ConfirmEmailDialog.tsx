"use client";

// docs/plans/email-code.md: asks a signed-in person for the code emailed to their address, and keeps the ticket it brings.
import { useRef } from "react";
import { useDialogFocus } from "./useDialogFocus";
import { useBack } from "./useDismiss";
import { useTheme } from "../contexts/ThemeContext";
import EmailCodeForm from "./EmailCodeForm";
import { keepEmailTicket } from "../lib/emailCode";
import { EMAIL_CODE } from "../lib/emailCodeMessages";

export default function ConfirmEmailDialog({ session, title = EMAIL_CODE.backupTitle, onConfirmed, onClose }: {
  session: { userId: string; email: string };
  title?: string;
  onConfirmed: () => void;
  onClose: () => void;
}) {
  const T = useTheme();
  const ref = useRef<HTMLDivElement>(null);
  useDialogFocus(ref, true, onClose);
  useBack(onClose);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.6)" }}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-email-title"
        className="w-full max-w-sm rounded-2xl p-6 shadow-2xl space-y-4"
        style={{ background: T.panel, border: `1px solid ${T.line}` }}
      >
        <h2 id="confirm-email-title" className="text-lg" style={{ color: T.text, fontFamily: "Spectral, Georgia, serif" }}>{title}</h2>
        <EmailCodeForm
          email={session.email}
          onConfirmed={(ticket) => { keepEmailTicket(session.userId, session.email, ticket); onConfirmed(); }}
          onOff={onConfirmed}
        />
        <button type="button" onClick={onClose} className="w-full py-2.5 rounded-xl text-sm font-semibold" style={{ color: T.mute, minHeight: 44 }}>{EMAIL_CODE.notNow}</button>
      </div>
    </div>
  );
}
