# Change the password from Profile

Owner, 29 Dec 2026: "Start with security". The second of four (`stronger-passwords.md` is the first). Merge waits on his yes.

## Now

A signed-in person can change their password only through "Forgot password?" with the recovery code, which also gives them a
new code.

## What it does

Profile gets a Password section: the current password, the new one, the new one again. The recovery code, the data and the
backup stay. Other devices ask for the new password; what they hold stays, and the old password still opens it there.

1. The current password is checked on the device.
2. Everything the device will store is made: the new hash, the new lock on the data key (opened again and matched).
3. The server changes, with proof of the current password. An encrypted backup's lock for the password changes in the same
   write; its recovery lock isn't touched.
4. The device changes, in one write.

No table or column changes on the server.

## Stopped halfway

| Where | What's left |
|---|---|
| Before 3, or 3 refused | Nothing changed anywhere |
| 3's answer lost | Asked once more with the same request, which finds the change made. Still nothing: the device keeps the current password, and says to try again with the same new one |
| Between 3 and 4 (the app closed, storage full) | The device opens with the old password. Signing in with the new one finishes it: ESSA asks for the old one once and keeps everything |
| Another device uploads in between | The new lock is made again for the newer copy |

A request already on its way with the old password when it changes is a failure to try again, not "backup has stopped".

## Also

- With no backup on the server, only the device changes. The server is asked either way, because another device may have made
  a backup; so it needs a connection.
- Fingerprint unlock goes off with the old password's saved key, and the form says so.
- Another tab of the same browser, still open with the old password, is refused and stops backup for the device. The next
  sign-in here asks the server, once per change, and backup goes on. A device whose password really is out of date still
  sends nothing at a sign-in with it, so it can't add to the lock.
- An out-of-date app beside a changed account is told to reload or is refused, as today; it can't write the old password back.

## Tests

`server/test/change-password.test.ts` (the route), `server/test/change-password-devices.test.ts` (the app's own code against
the real server: readable, encrypted and no backup, a lost answer, the app closed halfway, offline, the other phone, the
recovery code), `client/lib/change-password.test.ts` (fingerprint, storage full, requests on their way),
`client/components/ChangePassword.test.tsx` (the form).
