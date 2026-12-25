# Fixes from the laptop test

Owner, 25 Dec 2026: "Fix all three", after a test of PRs 153 to 174 on his laptop. One pull request each, tests first.
None of them changes stored data, so no data download is needed.

## 1. "+ Log cash" picks Cash

**Found:** with a card used last, "+ Log cash" on Home and the home-screen shortcut opened the entry form on that card,
with no cursor in the amount. A cash entry then came off the card's account.

**Why:** My Finances isn't on the page while Home is. The ask is made first, the form appears after it, and the form only
acted on an ask made while it was already there.

**Now:** the form acts on an ask still waiting when it appears, then tells the page it has opened, which clears the ask.
Going back to My Finances later doesn't open a cash entry again.

**Tests:** `app/page.log-cash.test.tsx` (the real page: the button, the shortcut, the entry saved against cash, once per
ask) and `components/InputPanel.quick-cash.test.tsx`.

## 2. Old-rate warnings stay on Home

**Found:** Needs attention shows three lines, most urgent first. With three bills due, old-rate warnings weren't shown and
nothing said there was more.

**Now:** the three most urgent lines as before, then any old-rate warning not among them, then "Show 2 more" for the rest.

**Tests:** `lib/attention.test.ts` and `components/FinancialDashboard.attention.test.tsx`.

## 3. Phone layout

- **Overlaps at phone width:** on the wishlist, an item's buttons go under its name on a phone, and a long name wraps. In
  Money you lent, the date and the box beside it stack on a phone, as every other date row does (a date box needs about
  175 px, `components/date-field-layouts.test.tsx`).
- **Screens open at the top:** the page's scrolling area was kept from one screen to the next, so a screen opened as far
  down as the last one was scrolled. Changing screen now starts at the top; Log cash still brings its amount into view.

**Tests:** `components/date-field-layouts.test.tsx`, `components/screens/WishlistScreen.layout.test.tsx` and
`app/page.screen-top.test.tsx`.
