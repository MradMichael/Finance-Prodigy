// Who can read the backup, in the words every screen uses (docs/plans/backup-wording.md). Drafts for the owner's word.
//
// What's true: a device that holds the keys of both the password and the recovery code encrypts each copy before sending
// it. A device that doesn't (an account from before that, until it makes a new recovery code) sends it readable. So a screen
// that knows the device says which it is, and one that can't know the account says both.
import { later, t } from "./words";

/** The next copy this device sends. Null: not known yet, so nothing is said. */
export function backupPrivacy(encrypts: boolean | null): string {
  if (encrypts === null) return "";
  return encrypts
    ? t("Each copy is encrypted on this device before it's sent, so our server can't read it. Only your password or your recovery code opens it.")
    : t("This device can't encrypt the copy yet, so our server can read what it sends. To encrypt it, sign out, sign in again with your password, then tap Generate new recovery code in Profile.");
}

/** A copy already on the server: this device can't tell which kind it is. */
export const EARLIER_COPY = {
  get there() { return t("If the copy there now was sent before ESSA encrypted your backups, our server can read it."); },
  get kept() { return t("If that copy was sent before ESSA encrypted your backups, our server can read it."); },
};

/** Signed out: any account. */
export const BACKUP_ANY_ACCOUNT =
  later("is encrypted on your device first, so our server can't read it, except on an older account that hasn't made a new recovery code since ESSA began encrypting backups.");
