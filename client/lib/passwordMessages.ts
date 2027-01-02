import { said, t } from "./words";
/**
 * What changing the password says (docs/plans/change-password.md). In one place because each sentence is a claim about
 * which password works where. Drafts for the owner's word.
 */
export const CHANGE_PASSWORD = {
  get intro() { return t("Your recovery code, your data and your backup stay as they are. Your other devices will ask for the new password once they're online."); },
  get done() { return t("Your password is changed. Use the new one from now on, here and on your other devices."); },
  get fingerprintOff() { return t("Fingerprint unlock is off until you turn it on again below."); },
  get wrongCurrent() { return t("That isn't your current password. Nothing was changed."); },
  get tooShort() { return t("The new password must be at least 10 characters."); },
  get same() { return t("The new password is the same as your current one."); },
  get mismatch() { return t("The two new passwords don't match."); },
  get locked() { return t("Your session isn't fully unlocked. Sign out and back in, then try again."); },
  get unreachable() { return t("Your password wasn't changed, because the server couldn't be reached. Try again when you're online."); },
  /** It was sent and no answer came. The same change asked for again is taken as done if the server already has it. */
  get noAnswer() { return t("The server didn't answer. This device still uses your current password. Try again when you're online, with the same new password."); },
  get newerPassword() { return t("Your password wasn't changed. Your backup has a newer password than this device. Sign out and sign in here with that one first."); },
  get cannotOpen() { return t("Your password wasn't changed. Your backup is encrypted, and this device couldn't open it. Sign out and sign in again here, then try again."); },
  get damaged() { return t("Your password wasn't changed. ESSA couldn't read your backup on the server, so it can't give it a new password."); },
  refused: (reason: string) => t("Your password wasn't changed. {reason}", { reason: said(reason) }).trimEnd(),
  /** The server took it, then this device couldn't store it: signing in with the new one finishes it (staleDeviceCheck). */
  acceptedNotStored: (reason: string) =>
    t("Your backup has the new password, but this device couldn't store it. {reason} Next time, sign in here with the new password, and ESSA will ask for the old one once.", { reason: said(reason) }),
};
