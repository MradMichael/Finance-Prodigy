# Wishlist check (Can I afford it? on each wishlist item)

Owner's ask (23 Dec 2026): "Continue with the improvements", the five ideas left after Payday plan. This is the first:
"a 'Can I afford it?' button on each wishlist item, with the price filled in".

## What it is

Each wishlist item that isn't bought and has a price gets a **Can I afford it?** button. A tap shows, under the item,
the same one-payment answer as the Can I afford it? screen (PR 148), for that item's price:

- the sentence ("Yes. It fits in what's left this cycle." / "Not from this cycle. You'd need to save for it first." /
  "Not from this cycle, and nothing goes to savings each month yet.");
- one line with the figure that goes with it: what's left this cycle after it, or about how many months of your
  savings it takes.

A second tap hides it. Nothing is saved.

## How

The inputs the screen builds (left this cycle, bills still due, savings, safety net, goals) move into one helper,
`affordInputsFor` in lib/affordability.ts, so the screen and the wishlist use the same figures. The screen's behaviour
doesn't change. The page passes Home's figures to Wishlist as it already does for the screen. No income set: no button.

## Storage

None.

## Tests (first, failing)

- lib/affordability.test.ts: affordInputsFor builds what the screen used (bills before the next payday, the usual month,
  active goals).
- components/screens/WishlistScreen.afford.test.tsx: the button on an open item with a price; none on a bought item or
  one with no price; tapping shows the sentence and its figure; tapping again hides it; nothing is saved.

## Wording (drafts for the owner's word)

"Can I afford it?", the sentences above, "Left this cycle after it: $X", "About N months of your savings", and the
What's new line "Each wishlist item now has a Can I afford it? button."
