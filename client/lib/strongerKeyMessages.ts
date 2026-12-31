/**
 * What replacing an older account's data key says (docs/plans/older-data-keys.md). In one place because each sentence is a
 * claim about what opens the data. Drafts for the owner's word.
 */
export const STRONGER_KEY = {
  title: "Stronger lock on this device",
  intro: "Your account was made before July 2026, when the key that locks your data here was made from your password. ESSA can replace it with a random one, so no password, not even an old one, can be used to work it out.",
  what: "Type your password, then save the new recovery code. Your password and your data stay the same.",
  /** The key is replaced, and the code that came with it was never confirmed as saved. */
  codeIntro: "You were given a new recovery code here, but it wasn't marked as saved. Without it, a forgotten password can't be reset.",
  codeWhat: "Type your password to get another one, then save it.",
  button: "Replace the key",
  codeButton: "Get a new recovery code",
  busy: "Working… keep ESSA open",
  done: "Done. A random key locks your data on this device now.",
  codeDone: "Done. Your new recovery code is the one that works from now on.",
  /** The backup's code came from another device, so it isn't replaced. */
  sameCode: "Keep the recovery code you have: it's the one your backup uses.",
  fingerprintOff: "Fingerprint unlock is off until you turn it on again below.",
  wrongPassword: "That isn't your password. Nothing was changed.",
  locked: "Your session isn't fully unlocked. Sign out and back in, then try again.",
  notReplaced: "ESSA couldn't replace the key on this device. Your data and your password are as they were. Try again later.",
  codeOnly: "Your new recovery code works, but ESSA couldn't replace the key on this device. Your data is as it was. Try again later.",
  failed: "Something went wrong. Your data is still here. Reload ESSA and try again.",
  homeTitle: "Your data can have a stronger lock",
  homeText: "Your account is from before July 2026. In Profile, ESSA can replace the key that locks your data on this device. You'll need your password, and you'll save a new recovery code.",
  homeCodeTitle: "Save a new recovery code",
  homeCodeText: "Your last new recovery code wasn't marked as saved. You can get another one in Profile.",
  openProfile: "Open Profile",
  notNow: "Not now",
} as const;
