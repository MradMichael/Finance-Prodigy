"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { signIn, getSession, updateDevicePassword, restartDeviceFromServer } from "../../lib/auth";
import { useTheme } from "../../contexts/ThemeContext";
import { useOnline } from "../../lib/useOnline";
import { Sovereign } from "../../components/EssaBrand";
import RecoveryCodeModal from "../../components/RecoveryCodeModal";
import Field from "../../components/form/Field";
import { LanguageNames } from "../../components/LanguageChoice";
import { SIGNED_OUT_ELSEWHERE, takeSignedOutNote } from "../../lib/signedOutElsewhere";
import { BACKUP_ANY_ACCOUNT } from "../../lib/backupWords";
import {
  DEVICE_UNLOCK, canOfferDeviceUnlock, deviceUnlockAccount, unlockWithDevice, turnOnDeviceUnlock,
  declineDeviceUnlock, wasDeviceUnlockDeclined,
} from "../../lib/deviceUnlock";
import { said, t } from "../../lib/words";

export default function SignInPage() {
  const router  = useRouter();
  const T       = useTheme();
  const online  = useOnline(); // PWA item 4: the offline note
  const [email,    setEmail]    = useState("");
  const [password, setPassword] = useState("");
  const [error,    setError]    = useState("");
  const [loading,  setLoading]  = useState(false);
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null);
  // Session 27, item 1 (owner; the prompts approved, merged in session 28): the server accepted a password this
  // device doesn't know (changed on another device). Prompt A asks for the previous one; prompt B,
  // "I don't remember it", explains starting from the backup before doing it.
  const [stale, setStale] = useState<null | "previous" | "restart">(null);
  const [previous, setPrevious] = useState("");

  // App plan item 3 (owner, 2026-12-12): in the phone app, a fingerprint or face in place of the password. Every
  // call below answers "off" on the website, so none of it shows there.
  const [unlockFor, setUnlockFor] = useState<{ userId: string; email: string } | null>(null);
  const [offerFor, setOfferFor] = useState<string | null>(null);
  const asked = useRef(false);
  const [signedOutHere, setSignedOutHere] = useState(false); // docs/plans/other-devices-sign-out.md

  useEffect(() => {
    if (getSession()) { router.replace("/"); return; }
    const signedOut = takeSignedOutNote();
    if (signedOut) { setSignedOutHere(true); setEmail((e) => e || signedOut); }
    const on = deviceUnlockAccount();
    setUnlockFor(on);
    if (on && !asked.current) { asked.current = true; void tryDeviceUnlock(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

  async function tryDeviceUnlock() {
    setError("");
    const r = await unlockWithDevice();
    if (r.ok) { router.push("/"); return; }
    setUnlockFor(deviceUnlockAccount());
    if (r.error) setError(r.error);
  }

  /** After a password sign-in: offer device unlock once per account, where the phone can do it. */
  async function afterPasswordSignIn(userId: string) {
    const on = deviceUnlockAccount();
    if (on?.userId !== userId && !wasDeviceUnlockDeclined(userId) && (await canOfferDeviceUnlock())) {
      setOfferFor(userId);
      return;
    }
    router.push("/");
  }

  async function answerOffer(turnOn: boolean) {
    if (!offerFor) return;
    if (turnOn) await turnOnDeviceUnlock();
    else declineDeviceUnlock(offerFor);
    router.push("/");
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(""); setLoading(true);
    await new Promise((r) => setTimeout(r, 300));
    const result = await signIn(email, password);
    setLoading(false);
    if (!result.ok && result.staleDevice) { setStale("previous"); return; }
    if (!result.ok) { setError(result.error); return; }
    // Older accounts get a recovery code the first time they sign in after
    // this feature shipped — show it once before continuing.
    if (result.recoveryCode) { setRecoveryCode(result.recoveryCode); return; }
    await afterPasswordSignIn(result.session.userId);
  }

  async function keepDeviceData(e: React.FormEvent) {
    e.preventDefault();
    setError(""); setLoading(true);
    const r = await updateDevicePassword(email, password, previous);
    setLoading(false);
    if (!r.ok) { setError(r.error); return; }
    router.push("/");
  }

  async function startFromBackup() {
    setError(""); setLoading(true);
    const r = await restartDeviceFromServer(email, password);
    setLoading(false);
    if (!r.ok) { setError(r.error); return; }
    if (r.recoveryCode) { setRecoveryCode(r.recoveryCode); return; }
    router.push("/");
  }

  const button = "w-full py-3 rounded-xl text-sm font-semibold tracking-wide transition-all duration-150 hover:opacity-90 active:scale-95 disabled:opacity-60";
  const errorBox = error && (
    <div className="rounded-xl px-4 py-3 text-sm" style={{ background: T.coral + "18", border: `1px solid ${T.coral}40`, color: T.coral }}>{said(error)}</div>
  );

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
        {stale === "previous" && (
          <form onSubmit={keepDeviceData} className="space-y-4">
            <h2 className="text-lg font-medium" style={{ color: T.text, fontFamily: "Spectral, Georgia, serif" }}>{t("Bring this device up to date")}</h2>
            <p className="text-sm leading-relaxed" style={{ color: T.mute }}>{t("Your new password works for your account. This device's data is still locked with the password it used before. Enter that password to keep everything saved on this device.")}</p>
            <Field label={t("Previous password")} type="password" value={previous} onChange={setPrevious} placeholder="••••••••" autoComplete="off" />
            {errorBox}
            <button type="submit" disabled={loading || !previous} className={button} style={{ background: T.brass, color: T.ink }}>{t("Keep this device's data")}</button>
            <button type="button" onClick={() => { setError(""); setStale("restart"); }} className={button} style={{ color: T.mute, border: `1px solid ${T.line}` }}>{t("I don't remember it")}</button>
          </form>
        )}
        {stale === "restart" && (
          <div className="space-y-4">
            <h2 className="text-lg font-medium" style={{ color: T.text, fontFamily: "Spectral, Georgia, serif" }}>{t("Bring this device up to date")}</h2>
            <p className="text-sm leading-relaxed" style={{ color: T.mute }}>{t("This device will start again from your backup on the server. Anything saved here that wasn't backed up is kept on this device, locked with the previous password, and isn't deleted.")}</p>
            {errorBox}
            <button type="button" onClick={startFromBackup} disabled={loading} className={button} style={{ background: T.brass, color: T.ink }}>{t("Start from the backup")}</button>
            <button type="button" onClick={() => { setError(""); setStale("previous"); }} className={button} style={{ color: T.mute, border: `1px solid ${T.line}` }}>{t("Back")}</button>
          </div>
        )}
        {offerFor && (
          <div className="space-y-4">
            <h2 className="text-lg font-medium" style={{ color: T.text, fontFamily: "Spectral, Georgia, serif" }}>{DEVICE_UNLOCK.offerTitle}</h2>
            <p className="text-sm leading-relaxed" style={{ color: T.mute }}>{DEVICE_UNLOCK.offerBody}</p>
            <button type="button" onClick={() => answerOffer(true)} className={button} style={{ background: T.brass, color: T.ink }}>{DEVICE_UNLOCK.turnOn}</button>
            <button type="button" onClick={() => answerOffer(false)} className={button} style={{ color: T.mute, border: `1px solid ${T.line}` }}>{DEVICE_UNLOCK.notNow}</button>
          </div>
        )}
        {!stale && !offerFor && (<>
        <h2 className="text-lg font-medium mb-1" style={{ color: T.text, fontFamily: "Spectral, Georgia, serif" }}>
          {t("Welcome back")}
        </h2>
        <p className="text-xs mb-7" style={{ color: T.mute }}>{t("Sign in to your account")}</p>
        {/* docs/plans/pwa.md, item 4: wording approved by the owner (session 52). It blocks nothing. */}
        {!online && (
          <p className="rounded-xl px-4 py-3 text-xs mb-4" role="status" style={{ background: T.brass + "14", border: `1px solid ${T.brass}40`, color: T.text }}>
            {t("You're offline. On a device you've signed in on before, your password works without a connection. Signing in on a new device needs one.")}
          </p>
        )}

        {signedOutHere && (
          <p className="rounded-xl px-4 py-3 text-xs mb-4" role="status" style={{ background: T.brass + "14", border: `1px solid ${T.brass}40`, color: T.text }}>
            {said(SIGNED_OUT_ELSEWHERE)}
          </p>
        )}

        {unlockFor && (
          <div className="space-y-2 mb-6">
            <button type="button" onClick={tryDeviceUnlock} className={button} style={{ background: T.brass, color: T.ink }}>{DEVICE_UNLOCK.unlock}</button>
            <p className="text-xs text-center" style={{ color: T.mute }}>{unlockFor.email}</p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <Field label={t("Email")} type="email" value={email} onChange={setEmail} placeholder={t("you@email.com")} autoComplete="email" />
          <Field label={t("Password")} type="password" value={password} onChange={setPassword} placeholder="••••••••" autoComplete="current-password" />

          <div className="text-end -mt-2">
            <Link href="/recover" className="text-xs transition-opacity" style={{ color: T.mute }}>
              {t("Forgot password?")}
            </Link>
          </div>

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
            style={{ background: T.brass, color: T.ink }}
          >
            {loading ? t("Signing in…") : t("Sign in")}
          </button>
        </form>

        <p className="text-xs text-center mt-6" style={{ color: T.mute }}>
          {t("No account yet?")}{" "}
          <Link href="/sign-up" className="font-medium transition-opacity" style={{ color: T.jade }}>
            {t("Create one")}
          </Link>
        </p>
        </>)}
      </div>

      {/* A1, app readiness (owner, 2026-11-05): the same size and colour as sign-up's caveat (text-xs, main
          text colour), was text-[10px] in T.mute. */}
      <p className="text-xs leading-relaxed mt-8 text-center max-w-xs" style={{ color: T.text }}>
        {/* A1, app readiness (owner-approved wording, 2026-11-05): was "Your data is stored privately in your
            browser. Connect a database to sync across devices.", a note to a developer. */}
        {t("Your data is encrypted and stored in this browser. It's copied to our server only if you turn on backup. That copy {privacy}", { privacy: said(BACKUP_ANY_ACCOUNT) })}
      </p>
      {/* Its own line, at least 44 px tall to tap (owner, 2026-11-05); it was inline in 10 px text, about 12 px tall. */}
      <Link
        href="/privacy"
        className="flex items-center justify-center px-3 text-xs underline hover:opacity-80"
        style={{ color: T.text, minHeight: 44 }}
      >
        {t("How your data is stored")}
      </Link>
      {!stale && !offerFor && <LanguageNames />}

      {recoveryCode && (
        <RecoveryCodeModal code={recoveryCode} onContinue={() => router.push("/")} />
      )}
    </div>
  );
}
