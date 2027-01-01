import { t } from "./words";
/**
 * What replacing an older account's data key says (docs/plans/older-data-keys.md). In one place because each sentence is a
 * claim about what opens the data. Drafts for the owner's word.
 */
export const STRONGER_KEY = {
  get title() { return t("Stronger lock on this device"); },
  get intro() { return t("Your account was made before July 2026, when the key that locks your data here was made from your password. ESSA can replace it with a random one, so no password, not even an old one, can be used to work it out."); },
  get what() { return t("Type your password, then save the new recovery code. Your password and your data stay the same."); },
  /** The key is replaced, and the code that came with it was never confirmed as saved. */
  get codeIntro() { return t("You were given a new recovery code here, but it wasn't marked as saved. Without it, a forgotten password can't be reset."); },
  get codeWhat() { return t("Type your password to get another one, then save it."); },
  get button() { return t("Replace the key"); },
  get codeButton() { return t("Get a new recovery code"); },
  get busy() { return t("Working… keep ESSA open"); },
  get done() { return t("Done. A random key locks your data on this device now."); },
  get codeDone() { return t("Done. Your new recovery code is the one that works from now on."); },
  /** The backup's code came from another device, so it isn't replaced. */
  get sameCode() { return t("Keep the recovery code you have: it's the one your backup uses."); },
  get fingerprintOff() { return t("Fingerprint unlock is off until you turn it on again below."); },
  get wrongPassword() { return t("That isn't your password. Nothing was changed."); },
  get locked() { return t("Your session isn't fully unlocked. Sign out and back in, then try again."); },
  get notReplaced() { return t("ESSA couldn't replace the key on this device. Your data and your password are as they were. Try again later."); },
  get codeOnly() { return t("Your new recovery code works, but ESSA couldn't replace the key on this device. Your data is as it was. Try again later."); },
  get failed() { return t("Something went wrong. Your data is still here. Reload ESSA and try again."); },
  get homeTitle() { return t("Your data can have a stronger lock"); },
  get homeText() { return t("Your account is from before July 2026. In Profile, ESSA can replace the key that locks your data on this device. You'll need your password, and you'll save a new recovery code."); },
  get homeCodeTitle() { return t("Save a new recovery code"); },
  get homeCodeText() { return t("Your last new recovery code wasn't marked as saved. You can get another one in Profile."); },
  get openProfile() { return t("Open Profile"); },
  get notNow() { return t("Not now"); },
};
