# Money you lent (a new section)

Owner's ask (21 Dec 2026): "Can you work on all and suggest a new section in the app that might be beneficial", then,
on three ideas, "Build everything till the end". The third of the three, after Can I afford it? (PR 148) and Yearly
costs (PR 149).

## Why

Debts covers what you owe. Nothing covers what others owe you: a friend you lent $200, family you lent lira.

## What it is

A new screen, **Money you lent**, after Debts in the menu.

- **Add**: who, how much, dollars or lira, the day you lent it, and a note.
- **Each loan**: who, what's still owed of the amount (and paid back so far), since when, and how many days.
- **Paid back**: record an amount and a day; it adds up, and when nothing is owed the loan moves to "Paid back or
  closed". A repayment can't be more than what's owed.
- **Close it**: for a loan you won't chase (the rest is forgiven); it moves to "Paid back or closed" and can be reopened.
- **Delete**: removes it everywhere, as other deletions do.
- At the top: **Owed to you**, in dollars, with how many people. A loan whose amount is missing, or in a currency with no
  rate, is left out of the total and named.

## What it doesn't do (on purpose, for this first PR)

- It doesn't log entries: lending and being paid back don't touch your cash, cards, income or spending. You record the
  cash side yourself as today. Paybacks are never counted as income, since they aren't entries at all.
- It isn't in net worth. Both are on the improvements list for your word.

## Storage

- A new list on the account, `moneyLent` (lib/lent.ts), stored on the device, encrypted, and in the backup like every
  other list. Merged between devices like trips: item by item by id, a two-sided change to the later edit (named in the
  merge notice as "the money lent to <person>"), a deletion recorded so another device can't bring it back, cleared by
  Reset with the rest.
- Schema 18 -> 19, a step with nothing to move (the owner's rule: every change to how data is stored bumps the version).
- **Backup and sync impact**: once a device saves version 19, the server's schema floor stops an older ESSA build on
  another device from pushing over it; that device is told to reload ESSA to update, and its changes stay on it until
  then. Nothing changes on the server: it stores the encrypted copy and reads only its version number. No database
  migration, no Render or Vercel setting.
- Repayments live inside their loan, so if two devices record a repayment on the same loan before syncing, the later
  edit is kept and the merge notice names it. Noted, not solved here.

## Tests (first, failing)

- lib/lent.test.ts: owed and repaid, status, a repayment over what's owed refused, close and reopen, delete records a
  deletion, totals in dollars with lira converted and missing amounts named, edits stamped.
- Merge: two devices' loans both kept; a two-sided change to the later edit, named; a deletion holds; reset clears and
  records them; the version step 18 -> 19.
- components/screens/LentScreen.test.tsx: in the menu after Debts; add a loan; record a repayment; paid back moves it;
  close and reopen; the total.

## Wording (drafts for the owner's word)

Title "Money you lent", subtitle "Money others owe you, and what they've paid back.", "Owed to you", "Paid back",
"Close it", "Paid back or closed", and the What's new line "New: Money you lent keeps track of who owes you, and what
they've paid back."

## Size

One PR, after PR 149 merges: lib/lent.ts, LentScreen, localData (type, tombstones, version step, empty check), syncMerge
and syncSeen (the list beside trips), the merge notice noun, What's new, tests. The privacy page already covers it ("anything else you enter"); naming it there is owner-approved wording, so it stays for his word.
