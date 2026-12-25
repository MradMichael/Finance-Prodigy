# Quick cash logging

Owner's pick (23 Dec 2026): "All three", from the ESSA deep dive's top three picks; this is feature 1, "Quick cash
logging": one tap to a cash entry, and an optional evening nudge, because in a cash month the biggest error is the
entry nobody typed.

## What it is

Three ways in, all to the same place: My Finances' Log an entry, a fresh form, **Cash** picked, dated today, the
currency as last used, and the amount box focused so the keyboard is up. Nothing is saved until "+ Add entry", so every
check the form already makes (the lira mistyped-entry question, trips, the rate) still runs.

1. **"+ Log cash" on Home**, in the header.
2. **A home-screen shortcut, "Log cash"**, in the web app's manifest: on Android, a long press on the installed ESSA
   icon offers it. It opens `/?log=cash`; the page takes the query off the address so a reload doesn't open it again.
3. **An evening nudge on the phone app**, its own switch under "Reminders on this phone" (off by default, shown only
   while reminders are on): at 8 PM on each of the next 7 evenings, "Spent any cash today?" / "Tap to log it in
   ESSA.", left out today once a cash entry is logged today. Like the other reminders it names nothing and shows no
   amount, and it's rebuilt whenever Home opens. Tapping it opens the cash entry.

## Not in this PR

- A shortcut on the **phone app's own** icon: Android reads those from the app, and passing the tap to the page needs
  the Capacitor App plugin, a new package. Left for later, on your word.

## Storage

None in the data: no schema change, no backup or sync change. The nudge's switch is one key per device
(`essa_cash_nudge_<user>`), beside the reminders' own.

## Tests (first, failing)

- lib/cashEntry.test.ts: the ask, the shortcut's address taken once, other queries kept, the manifest shortcut, the
  page and Home wired.
- components/InputPanel.quick-cash.test.tsx: each ask clears the form, picks Cash, dates it today and focuses the
  amount, saving nothing; an ask made before the form is on the page counts; Home's button asks.
- lib/phoneReminders.test.ts: no nudge unless switched on; 7 evenings at 8 PM; today left out after a cash entry or
  after 8 PM; a card entry doesn't count; the switch needs reminders on; a tap on the nudge asks, another doesn't.
- components/PhoneRemindersSetting.test.tsx and components/usePhoneReminders.test.tsx: the switch, and the plan and
  the tap listener wired.

## Wording (drafts for the owner's word)

"+ Log cash", "Log cash" (shortcut), "Evening nudge to log cash", "At 8 PM: "Spent any cash today?" Skipped on a day
you've already logged cash.", "Spent any cash today?", "Tap to log it in ESSA.", and the What's new lines "New: "+ Log
cash" on Home opens a cash entry for today in one tap." and "In the phone app, an evening nudge at 8 PM can remind you
to log cash."

## Size

One PR: lib/cashEntry.ts, a few lines in page.tsx, InputPanel, FinancialDashboard, phoneReminders,
usePhoneReminders and PhoneRemindersSetting, the manifest, What's new, tests and this plan.
