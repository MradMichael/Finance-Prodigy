/** What confirming an email address says (docs/plans/email-code.md). Drafts for the owner's word. */
const howLong = (seconds: number): string => {
  if (seconds > 2 * 60 * 60) return "until tomorrow";
  if (seconds > 90) return `about ${Math.ceil(seconds / 60)} minutes`;
  return `${seconds} second${seconds === 1 ? "" : "s"}`;
};

export const EMAIL_CODE = {
  title: "Check your email",
  sending: (email: string) => `Sending a code to ${email}…`,
  sent: (email: string) => `We sent a 6-digit code to ${email}. It works for 15 minutes. If you don't see it, look in your spam folder.`,
  label: "6-digit code",
  confirm: "Confirm",
  confirming: "Checking…",
  again: "Send another code",
  changeEmail: "Change email",
  skip: "Skip for now",
  skipNote: "Without it, ESSA works on this device. It asks again when you turn on backup.",
  sixDigits: "The code has 6 digits.",
  wrong: (triesLeft: number) =>
    triesLeft > 0 ? `That isn't the code. You have ${triesLeft} ${triesLeft === 1 ? "try" : "tries"} left.` : "That isn't the code, and it no longer works. Send another one.",
  expired: "That code no longer works. Send another one.",
  wait: (seconds: number) => `Too many codes or tries. Wait ${howLong(seconds)}, then try again.`,
  unavailable: "ESSA can't send codes right now. Try again later.",
  notSent: "ESSA's server didn't answer, so a code may not have been sent. Try again in a minute.",
  notChecked: "ESSA's server didn't answer. Try again in a minute with the same code.",
  /** Before a backup starts. */
  backupTitle: "Confirm your email to start backup",
  backupWaits: "Backup hasn't started. It starts once you confirm your email. Your data is safe on this device.",
  open: "Confirm email",
  /** In Profile. */
  profileTitle: "Confirm your email",
  confirmed: "Confirmed",
  notConfirmed: "Not confirmed yet. A code sent there shows that the address is yours. Your sign-in and your backup work either way.",
  notNow: "Not now",
} as const;
