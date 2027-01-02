/** What confirming an email address says (docs/plans/email-code.md). Drafts for the owner's word. */
import { t, tn } from "./words";

export const EMAIL_CODE = {
  get title() { return t("Check your email"); },
  sending: (email: string) => t("Sending a code to {email}…", { email }),
  sent: (email: string) => t("We sent a 6-digit code to {email}. It works for 15 minutes. If you don't see it, look in your spam folder.", { email }),
  get label() { return t("6-digit code"); },
  get confirm() { return t("Confirm"); },
  get confirming() { return t("Checking…"); },
  get again() { return t("Send another code"); },
  get changeEmail() { return t("Change email"); },
  get skip() { return t("Skip for now"); },
  get skipNote() { return t("Without it, ESSA works on this device. It asks again when you turn on backup."); },
  get sixDigits() { return t("The code has 6 digits."); },
  wrong: (triesLeft: number) =>
    triesLeft > 0 ? tn(triesLeft, "That isn't the code. You have {n} try left.", "That isn't the code. You have {n} tries left.") : t("That isn't the code, and it no longer works. Send another one."),
  get expired() { return t("That code no longer works. Send another one."); },
  wait: (seconds: number) =>
    seconds > 2 * 60 * 60 ? t("Too many codes or tries. Wait until tomorrow, then try again.")
      : seconds > 90 ? tn(Math.ceil(seconds / 60), "Too many codes or tries. Wait about {n} minute, then try again.", "Too many codes or tries. Wait about {n} minutes, then try again.")
        : tn(seconds, "Too many codes or tries. Wait {n} second, then try again.", "Too many codes or tries. Wait {n} seconds, then try again."),
  get unavailable() { return t("ESSA can't send codes right now. Try again later."); },
  get notSent() { return t("ESSA's server didn't answer, so a code may not have been sent. Try again in a minute."); },
  get notChecked() { return t("ESSA's server didn't answer. Try again in a minute with the same code."); },
  /** Before a backup starts. */
  get backupTitle() { return t("Confirm your email to start backup"); },
  get backupWaits() { return t("Backup hasn't started. It starts once you confirm your email. Your data is safe on this device."); },
  get open() { return t("Confirm email"); },
  /** In Profile. */
  get profileTitle() { return t("Confirm your email"); },
  get confirmed() { return t("Confirmed"); },
  get notConfirmed() { return t("Not confirmed yet. A code sent there shows that the address is yours. Your sign-in and your backup work either way."); },
  get notNow() { return t("Not now"); },
};
