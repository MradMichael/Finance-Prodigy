# A new password signs out the other devices

Owner, 29 Dec 2026: "Start with security". The third of four, after `change-password.md`. Merge waits on his yes.

## Now

After a password is changed or reset, the server refuses the other devices' old one. They stop backing up and say so, but
stay open on everything they hold until someone signs out there.

## What it does

When the server refuses a device that has synced this account before, ESSA signs it out:

- what it's saving is stored first, then the data key leaves the tab, fingerprint unlock goes off and the phone's reminders
  are cleared;
- the sign-in page says why, with the address filled in.

Nothing stored on the device is removed. Signing in with the new password asks for the old one once and keeps everything,
backed up or not, as today. The old password still opens the device, without backup: a person is never locked out of their own
data by this, and a device is refused at most once, so it can't be signed out again and again.

## When it can't

- The device has to be online with backup on, and ESSA open: that's when it asks the server. One that's offline, or that
  never backs up, isn't told. 
- What the device holds can still be opened there with the old password. ESSA has no way to reach into it.
- An app from before this stops backing up and says so, as now.

It leaves a device signed in when the password was never the account's there (it hasn't synced), when the stop is only about
an encrypted copy, when storage can't keep the stop, and when the person was just asked and chose to stay signed in.

No server or database change.

## Tests

`client/lib/signedOutElsewhere.test.ts`, `client/app/page.signed-out-elsewhere.test.tsx`,
`client/app/sign-in/page.signed-out.test.tsx`, and `server/test/other-devices-sign-out.test.ts` (the app's own code against
the real server, after a reset and after a change).
