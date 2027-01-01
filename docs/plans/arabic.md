# ESSA in Arabic

ROADMAP Phase 8. Owner, 1 Jan 2027: "Plan Arabic", then "Build the fix" for part 1. Parts 2 to 8 wait for his word.

## The order

| Part | What | Status |
| --- | --- | --- |
| 1 | Arabic digits work in every number box | approved, in draft pull requests |
| 2 | A language setting kept per device and not shown yet, Arabic plurals, right-to-left layout | not approved |
| 3 | Home, entries, Transactions, Budget, Setup, My Finances | not approved |
| 4 | The other screens | not approved |
| 5 | Sign-in, Profile, backup, errors, About | not approved |
| 6 | Reminders, the monthly report's picture, the printed report, the loan message | not approved |
| 7 | Privacy, Terms, Security, account deletion | not approved |
| 8 | The language choice shows in Profile | not approved |

Part 1 comes first because it's a fault in the English app too. The rest comes after the owner's own phone test, so that test
isn't done twice. Until part 8 nobody sees a half-translated app.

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
