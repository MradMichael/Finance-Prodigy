# A code confirms the email address

Owner, 31 Dec 2026: "Build the free way". Building only: each merge, the database step and the server settings wait for his
yes. The words a person reads are drafts for his OK.

## Now

Signing up happens on the device. ESSA's server first hears of an account when its backup is turned on, and it takes the
address as given: nobody checks that it belongs to the person.

## What a person sees

**A new person.** After "Create account", ESSA emails six digits and asks for them. Then the recovery code, as today. The step
can be skipped, and ESSA works on the device without it. Backup asks for the code before it starts.

**Someone whose backup already exists.** Nothing stops and nothing is required. Profile shows whether the address is
confirmed, with a button, while backup is on, and What's new says it once.

**When something goes wrong**

| What happens | What the person can do |
|---|---|
| Wrong code | Try again: five tries for one code, then a new code |
| Code older than 15 minutes | Send another |
| Email doesn't arrive | Look in spam, send again after a minute, or go on without it |
| Mistyped address | "Change email" goes back to the form; no account has been made yet |
| Offline, or the server can't be reached | The account is made as today, without the step |
| The email service is down, or the day's emails are used up | ESSA says so; the account works on the device, and a new backup waits until a code can be sent. Backups that exist go on |
| The address already has a backup | The form says so, as today. A confirmed address doesn't open, replace or delete that backup: only its password or recovery code does |

## Where it's enforced

The server creates a backup row only for an address with a ticket. Signing in, reading, uploading over a backup that exists,
resetting and changing a password don't ask for one, so nobody can be locked out by it.

An app from before this, asked to start a new backup, is told to reload, as for any app that is too old.

## How

- `POST /api/auth/email-code` sends a code, `POST /api/auth/email-confirm` checks it and answers with a ticket,
  `GET /api/auth/email-code` says whether codes are on. No answer says whether an address has an account.
- The code is worked out from a random id under `LOG_EMAIL_KEY`. It isn't stored or logged.
- The ticket is signed under the same key, for one address, for a year. The app keeps it and sends it with its uploads. The
  server doesn't store it, so nothing is kept about someone who confirms and leaves backup off.
- `email_check` counts what was sent, under keyed hashes. Rows go after two days. For an account with a backup it also keeps
  that the address was confirmed, until the backup is deleted.
- Changing `LOG_EMAIL_KEY` ends the tickets; a person is asked for a code again only if they start a new backup.

| Limit | |
|---|---|
| To one address | one a minute, five in 24 hours |
| From one client address | twenty in 24 hours, because a mobile network puts many people behind one |
| In all | ninety in 24 hours, under Google's hundred |
| One code | five tries, 15 minutes |

A send that fails gives its count back. Someone determined could use up a day's ninety from several addresses; new backups
then wait until the next day, and nothing else is affected.

## Which free service

Checked on 31 December 2026, on each service's own pages.

| | Brevo | A Gmail address of ESSA's own, with a small Google script |
|---|---|---|
| Free emails a day | 300 | 100 |
| Own web address needed | For reliable delivery. Without one, Brevo swaps the sender for an address of its own, and says such mail may be marked as spam or refused by Microsoft | No: the mail really comes from Gmail |
| Before it works | A support request to switch on this kind of email | Two permissions in the new account |

So: the Gmail script (`server/email-script/Code.gs`). Its key can only send ESSA's own message with six digits to one address.
`server/src/lib/emailSender.ts` is the one file that knows the service, so another can replace it. Render's free plan blocks
email's own ports; this goes over https.

Google gives no promise about the hundred, and any new sender can land in spam at first.

## Pull requests, in order

1. The server part: codes, limits, the table, the script. Nothing calls it.
2. Sign-up asks for the code.
3. A new backup needs a confirmed address, on the server and in the app.
4. Accounts that already have a backup: Profile, and What's new.
5. The privacy page names the email service, and the security page no longer says that nobody else gets anything.

All of it stays off until the table exists and both settings are on the server.

## Going live

1. The owner makes the Gmail address and the script (below), and puts both settings on Render. The code running there doesn't
   read them yet, so nothing changes.
2. Run the migration `20261231080000_add_email_check` on production: one new empty table, no existing table touched.
3. Merge 1 to 5, with that day in `client/lib/legalDates.ts`. Codes are on from the first; each of the others works by itself.
4. He signs up with an address of his own that ESSA doesn't know, and turns backup on.

**To switch it off:** remove `EMAIL_CODE_URL` on Render. ESSA then asks nobody for a code, and new backups start as today.

## The owner's steps for the email account

1. Make a new Google account just for ESSA, for example with "essa" and "codes" in its name.
2. Signed in to it, open script.google.com and choose New project. Replace what's there with all of
   `server/email-script/Code.gs`, and save.
3. Pick `setUp` beside Run, press Run, and allow what it asks. Google warns that the app isn't verified, because it's his own.
   The log then shows `EMAIL_CODE_KEY`.
4. Deploy > New deployment > Web app. Execute as: Me. Who has access: Anyone. Deploy, and copy the address that ends in
   `/exec`.
5. In Render, on ESSA's server, Environment: add `EMAIL_CODE_URL` (the address) and `EMAIL_CODE_KEY` (the key). Save.

The key goes from Google's log to Render and nowhere else. If it's ever seen by someone, run `setUp` again and replace it.

## The email in French and Arabic

The app says the picked language when it asks for a code, for French and Arabic alone, and the server passes it to the script,
which has the words. Until the script in ESSA's Gmail is replaced, every email is in English. The owner's steps, which keep the
same address and key, so nothing changes on Render:

1. Signed in to ESSA's Gmail, open script.google.com and the project. Replace everything with the new
   `server/email-script/Code.gs`, and save. Don't run `setUp`: it would make a new key.
2. Deploy > Manage deployments > the pencil > Version: New version > Deploy.
3. In ESSA in Arabic, ask for a code with an address of your own.

## Tests

`server/test/email-code.test.ts` (codes, limits, tickets, off, what's written down), `server/test/email-sender.test.ts` (the
service's answers, and the script itself with stand-ins for Google's services). The sender in every test is a fake: no test
sends an email. The migration was run on an empty PostgreSQL 16 after the ones before it.

Not tested: a real email through Google, how long it takes, and whether it lands in the inbox at Gmail, Outlook or Hotmail.
