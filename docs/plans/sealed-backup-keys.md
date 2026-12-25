# The encrypted backup opens with the password and code you hold now

Owner, 25 Dec 2026: "Fix it now", after the audit found that an encrypted backup can become impossible to open.
Follows `encrypted-backup.md` (PR 160). Merge waits on his yes, after a fresh Neon backup branch.

## What was wrong

A password reset or a new recovery code changed the server's two credentials at once (`/relink`). The backup key,
wrapped under the old password and code, stayed on the server until that phone's next upload. If the phone was lost
first, nobody could open the copy: the server took only the new credentials, and the wraps opened only with the old.

The same end by other roads:

- A second phone's upload carried its own older wraps and put them back over newer ones.
- The server took a change and its answer was lost. The new code was never shown, and the old one was dead.
- A phone holding an out-of-date code could encrypt a readable copy under it.
- A code shown at sign-in (when the backup had none) was never registered with the server.

## The change

One rule: **the wraps on the server change only together with the credentials they answer to, in one write.**

1. **`/relink`, two steps when the copy is encrypted.** Without new wraps it changes nothing and answers 409
   `rewrap_needed` with the copy (the caller has just proved the recovery code). The app opens it, wraps the same
   backup key under the new password and code, and sends the wraps with the new tokens and the copy's time. The server
   stores all of it in one transaction, or none. A copy that changed in between is handed back to wrap again. An app
   that can't open the copy stops there, with nothing changed.
2. **The old code stays good until the new one is saved.** The server keeps the hash and the wrap of the code that
   proved the change (`previousRecovery`, inside the stored copy, never sent to a phone). It ends when the person
   confirms the new code (`/recovery-saved`, from the code's own dialog), or at the next upload that carries the new
   code. Until then a lost answer or a closed app costs nothing: the same code can be used again.
3. **A push can't change the wraps.** Over an encrypted copy it must carry the copy's own, else it's `stale_push`: the
   app merges, which takes the copy's wraps, and sends again. A device drops its own code when it no longer opens the
   copy.
4. **A first encrypted copy over a readable one** must come with the recovery code the server has registered, else 409
   `recovery_code_changed`, and that device goes on uploading as before.
5. **A code shown at sign-in** when the backup had none is kept for the next upload to register.

## Every place the keys change

| Where | What happens |
| --- | --- |
| New recovery code (Profile) | Code's wrap and token in one write; the password's wrap stays |
| Password reset, on a phone with the account or a new one | Both wraps and both tokens in one write |
| Password changed on another phone, typed here | Reads only; this phone takes the copy's wraps |
| Starting this phone from the server | Same |
| Sign-in on a new phone | Same; a code is registered only when there was none |
| Backup turned off with delete, then on again | A new copy, wrapped under what that phone holds |

## Older apps

No table changes, and the encrypted format is the same, so nothing stored has to be converted. An app from before this
change still opens an encrypted copy, and still uploads while its wraps are the copy's own. When they aren't, or when it
tries to change a password or code of an encrypted copy, the server refuses, changes nothing, and tells it to reload.
Readable copies work as before in every version.

A new app talking to a server from before this change (the minutes between the two deploys) behaves as today.

## Not changed

- A readable copy has nowhere to keep the old code, so a reset whose answer is lost still leaves the old code dead
  there. The new password signs in, and the data was never locked.
- Backup deleted and turned on again from a phone that never had the recovery code: the copy has no code registered
  until a phone that has it uploads. The password opens it.
- Signing up again on a new phone with an address that already has a backup, and the same password: that phone's own
  code isn't the backup's, encrypted or not. The backup's code and the password open it.
- The backup key itself isn't replaced when a password or code changes.
- Lose both the password and the recovery code, and nobody can open the copy.

## Tests (first, failing)

- `server/test/sealed-credentials.test.ts`: the app's own code against the real server, one test per case above.
- `server/test/sealed-copy.test.ts`, `log-lines.test.ts`: the server's rules on their own, older apps included.
- `client/lib/backupKey.test.ts`, `syncService.sealed.test.ts`, `auth.sealed-backup.test.ts`: what a device keeps, sends
  and says.

**Status:** in review (PR 185). Before the merge: a fresh Neon backup branch. Render deploys the server with it.
