# The screens say who can really read the backup

Found by the browser audit of 26 Dec 2026 (its problem 6). Owner, 26 Dec 2026: "Fix all five".

## What was wrong

Sign-up, sign-in, recovery, the backup question on Home and Profile all said the copy on the server "is not end-to-end
encrypted: the server can read it". Since the encrypted backup (`encrypted-backup.md`) that's no longer so for every account,
and the Security and Privacy pages say the opposite.

## What's true, checked in the code

- A device that holds the keys made from both the password and the recovery code encrypts each copy before sending it. The
  server stores it as it comes and can't open it. Every new account is like this from its first upload.
- A device that doesn't hold both sends the copy readable, as before. That's an account from before the encrypted backup, until
  someone signs in there with the password and makes a new recovery code.
- A copy already on the server can be of either kind. A device can't tell which without fetching it.

So neither "the server can read it" nor "only you can read it" is right for everyone.

## The change (client only)

- **Profile and the question on Home** look at this device's own keys and say which it is, and how to move to the encrypted
  kind if it isn't. Until that's known they say nothing about it.
- **A copy kept on the server** is described as readable if it was sent before ESSA encrypted the person's backups.
- **Sign-in and recovery**, where the account isn't known, say the copy is encrypted and name the exception.
- **Sign-up** speaks of a new account only.
- The sentences are in `lib/backupWords.ts`. The Security and Privacy pages already said this and are unchanged.

No screen promises more than the upload does: `components/backup-words.test.tsx` compares the answer with what the upload
itself would do.

## Not covered

- An address that already has a readable backup, signed up again on a new device: that device's recovery code isn't the
  backup's, so its uploads stay readable. Sign-up's sentence is about a new account, and Profile then says what's true.

## Wording (drafts for the owner's word)

Everything in `lib/backupWords.ts`, sign-up's sentence, and What's new: "Profile now says whether your backup is encrypted, and
how to encrypt it if it isn't yet."

No server change, no schema change, no data change.
