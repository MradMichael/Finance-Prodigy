"use client";

// docs/plans/email-code.md: the account's address in Profile, and whether it's confirmed. Asks for nothing by itself. Not
// shown where the server doesn't send codes, or can't say.
import { useEffect, useState } from "react";
import { useTheme } from "../contexts/ThemeContext";
import ConfirmEmailDialog from "./ConfirmEmailDialog";
import { emailCodesOn, emailConfirmedHere } from "../lib/emailCode";
import { EMAIL_CODE } from "../lib/emailCodeMessages";
import { t } from "../lib/words";

export default function EmailAddress({ session, waiting = false, onConfirmed }: {
  session: { userId: string; email: string };
  /** The backup hasn't started, and starts once it's confirmed. */
  waiting?: boolean;
  onConfirmed: () => void;
}) {
  const T = useTheme();
  const [state, setState] = useState<"unknown" | "confirmed" | "not yet">("unknown");
  const [asking, setAsking] = useState(false);
  const { email } = session;
  useEffect(() => {
    if (emailConfirmedHere(email)) { setState("confirmed"); return; }
    let live = true;
    void emailCodesOn().then((on) => { if (live) setState(on ? "not yet" : "unknown"); });
    return () => { live = false; };
  }, [email]);
  if (state === "unknown") return null;
  return (
    <div className="space-y-2">
      <p className="text-[11px] uppercase tracking-widest font-medium" style={{ color: T.mute }}>{t("Email")}</p>
      <p className="text-sm break-all" style={{ color: T.text }}>
        {email}{state === "confirmed" && <span className="text-xs ms-2" style={{ color: T.jade }}>✓ {EMAIL_CODE.confirmed}</span>}
      </p>
      {state === "not yet" && (
        <>
          <p className="text-xs leading-relaxed" style={{ color: T.mute }}>{waiting ? EMAIL_CODE.backupWaits : EMAIL_CODE.notConfirmed}</p>
          <button type="button" onClick={() => setAsking(true)} className="px-5 py-2.5 rounded-xl text-sm font-semibold" style={{ background: T.line, color: T.text, minHeight: 44 }}>
            {EMAIL_CODE.open}
          </button>
        </>
      )}
      {asking && (
        <ConfirmEmailDialog
          session={session}
          title={EMAIL_CODE.profileTitle}
          onConfirmed={() => { setAsking(false); setState(emailConfirmedHere(email) ? "confirmed" : "unknown"); onConfirmed(); }}
          onClose={() => setAsking(false)}
        />
      )}
    </div>
  );
}
