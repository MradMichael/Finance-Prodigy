# Currencies, phase 7: finish what 9-N promised

**Status (2026-12-21):** the owner said "Build everything till the end" (21 Dec). 7a is built on `s106/currencies-7a-transfers-wishlist`; not merged.

**Asked:** on 2026-12-21 the owner asked to "work on all" of the open ESSA items, including planning ESSA beyond USD and LBP.

**Pillars:** Save and Spend. **Who it's for:** the owner first (savings in other currencies), then the diaspora users of Phase 2.

---

## 1. Where things stand (checked on `main` at 089c82c)

Phases 1 to 6 of the plan "ESSA beyond two currencies" (Claude Doc, rev 6) are merged and live: the currency list and rate map, one converter through USD, through-USD arithmetic, adding a currency on the Currency screen, entries, recurring items, debts, goals and assets in any of your currencies, exchanges into any of them, and the period close, Balance Check and split payment per currency.

What the approved Phase 9-N acceptance (docs/ROADMAP.md, Phase 9) still lists, and what a person holding a third currency still meets:

| Gap | Where | Today |
|---|---|---|
| Transfers between your own accounts | `TransferSection.tsx:150`, `buildTransferTx` | The currency toggle offers only USD and LBP |
| Wishlist | `WishlistScreen.tsx:143` | USD and LBP only; the "≈ $" line shows only for LBP |
| Rate history | `CurrencyScreen.tsx:159-400` | LBP only, from `lbpRateHistory` |
| Devaluation stress test | `CurrencyScreen.tsx:323-360` | LBP holdings only |
| Copy on the Currency screen | `CurrencyScreen.tsx:171, 266, 270` | Says "Lebanese Pounds" and "LBP or USD" even when you hold euros |

The stress test and per-currency rate history were 9-N sub-phase 5 in the September plan ("completes the acceptance criteria"). They were folded into phase 4a's plan and never built.

## 2. The plan: two parts, each its own PR, tests first

No schema change, no server change, no new synced field. A USD/LBP account sees no change in either part.

### 7a. Transfers and wishlist in any of your currencies

- **Transfers:** the toggle offers `ledgerCodes(financials)`. Both legs keep the one currency, as today. The amount limit uses `moneyMaxFor(code, lbpRate, rates)`. Transfers have never asked the mistyped-entry question, not even for LBP, so they still don't (adding it would change what a USD/LBP account sees).
- **Wishlist:** the toggle offers your currencies. The total counts each item at today's rate; an item in a currency with no rate is left out of the total and named (TODO 152's rule). The "≈ $" line shows for every non-USD item. "Save toward a goal" keeps the item's currency, as now.
- **RED first:** a EUR transfer writes two EUR legs with no `lbpRateAtEntry`; an AED wishlist item counts at the live AED rate; a currency with no rate is left out and named; a USD/LBP account's transfer and wishlist output is unchanged (golden check).
- **What's new line (draft):** "Transfers and the wishlist now take any currency you've added, not only dollars and lira."
- **Drafted wording:** "Not counted, no rate for its currency yet: Bag (EUR)."

### 7b. The Currency screen, one currency at a time

- A row of chips at the top: LBP plus each currency you added (none shown when you only have LBP, so a USD/LBP account looks the same).
- **Rate history** for the chosen currency: LBP keeps its per-cycle history exactly as now. Another currency shows its dated rate log, one line per month (the last rate in effect that month), with the change against the month before. Coral when it weakened against the dollar (more units per $1), jade when it strengthened, as today.
- **Stress test** for the chosen currency: what your accounts, assets and goals held in it would be worth in dollars at a worse rate. Slider from today's rate to 3x, step scaled to the rate (LBP keeps 500).
- **Copy:** the header and the holdings line name the chosen currency instead of "Lebanese Pounds" and "LBP or USD".
- **RED first:** EUR history built from a log with three rates over two months shows two lines and the right percentage; the EUR stress test at 2x halves the EUR holdings in dollars; a direction test (EUR at 0.92 moving to 1.10 is a weakening); LBP history and stress figures byte-identical.
- **What's new line (draft):** "The Currency screen now shows rate history and a stress test for each currency you hold."

## 3. Left out on purpose

- **Rates fetched from the internet:** ruled out by the privacy rule in `rate-staleness.md` (rates are always typed).
- **"Show figures in" a currency of your choice** (display only): worth its own plan after 7a and 7b. It touches Overview, Monthly report and the PDF, so it is bigger than both parts here together.
- **Lollars, trip budgets in the trip's currency, a cash currency becoming a ledger one from a chosen day:** no user has asked; they stay on the list.

## 4. Decisions for the owner

1. Build 7a then 7b, one PR each, stopping before every merge?
2. Non-LBP rate history by month (last rate of the month), since only LBP has per-cycle history?
3. The two What's new lines and the copy above are drafts.

## 5. Size and risk

About one session each. Risk is low: both parts read rates through the existing converter (`liveRateFor`, `toUSDOn`) and add no stored field. The one place a direction bug can get in is the stress test's percentage, which the direction test pins.
