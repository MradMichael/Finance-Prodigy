// What our own server answers when it refuses, in the picked language (docs/plans/arabic.md, part 5). The server answers in
// English, and the code that reads an answer compares it in English, so a sentence is worded only where it's shown (`said`).
// serverMessages.test.ts checks this list against the server's own code.
import { later, tn } from "./words";

export const SERVER_MESSAGES: readonly string[] = [
  later("Too many requests. Please wait a few minutes and try again."),
  later("Too many sync requests. Please wait a few minutes and try again."),
  later("Sync is busy. Please try again."),
  later("Something went wrong on our side. Your data is safe."),
  later("Validation failed"),
  later("Malformed JSON in request body."),
  later("Invalid sync credentials for this account."),
  later("No sync data found for this account."),
  later("No backup found for this account."),
  later("Could not verify ownership of this account's sync data."),
  later("This account has no sync credentials registered yet. Push from an updated client first."),
  later("This account has no sync credentials registered yet. Nothing to verify against."),
  later("Your backup has changed since this device last synced. Use Merge to combine the two."),
  later("Your backup was saved by a newer version of ESSA, so this device has stopped syncing. Reload ESSA to update it. Until then, changes stay on this device."),
  later("This version of ESSA is out of date, so this device has stopped syncing. Reload ESSA to update it. Until then, changes stay on this device."),
  later("Your backup is now encrypted, and this device needs your password once to open it. Sign out and sign in again here. Your data on this device is safe."),
  later("Your backup is encrypted, and this version of ESSA is too old to change its password or recovery code. Reload ESSA to update it, then try again."),
];

const LOCKED = /^Too many failed attempts for this account\. Try again in (\d+) minutes?\.$/;
/** The one answer with a figure in it, a locked account's, is worded here; the others come back as they are. */
export function serverSays(error: string): string {
  const minutes = LOCKED.exec(error)?.[1];
  return minutes === undefined ? error
    : tn(Number(minutes), "Too many failed attempts for this account. Try again in {n} minute.", "Too many failed attempts for this account. Try again in {n} minutes.");
}
