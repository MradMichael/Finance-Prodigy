"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { signUp, signIn, getSession, accountHere } from "../../lib/auth";
import { checkEmailExists, markAutoPulled } from "../../lib/syncService";
import { emailCodesOn, keepEmailTicket } from "../../lib/emailCode";
import { EMAIL_CODE } from "../../lib/emailCodeMessages";
import EmailCodeForm from "../../components/EmailCodeForm";
import { useTheme } from "../../contexts/ThemeContext";
import { Sovereign } from "../../components/EssaBrand";
import RecoveryCodeModal from "../../components/RecoveryCodeModal";
import Field from "../../components/form/Field";
import { LanguageNames } from "../../components/LanguageChoice";
import { tx } from "../../components/words";
import { said, t } from "../../lib/words";

export default function SignUpPage() {
  const router  = useRouter();
  const T       = useTheme();
  const [name,     setName]     = useState("");
  const [email,    setEmail]    = useState("");
  const [password, setPassword] = useState("");
  const [confirm,  setConfirm]  = useState("");
  const [error,    setError]    = useState("");
  const [loading,  setLoading]  = useState(false);
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null);
  const [emailSyncedElsewhere, setEmailSyncedElsewhere] = useState(false);

  useEffect(() => {
    if (getSession()) router.replace("/");
  }, [router]);

  // docs/plans/email-code.md: whether the server emails codes, asked as the page opens, which also wakes it. With no answer
  // (offline) the account is made without the step. Still waiting for one, the step finds out.
  const codes = useRef<"asking" | "on" | "no">("asking");
  useEffect(() => { void emailCodesOn().then((on) => { codes.current = on ? "on" : "no"; }); }, []);
  const [confirming, setConfirming] = useState(false);
  const ticket = useRef<string | null>(null);

  // Soft warning only — there's no real server-side user registry (sign-up
  // creates the account on this device only; the one request it makes is this
  // address check, as the address is typed and once at the end), so this can
  // only detect "this email has synced data from some other device," not a
  // true duplicate account.
  // Debounced so it doesn't fire on every keystroke; never blocks signing up.
  useEffect(() => {
    if (!email.includes("@")) { setEmailSyncedElsewhere(false); return; }
    const soon = setTimeout(async () => {
      setEmailSyncedElsewhere(await checkEmailExists(email));
    }, 600);
    return () => clearTimeout(soon);
  }, [email]);

  // Typing clears the last message: the browser stops a form with a bad email itself, before handleSubmit can.
  const typing = (set: (v: string) => void) => (v: string) => { setError(""); set(v); };

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (password !== confirm) { setError(t("Passwords do not match.")); return; }
    // Only for a form signUp would take, so a code is never typed for one it refuses.
    const complete = name.trim() !== "" && password.length >= 10 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) && !accountHere(email);
    if (complete && codes.current !== "no" && navigator.onLine !== false) { setConfirming(true); return; }
    await createAccount(null);
  }

  async function createAccount(confirmedBy: string | null) {
    ticket.current = confirmedBy;
    setConfirming(false);
    setLoading(true);
    await new Promise((r) => setTimeout(r, 300));
    const reg = await signUp(email, name, password);
    setLoading(false);
    if (!reg.ok) { setError(reg.error); return; }
    setRecoveryCode(reg.recoveryCode);
  }

  async function finishSignUp() {
    const login = await signIn(email, password);
    if (login.ok) {
      if (ticket.current) keepEmailTicket(login.session.userId, email, ticket.current);
      // COPY-11 (owner, 2026-09-30 / 2026-10-07): a brand-new account skips the
      // first-load restore -- unless the address already has a copy, in which
      // case it's kept, so a repeat sign-up gets its data back instead of an
      // empty account that could replace the backup.
      if (!(await checkEmailExists(email))) markAutoPulled(login.session.userId);
      router.push("/");
      return;
    }
    // Account was created successfully — only the immediate sign-in failed.
    // Dismiss the modal and fall back to the normal form (with its existing
    // error banner) instead of leaving the user stuck on it silently.
    setRecoveryCode(null);
    setError(t("Account created, but automatic sign-in failed: {reason} Please sign in below.", { reason: said(login.error) }));
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-4 py-12" style={{ background: T.ink }}>

      {/* Logo */}
      <div className="flex flex-col items-center mb-10">
        <Sovereign size={64} />
        <h1 className="text-3xl font-medium tracking-tight mt-4" style={{ color: T.text, fontFamily: "Spectral, Georgia, serif" }}>
          ESSA
        </h1>
        <p className="text-xs mt-1 tracking-widest uppercase" style={{ color: T.mute }}>
          {t("Earn · Spend · Save · Achieve")}
        </p>
      </div>

      {/* Card */}
      <div
        className="w-full max-w-sm rounded-2xl p-8 shadow-2xl"
        style={{ background: T.panel, border: `1px solid ${T.line}` }}
      >
        <h2 className="text-lg font-medium mb-1" style={{ color: T.text, fontFamily: "Spectral, Georgia, serif" }}>
          {confirming ? EMAIL_CODE.title : t("Create your account")}
        </h2>
        {!confirming && <p className="text-xs mb-7" style={{ color: T.mute }}>{t("Start tracking your financial journey")}</p>}

        {confirming ? (
          <div className="mt-5">
            <EmailCodeForm
              email={email.trim()}
              onConfirmed={(given) => void createAccount(given)}
              onOff={() => void createAccount(null)}
              onSkip={() => void createAccount(null)}
              onChangeEmail={() => setConfirming(false)}
            />
          </div>
        ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <Field label={t("Full name")} value={name} onChange={typing(setName)} placeholder={t("Your name")} autoComplete="name" />
          <Field label={t("Email")} type="email" value={email} onChange={typing(setEmail)} placeholder={t("you@email.com")} autoComplete="email" />
          {emailSyncedElsewhere && (
            <div
              className="rounded-xl px-4 py-3 text-xs leading-relaxed"
              style={{ background: T.brass + "18", border: `1px solid ${T.brass}40`, color: T.brass }}
            >
              {tx("This email already has synced data from another device. If that's you, {signIn} instead. A new account here won't be able to sync until that's resolved.", {
                signIn: <Link href="/sign-in" className="underline font-medium">{t("sign in")}</Link>,
              })}
            </div>
          )}
          <Field label={t("Password")} type="password" value={password} onChange={typing(setPassword)} placeholder={t("Min. 10 characters")} autoComplete="new-password" />
          <Field label={t("Confirm password")} type="password" value={confirm} onChange={typing(setConfirm)} placeholder="••••••••" autoComplete="new-password" />

          {error && (
            <div
              className="rounded-xl px-4 py-3 text-sm"
              style={{ background: T.coral + "18", border: `1px solid ${T.coral}40`, color: T.coral }}
            >
              {said(error)}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 rounded-xl text-sm font-semibold tracking-wide transition-all duration-150 mt-2 hover:opacity-90 active:scale-95 disabled:opacity-60"
            style={{ background: T.jade, color: T.ink }}
          >
            {loading ? t("Creating account…") : t("Create account")}
          </button>
        </form>
        )}

        <p className="text-xs text-center mt-6" style={{ color: T.mute }}>
          {t("Already have an account?")}{" "}
          <Link href="/sign-in" className="font-medium transition-opacity" style={{ color: T.brass }}>
            {t("Sign in")}
          </Link>
        </p>
      </div>

      <p className="text-[10px] mt-6 text-center max-w-xs" style={{ color: T.mute }}>
        {tx("By creating an account you agree to the {terms} and {privacy}.", {
          terms: <Link href="/terms" className="underline" style={{ color: T.mute }}>{t("Terms of Service")}</Link>,
          privacy: <Link href="/privacy" className="underline" style={{ color: T.mute }}>{t("Privacy Policy")}</Link>,
        })}
      </p>

      {/* Session 42 (item E): body-text size and colour, was text-[10px] in T.mute (small print). */}
      <p className="text-xs leading-relaxed mt-2 text-center max-w-xs" style={{ color: T.text }}>
        {/* Session 41 (item C): was "Your records are private to you.", true of this browser's copy only. */}
        {t("Each account's data is stored separately, encrypted in this browser. If you turn on backup, a new account's copy on our server is encrypted on this device first, so our server can't read it.")}
      </p>

      {/* Not beside the code or the recovery code: changing it reloads the page, and both would be lost. */}
      {!confirming && !loading && !recoveryCode && <LanguageNames />}

      {recoveryCode && <RecoveryCodeModal code={recoveryCode} onContinue={finishSignUp} />}
    </div>
  );
}
