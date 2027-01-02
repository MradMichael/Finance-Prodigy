# ESSA in French and Arabic

ROADMAP Phase 8. Owner, 1 Jan 2027: "Plan Arabic", "Build the fix" (part 1), then "I want to have the choices in the setting
like the theme strictly the default will be English [...] when French and Arabic are add it both we can proceed with getting
them both live together", and "Start now" for the rest. Each part going live is its own yes.

## The order

| Part | What | Status |
| --- | --- | --- |
| 1 | Arabic digits work in every number box | live, 1 Jan 2027 |
| 2 | The language setting, figures and dates for each language, right-to-left layout | live, 1 Jan 2027 |
| 3 | Home, entries, Transactions, Budget, Setup, My Finances | live, 2 Jan 2027 |
| 3b | A Languages page in the admin, where the owner reads every line and changes one himself | the small version live, 2 Jan 2027; the full one in three draft pull requests |
| 4 | The other screens | in draft pull requests, one for each of six batches: Goals, Debts, Recurring and Money you lent, Balance Check and Currency, Statistics, Day by day, Yearly costs, Can I afford it and Wishlist, Projections and the Monthly report, Trips, then Categories and Your story |
| 5 | Sign-in, Profile, backup, errors, About | in draft pull requests: backup, the password and this device; Profile; Home's notices; sign-in, recovery, the error page and About; sign-up and the emailed code, with the email itself |
| 6 | Reminders, the monthly report's picture, the printed report, the loan message | in a draft pull request |
| 7 | Privacy, Terms, Security, account deletion | in a draft pull request: translations that say the English page decides, kept out of the Languages page |
| 8 | The language choice shows in Profile | in draft pull requests: the browser tab's title, the choice and its What's new line, then the three names under sign-in and sign-up, where Profile can't be opened yet. Goes live only with every part above, sign-up included |

Until part 8 nobody sees a half-translated app: the choice is out of sight, and everyone is in English. What's new lines written from then on are in all three languages;
the ones before stay in English.

Kept throughout: no figure changes with the language, what a person typed stays as typed, and the titles ESSA saves itself
("Goal: Car") stay as they're stored, since `lib/goalsPaid.ts` counts older goal payments by that word.

## Part 1: Arabic digits

### What's wrong

A phone set to Arabic can send ٠ to ٩, with its own decimal mark ٫, thousands mark ٬ and comma ،. Every amount box kept only
0 to 9, "." and ",":

| Typed | Kept | Should be |
| --- | --- | --- |
| ١٢٥ | nothing | 125 |
| 12٫50 | 1250 | 12.50 |
| ١25 | 25 | 125 |

### The rule

`client/lib/digits.ts`, before anything else reads the text: an Arabic digit (٠ to ٩, and ۰ to ۹) is its 0 to 9, ٫ is a
decimal point, ٬ and ، are commas, and the invisible marks that set a text's direction go. What's left is read as it always
was, by the rule in [decimal-comma](decimal-comma.md).

The box shows 0 to 9 as the digits are typed, so what's saved is what's seen, and the caret stays where it was.

### The changes, one behaviour each

1. **Amounts:** the amount box (`MoneyInput`) and the shared reader (`parseAmount`), which also reads an added currency's rate.
2. **The other number boxes:** dates, a card's last 4 digits, and the nine boxes that were `type="number"` (salary, payday, safety
   net, the lira rate, a debt's balance and APR, Projections' amount). Those nine are text boxes now (`NumberInput`),
   because `type="number"` follows the browser's language. They lose the small mouse arrows on a computer; the up and down keys
   still step the figure.

Figures saved before this aren't changed: ESSA can't tell a misread amount from a real one. No stored data, schema or server
change.

### To check on a phone

jsdom has no keypad, so what a given phone sends is checked by hand, once this is live: on a phone with an Arabic keyboard, type
١٢٫٥٠ as an amount, leave the box, and it reads 12.50.

## Part 2: the groundwork

### The setting

Kept on the device like the colour theme (`lib/language.ts`), never in the backup. English always, until someone chooses
another: the phone's own language is never followed.

### The words

The English sentence stays in the code and is the key to its French (`lib/words/fr.ts`) and Arabic (`lib/words/ar.ts`), through
`t`, `tn` for a count and `tx` for a sentence with an element in it (`lib/words.ts`). So the English app and its tests read as
they do today, and a sentence with no translation shows in English. Each language is a file of its own, which an English screen
never downloads. `lib/words-in-code.test.ts` fails when a sentence has no French or no Arabic, when a part of it (`{amount}`)
is missing, or when it's asked for before the words are here.

### How a page opens in another language

The pages are built once, in English. `components/LanguageGate.tsx` leaves the built page alone until the words are here, then
puts a fresh one in its place, so no screen renders in English first or runs twice. The built page is out of sight meanwhile,
for 8 seconds at most, and words that never arrive leave the page in English.

### The changes, one behaviour each

1. **The setting and the words**, with Profile's own card as the first sentence translated.
2. **Figures and dates** written the way each language writes them.
3. **Right-to-left layout** for Arabic.

### Figures and dates

Every figure and month name comes from `lib/figures.ts`, made in English first and then set out for the language with the same
digits: `1 500,50 $` and `89 500 LL` in French; in Arabic the digits 1, 2, 3, held together as one piece, since "-$1,500" inside
right-to-left text shows as "$1,500-", and the lira as ل.ل. Dates stay day/month/year. Amount boxes read what's typed the same way
in every language. `lib/figures.test.ts` compares the digits and fails a file that formats its own.

### Right to left

The screens name the side a line starts or ends on, never left or right (`lib/right-to-left.test.ts`), so Arabic turns them around
with `dir="rtl"` on the page alone. What doesn't turn is in `globals.css`: figures, addresses and passwords being typed, a date's
boxes, and charts, whose time runs left to right. Arabic gets the phone's own font with normal spacing. A name inside an Arabic
sentence is held apart, so an English one can't pull the words beside it.

## Part 3: the daily screens

One pull request for each batch: the menus and Overview, adding an entry and My Finances, Transactions and Budget, Setup.

### How it's worded

The money words come from the owner's word list. French says "vous", and nothing in it depends on whether the reader is a man or a
woman. Arabic is simple written Arabic for the same reason: no orders and no he or she forms, so "Save" is "حفظ" and "You spent" is
"أنفقت". A month and a pay cycle take different words around them, so phrases like "this month" are whole (`lib/phrases.ts`).

### How it's checked

`components/daily-screens.languages.test.tsx` and `components/transactions-budget.languages.test.tsx` draw each screen in English, French and Arabic for a few made-up accounts
(`lib/everyWord.fixture.ts`) and fail on any English left, in the text or in what a screen reader hears, and on a place left
unfilled. `lib/dashboard-languages.test.ts` does the same for what the Overview says from the figures. Notes about the account and
backup that open on Home wait for part 5.

## Part 3b: the Languages page

Owner, 1 Jan 2027: "How the language are monitored as an admin can I check the library and change a level or a sentence for
example?", then the full version, built in two steps.

### The small version

`/admin/languages` (`components/LanguagesPage.tsx`), opened from the admin page: every line in the three languages, found by any
of them or by the place it shows, and a way to change its French or Arabic. A change is kept on that device (`lib/ownWords.ts`),
used in place of ESSA's own line there, and can be copied as text to go into the next version. English is read there, not changed:
it's the key to the other two.

A line can't be saved with a figure missing, doubled or misspelled, or with one of its counted forms empty, and the same rules run
again each time the words load, so a line that breaks them is ignored and the original shows. A change to a line whose English has
changed since is listed as not used any more.

`lib/words/places.ts` says where each line shows, in the order of `fr.ts` and `ar.ts`; `lib/ownWords.test.ts` fails when they
don't match.

### The full version

Publish sends the changed lines to everyone. The server checks that it's the owner before it takes them, a small table holds only
the changed lines, and each device asks for them in the background. The table on the live database and each step going live have
their own yes.

1. **The server's own check** (`server/src/lib/owner.ts`): the account `OWNER_EMAIL` names on the server, with the password
   proof its backup asks for. The admin page's check runs in the browser, where anyone can pass it. Every refusal reads the same,
   and wrong tries count toward the account's lock.
2. **The changed lines**: a table, `changed_words`, holding only what was changed (`server/src/lib/changedWords.ts`). The owner
   sends changes to `POST /api/words/publish`, all of them taken or none, each held to the page's rules. `GET /api/words/fr` and
   `/ar` give them to anyone, from the server's memory. A device in French or Arabic asks at most once an hour, in the background,
   and shows what it got the next time it opens (`client/lib/publishedWords.ts`). A device that can't ask keeps what it had.

3. **The Publish button** (`client/lib/publishWords.ts`), on the Languages page for the owner's account alone: one question, then
   every change on this device goes to everyone. A published line can be put back to the original the same way. People see a
   change within an opening or two. Published lines are copied into `fr.ts` and `ar.ts` now and then, so the two don't drift.

To put the full version live, each on its own yes: run the migration `20270102090000_add_changed_words` (one new empty table,
nothing else changes), set `OWNER_EMAIL` on Render, merge, and move the privacy page's date. Until the table is there the server
says it has no lines to give, and ESSA shows its own.
