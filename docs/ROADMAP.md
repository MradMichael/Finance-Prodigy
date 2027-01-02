# ESSA — Development Roadmap

**Repository:** `MradMichael/Finance-Prodigy`
**Companion documents:** `docs/CLAUDE_CODE_BRIEF.md` (standards), `docs/AUDIT_2026-08.md` (findings), `docs/STAGING_ENVIRONMENT_RUNBOOK.md` (deferred infrastructure)
**Version:** 1.0 — August 2026

---

## 0. How to use this document

Place at `docs/ROADMAP.md`. Reference it at the start of a session alongside `CLAUDE_CODE_BRIEF.md`, which remains the authority on standards, definition of done, and standing rules.

### The governing constraint

**The owner's available time is unpredictable.** It depends on an active GCC job search that takes priority. A phase may start and then receive no attention for three weeks.

Every phase in this document is therefore designed to be **independently shippable**. At no point should `main` be left in a state where a feature is half-migrated, a data format is partially converted, or the app is coherent only if the next phase lands soon. If a phase cannot be completed in one working block, it must be broken into sub-phases that each satisfy this property before work begins.

The marker **SAFE STOP** appears at every point where work can halt indefinitely with the app in a consistent, shippable state.

### Standing rules (carried from the brief)

1. Present a plan and wait for approval before writing code.
2. Report before fixing. One concern per commit.
3. No unrequested refactoring.
4. Money math gets unit tests before modification.
5. Never invent a status — UNKNOWN with a reason is a valid answer.
6. Never mark a phase complete without the owner's confirmation.

### Rules specific to this roadmap

7. **Do not start a phase before its dependencies are marked complete.** Dependencies are stated explicitly and are not advisory.
8. **After the cohort launches, this ordering is provisional.** Real user behaviour outranks this document. If cohort feedback contradicts the sequence below, say so and propose a revision rather than following it.
9. **No feature work while a Launch Blocker is open.**

---

## Phase 0 — Loose ends

**Status:** ✅ **complete — 2026-08-18** · **Blocks:** cohort launch · **Stop-safe:** yes, after each item

Small, contained, no design decisions. Each is one commit on its own branch.

| # | Item | Source | Notes |
|---|---|---|---|
| 0.1 | Apply `roundMoney` to the two missed goal-contribution sites in `InputPanel.tsx` and `GoalsScreen.tsx` | Audit — money-precision pass | ✅ Done — `1315aec` |
| 0.2 | `/recover` copy: resetting a password does not sign you out on other devices | Approved earlier, verify whether it shipped | ✅ Done — had NOT actually shipped despite the earlier approval (verified by reading the deployed page before assuming); added `388b684` |
| 0.3 | Same notice wherever a password reset completes | Follows 0.2 | ✅ Done, same commit — form itself + the success-state modal via a new optional `note` prop, scoped so sign-up/first-migration-sign-in are unaffected |

**Acceptance:** `tsc` clean (245/245 tests), both builds clean. Merged to `main` in one push (`7898747`) and deployed — Vercel build `Ready`, all production aliases repointed, confirmed via `vercel inspect`.

**SAFE STOP — confirmed.** `main` is in a consistent, shippable state. Phase 1 may begin.

---

## Phase 1 — F1 Dual-currency (USD / LBP)

**Status:** ✅ COMPLETE — 2026-08-21. All five sub-phases (1.1-1.5) built, merged to `main`, and owner-verified live against the deployed build (Rule 6) · **Blocked:** cohort launch, now unblocked · **Depends on:** Phase 0
**This was the last Launch Blocker. It is complete.**

### Why this is pre-cohort

Every monetary record currently stores a bare number with no currency. Lebanese users earn, spend and save across two currencies with a volatile relationship; a single-currency model misrepresents their actual financial position.

The decisive argument for doing it now rather than later is migration scope. Today the production database holds **one real row** — the owner's. After the cohort, it holds ten or more, each encrypted client-side, each requiring a decrypt-transform-re-encrypt pass on a device the owner does not control, for data the user cannot manually verify if it silently goes wrong. Migrating one row is a contained task. Migrating ten strangers' financial records is a different category of risk.

### Design requirements

- Every monetary record stores: **amount**, **currency code**, and **the reference rate captured when the record was entered** (`lbpRateAtEntry`). **Correction, 2026-09-13:** that captured rate is stored but deliberately **not** used for conversion — see the requirement below and finding 2.4.90. It records the rate at the moment of *typing*, which for a backdated entry is not the rate that was in effect on the transaction's own date.
- A single configurable reference rate, defaulting to **89,500 LBP per USD**, stored as data — never in code.
- **Changing the reference rate must not retroactively alter past reports.** This is the requirement; it is met, and met by the *period* rate rather than a per-record one. `lbpRateHistory` records the rate in effect for each period and `valueForMonth` resolves a past record against the period it belongs to. **Corrected 2026-09-13** — this line previously read *"Historical records retain the rate at which they were entered"*, which described a mechanism that was never wired up and is, on inspection, the less accurate of the two: `withRate` captures the live rate at entry time regardless of the record's own date, so backdating an entry captures today's rate, while the period history gives the rate that actually applied. Owner's decision, 2026-09-13: no switch. See finding 2.4.90 for the full flow/stock reasoning and for the residual (a mid-month rate change still moves the *current* month's already-entered spend).
- Every displayed total states its currency. No unlabelled amounts anywhere.
- A user can enter in either currency and view any report in either.
- Grep for and eliminate any hardcoded `1500` or `15000` rate. The audit found three matches, all confirmed false positives — re-verify after this change.

### Migration requirements — read carefully

Stored data is encrypted client-side. A schema change is not a server-side operation.

- Add a **schema version marker** to the stored blob before any transform. Without it, a partially-migrated record is indistinguishable from an unmigrated one.
- The migration runs **on load, lazily, per device** — the same pattern as the recovery fix. No batch server-side transform.
- **Starting in 1.2, a load that migrates must also write the migrated result back to storage immediately, not defer to the next natural save.** 1.1's harness deliberately does not do this — with an empty migration table there's nothing yet for it to protect — but once 1.2 adds a real transform, load-migrate-without-persisting means what's on disk and what's on screen have silently diverged the instant migration runs: a crash, a closed tab, or a pull from another device before the next edit would read the stale, unmigrated bytes again, or push them to the server. This is a required part of 1.2's acceptance, not an optional follow-up.
- The migration must be **idempotent**. A device that syncs, migrates, and syncs again must not double-convert.
- **Untouched records default to USD.** Every existing amount is USD today; the transform is additive, not interpretive.
- Write a test that runs the migration twice over the same fixture and asserts identical output.
- Verify against a real export of the owner's own data — 42 transactions, 4 goals, 2 debts — before any deploy.

### Sub-phases — each independently shippable

| # | Sub-phase | Stop-safe after? |
|---|---|---|
| 1.1 | Schema version marker + lazy migration harness, no currency logic yet. **✅ COMPLETE — 2026-08-19.** Built and merged to `main`; the separate migration-chain-gap defect found while planning 1.2 closed on its own branch and merged (`5903f2d`). Owner's live-verification check against the deployed build, signed into the real account, confirmed per Rule 6: 42 transactions, 4 goals, 2 debts, debt payoff figures unchanged. | Yes — no behaviour change |
| 1.2 | Data model: currency code and rate on every monetary record, defaulting to USD. **✅ COMPLETE — 2026-08-20.** Built and merged (`8f4f408`); write-back-on-migration added to the 1.1 harness as required. Verified against the owner's real 42-transaction export (both as its own schemaVersion and forced to v0, to exercise the double-hop) — byte-identical dashboard totals before/after. Owner's live-verification check per Rule 6: write-back confirmed in a real browser against the deployed build (disposable account, real reload, decrypted straight from localStorage — `schemaVersion: 2`, `goals[0].currency: "USD"`, LBP transaction's `lbpRateAtEntry` correctly populated), plus the owner's own visible check against the deployed build, passed. | Yes — app behaves identically, model is richer |
| 1.3 | Reference rate as configurable stored data, with history. **✅ COMPLETE — 2026-08-20.** Landed via `72e7cc7` (single `DEFAULT_LBP_RATE` constant, no more duplicated `89500` literal). Owner confirmed (2026-08-20): the commit was authorized, and the rest of 1.3's requirements — configurable stored rate, historical records retaining the rate in effect at entry — were already built as groundwork during 1.2; deduplicating the literal was the only gap 1.3 still had to close. | Yes — no behaviour change |
| 1.4 | Entry in either currency. **✅ COMPLETE — 2026-08-21.** Built and merged (`40c24ab`, merge commit `7fd5266`). Currency picker on goal/debt creation, locked at creation; both critical currency-treatment bugs found in plan review fixed and tested (contribution-transaction currency, requiredMonthly/paceRatio split); every cross-record aggregation converted to USD at point of use; CurrencyScreen's exposure figure and copy corrected to include goals. `tsc` clean, 277/277 tests pass, both builds clean. Owner's live-verification check per Rule 6, against the deployed build: created an LBP goal, contributed to it — the contribution amount was correct, the card displayed `L£`, the quick-add suggestion was LBP-scale (not silently converted), and CurrencyScreen's exposure figure counted it. Passed. | Yes |
| 1.5 | Display and reporting in either currency, every total labelled. **✅ COMPLETE — 2026-08-21.** Built and merged (`f80fa48`, merge commit `fc2b12e`). A full sweep found exactly 5 gaps, all in the two files 1.4 deliberately left untouched (`printReport.ts`, `FinancialDashboard.tsx`); both now use `fmtCur`/USD-converted display consistently with every other screen. `tsc` clean, 279/279 tests pass, both builds clean. Owner's live-verification check per Rule 6, against the deployed build: Overview shows `L£` correctly; both PDF reports show converted `$` with no LBP leaking through; a large reconciliation check (L£10,000,000,000 = $111,732) matched exactly. Passed. **Incidental finding from the same check (2.4.23): the goal card's "Left" figure truncated at large LBP magnitudes — a display/CSS issue, not an arithmetic one. Fixed and deployed the same day (`1255ecd`), Target/Left now stack vertically, live-verified at 375px width.** | Yes — feature complete |

**Do not begin 1.2 before 1.1 is merged and verified against real data.**

**Acceptance:** owner's own 42 transactions survive migration byte-identical in value; double-migration test passes; no unlabelled amount anywhere in the UI; no hardcoded rate.

**SAFE STOP after each sub-phase.**

---

## Phase 2.5 — Recurring items: confirm-on-due, not live-estimated

**Status:** 🟡 built and merged, NOT complete — pending owner's live check (updated 2026-08-24) · **Depends on:** Phase 1 · **Blocks:** Phase 2 (cohort launch), Phase 3

**Progress so far, not a completion claim (Rule 6 — only the owner marks a phase complete):** 2.5.1 (schema v2→v3, `confirmCutoverDate`/`recurringId` fields), 2.5.2 (pure cycle logic — `dueCycles`/`isCycleConfirmed`/`isCycleOverdue`/`buildRecurringConfirmLog`), and 2.5.3 ("the flip" — every consumer switched from the live `monthlyEquivalent()` estimate to confirm-on-due, OVERDUE UI, confirm action on Overview + InputPanel, one-time migration notice) are all built, tested first, merged to `main`, pushed, Vercel `Ready`. Two related live bugs found and fixed along the way, both merged: `nextOccurrence` checking its `endDate`/`totalAmount` bounds at the wrong point (2.4.24), and `recurringPaidSoFar`'s totalAmount cap being calendar-elapsed-time based instead of confirmed-payment based (2.4.25) — full detail in `docs/AUDIT_2026-08.md`. **Owner is doing the live check on the deployed build directly (own data, own account) — this phase is not marked complete until that comes back.** 2.5.4 (cleanup: retire `monthlyEquivalent`/`lastPaidCycle`, resolve `normalizeSync.ts`, close 2.4.21/2.5.26 as obsolete) **partly started** (corrected 2026-11-09, session 45: this line read "not started").
- **`normalizeSync.ts`:** no longer written. The push route stopped calling `normalizeToTables` (2.4.132 step 1, `server/src/routes/sync.ts`), and only its account-deletion cleanup is still called. Removing the warehouse (2.4.132 steps 2–3) waits on the owner's decision. LB6 (2026-12-12, draft PR, not merged): the owner chose to keep the protected-domain accounts' rows for now, so the tables stay and the migration `20261212180000_lb6_remove_unprotected_warehouse_copies` removes every other account's rows. It runs only on the owner's yes.
- **`monthlyEquivalent`:** not retired. It is still called for months before an item's cutover (`historizedRecurringContribution`, `client/lib/localData.ts`).
- **`lastPaidCycle`:** not retired. It is still read (`isPaidThisCycle`).
- **Closing 2.4.21/2.5.26:** a matter for the audit doc, not re-checked here.

**Decided 2026-08-22, moved ahead of the cohort — reordered from the original "first thing after launch" decision, same day.** Not a display fix — a model change. Read-only investigation completed (not written up as a separate doc; findings summarized below since this is the durable planning record for the work).

**Why moved before launch, reversing the original call:** owner's explicit reason — the ledger should reconcile before anyone else uses it. The original post-launch placement was reasoned from the app's own perspective (this class of bug is already fixed, waiting costs nothing *technically*); moving it earlier is reasoned from trust — a cohort's very first experience of the app's numbers should be under the model that's actually going to stay, not one already known to drift from reality via an unstored live estimate. Everything below (the model itself, the rationale bullets on scope/sizing, and the three implementation decisions) is unchanged from the original entry — only the position in the sequence and its dependency on Phase 2 changed.

### The model change

Today, a recurring item's cost is estimated live on every render (`monthlyEquivalent()` in `client/lib/localData.ts`) and folded into spend totals, budget pace, the health score, and trend charts — whether or not a real transaction was ever logged for it. The only way it becomes a real `StoredTransaction` is the optional "Log payment" action.

The new model: a recurring item's due date prompts the user to confirm payment. On confirmation, it becomes a real `StoredTransaction` in the ledger — the only path in. Unconfirmed past its due date, it shows OVERDUE until resolved. No live estimate deducting from balances with no row behind it, ever.

### Scope and sizing (why this isn't a quick fix, regardless of timing)

- **Phase 1.4-sized.** A full sweep found `monthlyEquivalent()` feeding spend totals across 8 files (`computeDashboard.ts` — needs/wants/savings spend, health score, budget pace, rollover, trend chart, savings streak, alerts — plus `InputPanel.tsx`, `CategoriesScreen.tsx`, `CurrencyScreen.tsx`, `StatisticsScreen.tsx`, `TransactionsScreen.tsx`). Removing it is mechanical in most of those; the historical-months question below is not.
- **The owner's time is unpredictable** (the governing constraint stated at the top of this document) — a change this size still deserves a full, uninterrupted design pass; moving it earlier doesn't shrink the work, it just changes what's waiting on it.
- **The confirm/overdue UX is something real usage will keep refining.** How pushy an OVERDUE state should be, how many days of grace, what it looks like on a phone — pre-launch design gets this to a reasonable first version; **Rule 8** (below) still applies once the cohort is live and using it for real.
- **2.4.21 (the cross-month double-count bug this model obsoletes) is already fixed.** Its trigger required clicking "Log payment," a button no brand-new user presses in week one regardless of whether this ships before or after them — this was never itself an argument for either ordering, just a reason the *old* placement carried little near-term risk. The reconciliation argument for building it first stands on its own.

### Design decisions made ahead of implementation (recorded now, not re-litigated later)

- **Historical months never confirmed: backfill, not retroactive-overdue or retroactive-empty.** Checked what the app actually remembers today: `StoredRecurring.lastPaidCycle` is a single most-recent-cycle pointer, not a ledger — there is no historical confirmation record to preserve. Marking every pre-existing recurring item's past cycles OVERDUE would flood every existing user with meaningless noise (nobody's confirming last year's rent). Silently zeroing them rewrites historical spend/rollover/trend/streak data, against the precedent this project already committed to with `incomeHistory`/`lbpRateHistory`/`budgetRuleHistory` (past months judged against what was true then). **Backfill** — grandfather everything before the migration cutover as implicitly settled, enforce confirm-or-overdue only for cycles due after it — is the only option consistent with that precedent, and matches every other Phase 1 migration's own shape (schema version marker, migrate once, never reinterpret old data).
- **2.4.21 and 2.5.26 become obsolete-by-architecture when this ships, not carried forward as open fixes.** 2.4.21 (cross-month double-count) existed because a live estimate and an optional confirmed transaction had to stay reconciled via date-matching — this model removes the live estimate, so there's nothing left to reconcile. 2.5.26 (recurring spend excluded from Transactions' "All time" totals) was a question about summing a live, unstored estimate across all time — a confirmed recurring payment is a real transaction under this model and shows up in All-time totals the same as any other, no special-casing needed. Both findings should be closed as superseded, not re-verified against the new code.
- **`server/src/lib/normalizeSync.ts` gets fixed or explicitly abandoned as part of this, not left as-is.** Confirmed directly: this file (the currently-unused analytics warehouse, not the live app) has its own third, independent recurring-spend calculation — raw `rec.amount`, no pro-ration, referencing a `frequency`/`dayOfMonth` shape that doesn't match `StoredRecurring`'s real one. Doesn't affect anything live today, but a third parallel implementation of "what does recurring cost" is the same duplicate-logic risk already flagged in 2.4.22 — decide its fate deliberately when this is designed, don't just let it keep drifting.

**Requirements** (high-level; not designed yet)
- A recurring item's due date surfaces a confirm-payment prompt; confirming creates a real `StoredTransaction`.
- Unconfirmed past due: an OVERDUE state, visible somewhere a user will actually see it (Overview alerts at minimum).
- No code path computes a live, unstored monthly estimate into spend/budget/health/trend totals.
- Migration: pre-cutover recurring history backfilled as settled; schema version bump per the established harness pattern (see Phase 1.1).
- `normalizeSync.ts`'s recurring fact-table logic fixed to match the confirm-on-due model, or explicitly removed — not left silently stale.

**Acceptance:** a recurring item due today prompts for confirmation and only affects totals once confirmed; left unconfirmed, it reads OVERDUE, not silently deducted; an account with recurring history from before the migration shows no false OVERDUE backlog; 2.4.21/2.5.26 closed as obsolete in the audit doc.

**SAFE STOP.**

---

## Phase 2.6 — Emergency fund and debt balances become ledger-derived

**Status:** built and merged, NOT complete — pending owner's live check (updated 2026-08-28, same "Rule 6" gate as Phase 2.5) · **Depends on:** Phase 2.5 · **Blocks:** Phase 2 (cohort launch). **2.6.1/2.6.2 (data model, migration, derived-balance pure logic) merged, live. 2.6.3(a)/(b)/(c) (the flip, soft delete, edit-transaction UI) all merged together 2026-08-26 (`4a77742`), Vercel confirmed. 2.6.4 (shared `PaymentMethodPicker`, debt/goal payment-form gaps, `debtAdjustment`) all three steps merged 2026-08-27 (`22d2b1f`), Vercel confirmed. Phase 2.6 in full is now code-complete; not marked done until the owner's own live check confirms it on the real account (2.4.27 — the finding that started this phase — stays open until then).**
>
> **Deployment note, decided 2026-08-26:** flipping every *reader* to derived in (a), while the writers that still mutate the raw fields directly (`InputPanel.tsx`'s EF add/subtract checkboxes, `recordDebtPayment`, `SetupScreen.tsx`'s EF field) don't yet create linked transactions, makes those writers silently invisible once (a) alone is live — a user checks "add to EF" or records a debt payment and no number they can see moves. Owner's call: hold (a), (b), and (c) off production (reviewed separately, as three commits, but not merged to `main` individually) until all three are ready, then deploy together so no live account ever sits in the gap.
>
> **2.6.3(b) — soft delete, built 2026-08-26.** `StoredTransaction.deletedAt` (added in 2.6.1) is now live: "Delete transaction" in `InputPanel.tsx` stamps it instead of removing the row, with a brief inline confirmation ("Deleted — recoverable in Transactions," no expiry stated since retention is undecided). New `activeTransactions(transactions)` helper in `localData.ts` excludes soft-deleted rows; every normal read across the app (`computeDashboard.ts`'s totals/trend/rollover/streaks via one central filter at its own normalization step, plus each screen that reads `financials.transactions` directly — InputPanel, Categories, Currency, Goals, Journey, Statistics, `printReport.ts`, `ImportStatement.tsx`'s import-dedup check) now excludes deleted rows. `isCycleConfirmed`/`recurringPaidSoFar` filter internally, so a deleted recurring-confirm transaction correctly un-confirms its cycle with no special-case code anywhere that calls them. Recovery lives in `TransactionsScreen.tsx`: an always-visible "🗑 Recently deleted" pill (shows a count badge once non-zero, never hidden at zero) next to the existing search/filter row, toggling into a list of soft-deleted transactions each with a Restore button. Placement and copy were presented and approved before building, per the owner's explicit requirement that recovery be discoverable by someone who doesn't already know it exists. Live-verified end-to-end via a real browser session (Playwright against the local dev server + API): add → delete → toast → vanishes from Transactions and every total → appears in Recently Deleted with the right count → Restore → reappears everywhere. 393/393 suite, tsc clean, both builds clean, verified numerically invisible against the owner's real export (0 of 55 real transactions have `deletedAt` set, so the filter is a no-op today). **Retention decided 2026-09-01** — 30 days, auto-purged (scrubbed, not removed — see `purgedAt` and Phase 2.7's own updated design note above); no longer undecided as stated when this shipped.
>
> **2.6.3(c) — the remaining writers, built 2026-08-26.** `StoredTransaction.updatedAt` added (stamped on every write: create, edit, confirm, restore, soft-delete, import) — folded into this sub-phase's own data-model touch rather than deferred to Phase 2.7, since it's what makes that phase's edit-vs-edit merge resolution possible at all. `efAmount` widened to `number | null`, mirroring `cycleDate`'s undefined-vs-null distinction (owner's instruction): undefined = never linked, explicit null = deliberately detached, since 0 is a legitimate contribution someone might mean. `debtId` gets no equivalent sentinel (owner's confirmation: it has no fallback behavior to disambiguate, so a null carrying no information isn't added). InputPanel's EF checkboxes now reveal an editable amount field (blank = full transaction amount, typed = a partial one) and set `efAmount` on the created transaction instead of mutating `emergencyFundBalance` — what makes "$300 of this $325 payment came from EF" (2.4.27's exact case) enterable, not just theoretically representable. `recordDebtPayment` creates a real `debtId`-linked transaction via new `buildDebtPaymentTx`, with a bucket picker the owner required rather than a silent default (a minimum payment is a Need, a voluntary overpayment closer to Savings). `SetupScreen.tsx`'s EF field is reframed as "your real current balance": saving computes the delta against the live derived balance and creates one correction transaction via new `buildEfAdjustmentTx` (`amount: 0` deliberately, so a correction never moves a spend total, only `efAmount` does) — `emergencyFundOpeningBalance` is now write-once forever after its initial snapshot, same as `debt.openingBalance`. The edit-transaction form (`InputPanel.tsx`, both list sections) gains an Emergency Fund amount field and a Linked Debt dropdown, each with its own Detach/unlink action, mirroring the existing `cycleDate` Detach pattern. **Known gap, not built, flagged rather than silently skipped**: Edit Debt's Balance field is still read-only with no correction mechanism — `buildEfAdjustmentTx`'s "amount: 0, only efAmount carries the real value" trick doesn't transfer to debts, since `derivedDebtBalance` has only one field (`amount`) doing double duty as both "the linked value" and "what counts toward spend," so a debt-only equivalent would need either accepting a phantom spend-total entry or a new schema mechanism — deferred, not decided. Tests-first throughout (`buildDebtPaymentTx`/`buildEfAdjustmentTx`, tested against the exact 2.4.27 scenario). Live-verified end-to-end via a real browser session: partial EF draw, debt payment with a picked (non-default) bucket, editing a transaction to link then detach both EF and a debt, confirming the derived debt balance moves and reverts correctly each time. 400/400 suite, tsc clean, both builds clean, verified numerically invisible against the owner's real export.

### Context

Found live, in normal use, not by audit sweep (`docs/AUDIT_2026-08.md`, finding 2.4.27, re-rated Launch Blocker): the owner paid a real $325 debt, $300 sourced from the emergency fund. There is currently no way to record that as a transaction without something breaking — tag it "pay from EF" and it can't also link to the debt it paid down or represent a partial ($300 of $325) source; log it untagged and it silently double-counts as ordinary NEEDS/WANTS spending on top of the balance changes that already happened through a different path; record it via the debt's own "pay" action and it creates no transaction at all, so the EF portion is invisible. **Every path forces a choice between correct balances and a visible, accurate ledger row.** The owner chose correct balances — a real $325 payment has zero transaction record, and (confirmed by direct code read) is unrecoverable: `StoredTransaction` has no soft-delete/tombstone, no `createdAt`, and neither the client (`localStorage`, single-key overwrite) nor the server (`POST /push`, a Postgres `upsert` overwriting one column) keeps any history.

This is the same root defect Phase 2.5 was built to eliminate for recurring items (2.4.21: two parallel, unlinked sources of truth for "did this happen") — `emergencyFundBalance` and `debt.balance` are stored numbers nudged by a side effect of a different action (`InputPanel.tsx:254,257` for EF; `:352-367`'s `recordDebtPayment` for debts), with no ledger entry that can be inspected, edited, or reversed. A cohort user will hit this the first time they pay a debt from savings, and most won't notice which side of the tradeoff they landed on.

### The key design insight: EF and debts are just TrackedBalances

This app already has a structure that's immune to this exact bug: `TrackedBalance.expected` (`computeDashboard.ts`) is genuinely *derived* — recomputed from the live transaction list every time, never stored-and-mutated. That's precisely why 2.4.27/2.4.28 don't extend to tracked balances (checked directly this session). The fix isn't "add a link and hope edit/delete remember to reverse it" — it's to stop storing `emergencyFundBalance`/`debt.balance` as mutable fields at all, and derive them from the ledger the same way `expected` already works: an opening balance plus every linked transaction since.

### Data model (Sub-phase 2.6.1)

- **`StoredTransaction.createdAt?: string`** — new. Separates "when this was entered" from `date` ("when it happened"), per owner's explicit ask.
- **`StoredTransaction.deletedAt?: string`** — new. Soft-delete/tombstone: "Delete transaction" stamps this instead of removing the row; every normal read (spend totals, lists, derived balances) filters `deletedAt == null`; a "recently deleted" view makes it recoverable. Directly closes the "delete-and-redo is the only correction path, and it destroys data" gap.
- **`StoredTransaction.debtId?: string`** — links this transaction to the debt it paid down. v1 keeps it simple: the transaction's full `amount` applies to that one debt; a payment split across multiple debts is two transactions (same pattern already recommended for the dual-currency-single-transaction backlog item).
- **`StoredTransaction.efAmount?: number`** — signed; positive = this transaction also added to EF, negative = also drew from EF. Replaces the `txAddToEF`/`txFromEF` checkboxes' side-effect with a real, inspectable field on the transaction itself. Critically, `|efAmount|` can be *less* than the transaction's own `amount` — this is what makes "$300 of this $325 came from EF" representable on one real transaction instead of forcing a choice.
- **`emergencyFundOpeningBalance`** (on `LocalFinancials`) and **`StoredDebt.openingBalance`** — migration snapshots the current `emergencyFundBalance`/`debt.balance` values into these, exactly Phase 2.5.1's backfill shape: nothing retroactive, the balance a user already saw doesn't change, only movements from the migration point forward go through the new mechanism.
- Migration step follows the established shape (`addRecurringConfirmModel` in `localData.ts` as the direct precedent) — schema version bump, non-clobbering.

### Pure derivation logic (Sub-phase 2.6.2)

Tests-first (Standing Rule 4 — this is money math), siblings of Phase 2.5's own pure functions:
- **`derivedEfBalance(data)`** = `emergencyFundOpeningBalance` + sum of `efAmount` over every non-deleted transaction.
- **`derivedDebtBalance(debt, transactions)`** = `debt.openingBalance` − sum of `amount` over every non-deleted transaction where `debtId` matches.

Ships unwired, same discipline as 2.5.2 — proven correct in isolation before 8+ screens depend on it.

### The flip + edit-transaction flow (Sub-phase 2.6.3)

Every direct reader/writer of `emergencyFundBalance`/`debt.balance` switches together, atomically, same reasoning as 2.5.3 (a mix of derived and stored readings across screens would disagree with each other exactly the way this whole phase exists to prevent): `SetupScreen.tsx`'s manual EF field becomes an opening-balance-adjustment transaction; `InputPanel.tsx`'s EF checkboxes and `recordDebtPayment` become transaction-creation with `efAmount`/`debtId` set instead of direct field mutation; `computeDashboard.ts`, `DebtsScreen.tsx`, `printReport.ts`'s debt table, and everywhere else that reads the old fields switch to the derived functions.

**Edit-transaction flow — new capability, doesn't exist today.** Once balances are derived instead of stored-and-mutated, editing *or* soft-deleting a transaction requires no special reversal logic anywhere: the derived balance recomputes fresh from whatever the transaction list now says, automatically. The UI work is real (an edit form per transaction row, mirroring the existing edit pattern already proven in Debts/Recurring — `startEditDebt`/`saveEditDebt` as the direct template) but the underlying mechanics are free once the derivation is real.

### Migration for existing balances

Answered directly, per owner's question: existing `emergencyFundBalance`/`debt.balance` values have no ledger behind them today, and none gets invented retroactively. They become each account's `emergencyFundOpeningBalance`/`debt.openingBalance` — a real, dated starting point (the migration moment), not a fabricated transaction history. Everything from that point forward goes through the new mechanism; everything before it stays exactly as it already was, matching Phase 2.5.1's own precedent exactly.

### Acceptance

A debt payment sourced partly from EF is recordable as one real transaction, visible in Transactions, correctly reducing both the debt and EF by their own real amounts. Editing or soft-deleting that transaction correctly and automatically adjusts both derived balances with no special-case code. A pre-existing account's EF/debt balances are unchanged by the migration itself. Soft-deleted transactions are recoverable from a "recently deleted" view, not gone.

### Scope, and whether this sits before the cohort

**Comparable in size to Phase 2.5 as a whole**, not a small follow-on — data model + migration, pure derivation logic, a genuinely new edit-transaction UI (nothing like it exists today), and a consumer sweep shaped like 2.5.3's own. **Recommended before the cohort**, same reasoning Phase 2.5 itself was reordered on: the ledger should reconcile under its final model before anyone else trusts it — and unlike 2.5's risk, this one has already fired once, in completely normal use, on a real account, not a contrived edge case.

**Added 2026-08-25, after 2.4.37/2.4.38/Import shipped — a new argument for this same design, not a change to it.** Import from file (2.4.39) restores `LocalFinancials` wholesale from a JSON snapshot, the same way Pull does. Under today's model, `emergencyFundBalance`/`debt.balance` are plain stored fields — an import restores whatever value happened to be in the file, correct or not, with no way to tell which. Under the derived model this phase builds, those fields don't exist to import at all: `derivedEfBalance`/`derivedDebtBalance` recompute fresh from whichever transactions came back with the file. An import that's missing a transaction produces a balance that's honestly wrong in an inspectable way (the ledger shows what's missing), not silently wrong in an invisible one (a stale number with nothing behind it). This is the same principle 2.4.31's fix was already built on (real dollars need a real transaction, never an assumption) — Import turns out to be a second, independent path that benefits from it for free, not just the recurring-confirm flow it was originally designed for.

**SAFE STOP.**

---

## Phase 2.6.4 — Debt/goal payment forms close the gaps 2.6.3(c) left at the point of use

**Status:** all three steps built 2026-08-27 on `fix/payment-method-picker-2.6.4`, 421/421 tests, tsc clean, both builds clean, held for review, not merged. **Corrected 2026-11-05 (truth pass): merged to `main` 2026-08-27 as `22d2b1f`, confirmed an ancestor of `main` by `git merge-base`; Phase 2.6's own status line above already said so. This line was never updated (Rule 8).** · **Depends on:** Phase 2.6.3(a)/(b)/(c) (merged, live) · **Blocks:** nothing declared yet — real, rated High (2.4.41), but not unilaterally added as a Phase 2 precondition; owner to decide separately.

### Context

Found live during the Phase 2.6 post-deploy check, two related gaps in the same two forms:

- **2.4.41 (High):** `buildDebtPaymentTx` and `buildGoalContributionTx` both hardcode `paymentMethod: "other"`. `"other"` never matches a Cash or Card tracked balance's grouping key (`computeDashboard.ts:775`), so a debt payment or goal contribution can never reduce a tracked balance's `expected` figure, no matter which real account the money actually left. Before 2.6.3(c), a debt payment was invisible to balance reconciliation because it created no transaction at all; after (c), it's invisible because the transaction it now creates is mistagged. Phase 2.6's own new code reproducing the exact class of defect Phase 2.6 exists to eliminate.
- **The debt-payment form still can't represent 2.4.27's own original case.** (c) gave the main transaction form a partial EF-amount field ("$300 of this $325 came from EF"), but `recordDebtPayment`'s own form has no EF field at all — the case that started Phase 2.6 still isn't enterable at the one point of use where it actually happens (paying a debt from savings).
- **No category on a debt payment**, unlike every other transaction-creating form.
- **Edit Debt's Balance field is still read-only**, with no correction mechanism — flagged as a known gap when 2.6.3(c) shipped, not decided then.

Also found while designing this: `GoalsScreen.tsx` has its **own, second, independent** goal-contribution form (`pay()`) beside `InputPanel.tsx`'s inline one — both feed `buildGoalContributionTx`, so any fix has to reach both or repeat the exact "one screen fixed, the other silently still wrong" gap this project has already been burned by once (the Phase 1.4 survey missed this same site before).

### Data model

One new field: **`StoredTransaction.debtAdjustment?: number | null`** — a debt-total correction, independent of `amount`, mirroring `efAmount`'s relationship to EF exactly (so a correction can carry `amount: 0` and move nothing in any spend total, only the debt balance). No schema version bump — additive optional field, same class as `updatedAt`.

**Sentinel semantics, decided now, matching `efAmount`/`cycleDate` exactly (owner's explicit instruction — three carrier fields behave identically):**
- `undefined` — this transaction has never carried a debt-total correction. The default/absent state for every transaction that isn't specifically a correction.
- explicit `null` — a correction *was* attached and has been deliberately detached (mirrors `efAmount`'s null, not `cycleDate`'s — see below for why the edit-form UI treats both `undefined` and `null` as "show the same 'not attached' prompt," same as `efAmount` already does).
- a real number, including `0` — a correction of that magnitude is attached. Zero is legitimate (e.g. confirming a balance is already exactly right, same reasoning `efAmount: 0` is legitimate).

**Only meaningful paired with `debtId`** — same dependency `cycleDate` has on `recurringId`. The edit-transaction form's "Debt correction" section is only offered once a debt is linked via the existing "Linked debt" dropdown; clearing that dropdown also resets `debtAdjustment` to `undefined` rather than leaving a correction pointed at nothing.

`derivedDebtBalance`'s formula gains one term: `paid = Σ (t.amount + (t.debtAdjustment ?? 0))` over every non-deleted, `debtId`-matched transaction. `undefined` and `null` both contribute `0` to the sum — identical arithmetic either way, exactly like `efAmount`'s absent-vs-detached distinction never changes `derivedEfBalance`'s math either. The distinction is for the edit-form's own state and mental model, not the calculation.

**By construction, a `debtAdjustment`-carrying transaction is generically editable through the same edit-transaction form as any other** — no special-casing based on whether `buildDebtAdjustmentTx` or a later manual edit created it, the same way an `efAmount`-carrying transaction is uniformly editable regardless of whether the main form's checkbox or `buildEfAdjustmentTx` (via SetupScreen) originally set it.

### Builder signature changes

- **`buildDebtPaymentTx(debt, amount, bucket, lbpRate, opts?: { category?: string; efAmount?: number; paymentMethod?: PaymentMethod; cardId?: string; cardLabel?: string })`** — closes 2.4.27-at-point-of-use (partial EF), the category gap, and half of 2.4.41.
- **`buildGoalContributionTx(goal, amount, lbpRate, opts?: { paymentMethod?: PaymentMethod; cardId?: string; cardLabel?: string; paymentNote?: string })`** — closes the other half of 2.4.41, for both call sites.
- **New `buildDebtAdjustmentTx(debt, delta)`** — structurally identical to `buildEfAdjustmentTx`: `amount: 0`, `debtId: debt.id`, `debtAdjustment: delta`.

### UI — shared component, not six copies

Payment-method-plus-card is already duplicated three times (main entry, edit "This month", edit "History" — `InputPanel.tsx:950-1063`, `:1157`, `:1389`). Adding it inline to the debt-payment form and both goal-contribution forms would make six near-identical ~70-line copies — the same pattern that already produced the `achievedAt` discrepancy, the duplicate `DebtInput` construction, the duplicate goal-contribution logic, and `fmtCur` existing twice (owner's own list, all real prior incidents in this codebase).

**Extract `PaymentMethodPicker`** — owns its own add-card-panel state internally (not lifted to each parent), takes `cards`/`onSaveCard` as props. `saveCard()` gets parameterized (`saveCard(type, last4)` instead of reading module-level `newCardType`/`newCardLast4`) so the component calls it directly without its own copy of the persistence logic. The 3 *existing* copies are left alone — migrating those is a separate decision, not bundled here.

**Per-form:**
- **Debt-payment form** (`InputPanel.tsx:2222-2258`): gains an EF toggle (pay-from-EF only — a debt payment only ever draws from EF, never contributes to it, unlike the main form's two-way checkbox), same blank-means-full-amount partial pattern (c) already built; a category `<select>`, same options as every other form; `PaymentMethodPicker`.
- **Goal-contribution forms** (`InputPanel.tsx:1609-1627` and `GoalsScreen.tsx`'s `pay()`): both gain `PaymentMethodPicker` only — no EF/category fields, not asked for and goals aren't debts.
- **Edit Debt form** (`InputPanel.tsx:2145-2168`): the read-only Balance line becomes an editable "your real current balance" field, the same pattern `SetupScreen.tsx` already uses for EF — commit computes `delta = derivedDebtBalance(...) − entered` (note the sign: opposite of `commitEfBalance`'s `entered − efBalance`, since `derivedDebtBalance` subtracts `paid` from `openingBalance` while `derivedEfBalance` adds contributions to it) and calls `buildDebtAdjustmentTx` if non-zero.
- **Edit-transaction form** (`InputPanel.tsx`, both "This month" and "History" blocks): gains a fourth optional section, "Debt correction" — Link/Detach + amount, mirroring the existing `efAmount` section exactly, shown only when a debt is linked via the existing dropdown.

### Build order (owner's instruction — each committed and reported before the next; held for review, nothing merged until all of it is ready)

1. `PaymentMethodPicker` extraction (+ `saveCard` parameterization), adopted by no new call sites yet — provably inert if nothing else lands, same "ships unwired first" discipline as 2.6.2. **BUILT 2026-08-27.**
2. The three form adoptions (debt-payment form's EF/category/payment-method fields; both goal-contribution forms' payment-method field) — closes 2.4.41 and the point-of-use EF gap. **BUILT 2026-08-27.**
3. (d): `debtAdjustment` field, `buildDebtAdjustmentTx`, `derivedDebtBalance` formula update, Edit Debt's editable-balance field, and the edit-transaction form's new "Debt correction" section. **BUILT 2026-08-27** — one correction to this section's own design during implementation: the delta formula below was specified as `entered − derivedDebtBalance(...)`, copying `buildEfAdjustmentTx`'s formula verbatim; caught by tests-first before any UI landed that this is backwards for debt (`derivedDebtBalance` subtracts `paid` from `openingBalance`, `derivedEfBalance` adds contributions to it — opposite directions relative to the carrier field). The correct, implemented formula is `delta = derivedDebtBalance(...) − entered`. See 2.4.41's `docs/AUDIT_2026-08.md` entry for the full live-verification writeup.

### Acceptance

A debt payment can be tagged with a real payment method (and card, where relevant), a category, and a partial EF-sourced amount, all in the one form where the payment is actually recorded. A goal contribution, from either of its two entry points, can be tagged with a real payment method. Balance Check's `expected` correctly reflects a cash- or card-sourced debt payment or goal contribution going forward. Correcting a debt's total produces one real, inspectable transaction — never a silently-edited scalar with nothing behind it — and that transaction is editable/detachable through the same generic edit-transaction form as any other, no special-casing by origin.

**SAFE STOP** after step 1 and after step 2 — each sub-step leaves `main` behaviorally consistent (either the picker exists unused, or the three forms work with `debtAdjustment` still not implemented, matching today's read-only Edit Debt behavior exactly). Step 3 completes the phase.

---

## Phase 2.7 — Sync merge for transactions

**Status:** sub-phase 1 merged to `main` (`16a935a` via `86b55af`), Vercel `Ready` in production. Sub-phase 2 built, held for review, not yet merged — Rule 6. Design approved 2026-08-26. **Corrected 2026-11-05 (truth pass): all three sub-phases are on `main`. Sub-phase 2 (`371eb32`) and sub-phase 3 (`84524cb`, merged `3a225da`, 2026-09-02) are both ancestors of `main` by `git merge-base`, and `CLAUDE_CODE_BRIEF.md` rule 8 already describes all three as merged. Whether the owner has marked the phase complete (Rule 6) is not recorded in this document: UNKNOWN.** · **Depends on:** Phase 2.6 (all of 2.6.3, including (c)) — met, 2.6.3(c) merged and live · **Blocks:** Phase 2 (cohort launch).

**Sub-phases (owner's instruction, 2026-09-01: same discipline as Phases 2.5/2.6 and F3 — SAFE STOP per sub-phase, tests-first, held for review at each):**
1. **`mergeTransactions(local, server)`, pure engine, tests-first, unwired.** Union by id, tombstone-rank rule (`purgedAt` > `deletedAt` > active, unconditional), `updatedAt`-based last-writer-wins for genuine same-id conflicts, order-independent per-id outcome. **Built 2026-09-01 on `feat/sync-merge-subphase1` (`16a935a`). Merged to `main` (`86b55af`) 2026-09-01, Vercel `Ready` in production.**
2. **`syncService.ts` wiring (`mergeAndPush`)** — pull-merge-push flow on a conflict, using sub-phase 1's engine. No server change (confirmed: the server stores one opaque blob, zero merge awareness). **Scope decision: non-transaction fields (goals/debts/recurring/assets/cards/trackedBalances/settings) are NOT merged this phase — kept as local's own values (today's pick-a-side, local wins), transaction merge layered on top. A genuine divergence in those fields is silently resolved "local wins," same as before this phase — not detected or surfaced. Flagged in the function's own doc comment, not silently assumed solved.** **Trace requirement (owner's instruction, 2026-09-01): a silent last-writer-wins on a transaction's amount should leave a trace, even though it resolves correctly.** `mergeTransactions`'s `conflictsResolved` (a bare count) was extended, additively, with `conflicts: StoredTransaction[]` — the winning copy of each resolved conflict, so a caller can name what changed (amount, description, date), not just that something did. `mergeAndPush` surfaces both through to its own return value. **Built 2026-09-01 on `feat/sync-merge-subphase2` (`371eb32`), tsc clean, 504/504 full suite (7 new), client build clean. Held for review, not merged — Rule 6.**
3. **`autoSync`'s background merge-on-409 + toast** (`page.tsx`), and the Profile page's new primary "Merge" action alongside the existing Push/Pull. **Owns the actual user-facing wording** — sub-phase 2 only guarantees the data (`conflicts`) is there to write it with; proposed toast copy (not yet built): 0 conflicts → "Merged with your other device — N new transactions added." ≥1 conflict → names it, doesn't just count it — e.g. "Merged with your other device — 1 edit conflict resolved (kept the newer edit to 'Groceries, Aug 3' — $75, was $50)." for a single conflict; for multiple, a count plus a way to see which ones (not yet decided: inline list vs. link to Transactions).

### Context

Found while designing 2.6.3(c), not by audit sweep: two devices (phone, laptop) each recording a transaction between syncs is a routine, weekly occurrence for a two-device user, not an edge case. Today, whichever device pushes second either silently overwrites the other's real transaction or gets rejected outright (2.4.38's `stale_push` conflict) — and detection without merge just names which data is about to be lost, it doesn't save it. A finance app that silently drops a transaction during completely normal dual-device use is a worse defect than most of what's already on the Launch Blocker list, and unlike 2.4.33 it needs no outage or sign-in trigger to fire.

### Why this depends on 2.6.3(c) specifically, not just (a)/(b)

`derivedEfBalance`/`derivedDebtBalance` (2.6.2/2.6.3a) already make EF/debt balances a pure function of the transaction ledger — that's what makes "merge the transactions, the balances fall out correct for free" true at all. But per the owner's own deploy-together decision, (a)/(b)/(c) ship as one unit — so by the time this phase's merge logic runs against a live account, every EF/debt write will already be transaction-based (2.6.3(c)'s EF checkboxes/`recordDebtPayment`/`SetupScreen` rework). No non-transaction EF/debt mutation path exists left to worry about.

### Design (approved 2026-08-26)

**Scope: transactions merge automatically; everything else keeps today's pick-a-side resolution, applied after the transaction merge lands on top of whichever side is chosen** — not a full merge of every entity array. `debts`/`goals`/`recurring`/`assets`/`cards`/`trackedBalances` have no delete-tombstones today; naively unioning them by id would risk resurrecting something one device hard-deleted, the same bug class 2.6.3(b) exists to prevent, just on a different entity. Left alone for this phase.

- **`mergeTransactions(local, server)`** — pure function, siblings of `derivedEfBalance`/`derivedDebtBalance`, tests-first (Standing Rule 4 — this is the merge the rest of the phase leans on). Union by `id`: present on one side only → keep it. `deletedAt` set on either side → tombstone wins over an active copy. Same `id`, both active, fields differ (a real edit-vs-edit conflict) → resolved by `updatedAt` (added to `StoredTransaction` in 2.6.3(c) — see below) once a device has both timestamps; last-writer-wins, since a genuine conflict is rare enough for a two-device personal app that blocking a routine sync on it is worse than an occasional silently-applied "wrong" pick — but the merge result should carry enough information for the caller to say what happened (e.g. "resolved 1 conflicting edit"), not resolve it invisibly. Exact confirm/note UX to be decided when this phase starts, not now.
- **Folded in 2026-09-01, before this phase starts (permanent-delete design session):** `purgedAt` (added for the permanent-delete feature, `client/lib/localData.ts`) outranks `deletedAt`, unconditionally, same "tombstone always wins, no timestamp comparison" rule as `deletedAt` itself gets one line above. Reasoning: `purgeTransaction` deliberately never removes the row (only scrubs its payload) specifically *because* this merge rule keeps anything "present on one side only" — a true row removal would be silently resurrected the first time a device merged with another that hadn't seen the purge yet. That design only holds if `mergeTransactions` actually honors the rank when it's built: `purgedAt` set on either side wins over a mere `deletedAt` tombstone, which wins over an active copy. A purged row merging with a stale active or soft-deleted copy of itself must never come back with its payload intact.
- **Known residual gap, accepted, not hidden**: a merged-in transaction can reference a `debtId`/`recurringId` that only exists on the discarded side of a non-transaction conflict. Low blast radius — `derivedDebtBalance` only counts a transaction toward a debt it actually matches, so a dangling reference sits inert rather than corrupting anything, same severity class as the already-logged 2.4.35 (orphaned `recurringId`).
- **`syncService.ts` wiring** — no server changes: the server already stores one opaque blob with zero merge awareness (confirmed by reading `sync.ts`), so merge is entirely client-side. On a conflict: pull the server's current data via the existing `pullFromServer`, run `mergeTransactions` against local, keep local's non-transaction fields (falling back to today's pick-a-side prompt only if those also differ), push the merged result via the existing `pushToServer` (succeeds now that `baseSyncedAt` reflects the just-pulled `syncedAt`).
- **`autoSync`'s conflict path** (`page.tsx`) attempts the merge automatically in the background on a 409, rather than only setting the static "Sync conflict — resolve in Settings" indicator — the pain point is routine, so the fix should be too. Surface a brief, dismissible confirmation of what happened (e.g. "Merged with your other device — 2 new transactions added"), matching the toast precedent from 2.6.3(b) — a number moving with no explanation is worse than the conflict badge it replaces. Falls back to today's static conflict indicator only when a real non-transaction conflict remains.
- **Profile page's existing Push/Pull conflict card** gains a third, primary "Merge" action (Push/Pull demoted to manual overrides for when someone actually wants to discard a side).

### Two additions folded into 2.6.3(c)'s own data model, not built here

1. **`StoredTransaction.updatedAt?: string`**, stamped on every write (create, edit, confirm, restore) — added as part of 2.6.3(c) since that sub-phase is already touching the transaction model and building the edit form; adding it later would mean a second migration for a field already known to be needed now. This is what makes edit-vs-edit resolution above possible at all.
2. Edit-vs-edit resolution itself (last-writer-wins vs. requiring manual review) was revisited once `updatedAt` is available and decided in favor of auto-resolving with a note, not blocking — see the design section above.

### Acceptance

Two devices each log a different transaction between syncs; both survive after either device's next sync, with no user action required beyond the existing sync flow. A transaction deleted on one device stays deleted after merging with a stale copy of it from the other. A transaction permanently deleted on one device stays scrubbed — merging with a stale active or soft-deleted copy from another device never brings its payload back. A genuine same-transaction edit conflict resolves automatically (last-writer-wins) and is visible in the outcome, not silent. No server-side change required.

**SAFE STOP.**

---

## Phase 2.8 — Goal progress derived from the ledger (finishes plan H 5a)

**Status (updated 2026-11-12, session 50):** core built and merged as plan H 5a. **2.8.5a–e merged at `5a5ef2c`** (2026-11-05), after the owner's two-device check by hand passed. **LB2's merge fix is merged from `fix/lb2-deliberate-clear` (2026-11-09):** a goal's achievement cleared by an edit stays cleared after a sync. **2.8.1 is merged from `feat/2.8.1-goal-achievement` (2026-11-09):** the derived rule, unwired. **2.8.2 is merged from `feat/2.8.2-before-ledger` (2026-11-09):** the before-ledger date, read as a local day; no migration, no schema bump. **2.8.3 is merged from `held/2.8.3-goal-achievement-readers` (2026-11-12, session 50):** every goal screen reads the one rule; at most 99% until achieved. The rest is planned (`docs/plans/phase-2.8.md`; 2.8.1–2.8.3 approved in session 47). **Not marked complete** (Rule 6). The owner's live check of 5a on the real account isn't recorded in this document: UNKNOWN.

**Already merged (plan H 5a, merge `72de874`, 2026-10-09; `59db917`, `55d566a`, `b087902`):** goal progress = `openingAmount` + the goal's live contributions and corrections (`goalProgress`, `client/lib/localData.ts`). Schema v6→v7 (`addGoalOpenings`) sets `openingAmount` so progress equals the stored total on upgrade day. Edit Goal's "Saved" writes a $0 correction row carrying `goalAmount` (`buildGoalCorrectionTx`). `currentAmount` is no longer written after a goal is created. This is the "goal `currentAmount` derivation [2.4.57]" item in the 2026-09-02 sequencing note below.

**Still open (session 41 plan; owner's answers the same day):**
- LB1, LB2: goal achievement to be derived like `debtPayoff`, dated by the latest crossing still standing (2.8.1–2.8.4, `docs/plans/phase-2.8.md`). **LB2's merge part is fixed** (session 45, `fix/lb2-deliberate-clear`; see `docs/plans/phase-2.8.md`). The derived achievement: 2.8.1–2.8.3 are merged (sessions 47 and 50; planned in session 46, approved in session 47). 2.8.4 (the stored achievement stops being written) is still open: it waits for one release and the owner's word that every device is updated.
- LB3: **2.8.5a–e merged at `5a5ef2c`, owner-verified** (rule approved session 42, wording session 43), for the safety net, debts and goals alike.
- Withdrawals don't exist: to be a $0 row with a negative `goalAmount`, moving nothing in the budget.
- `achievedAt` is dual-written for one release; retiring `currentAmount` waits for the owner's confirmation that every device is updated.

**SAFE STOP** per sub-phase. 2.8.5 is merged. Nothing else beyond 5a is approved to build yet.

---

## Phase 2 — Cohort launch

**Not a development phase.** Owner-executed.

Preconditions: Phase 0, Phase 1, **Phase 2.5, Phase 2.6, and Phase 2.7** complete (updated 2026-08-26 — same reasoning each time: the ledger, and now sync itself, should reconcile under its final model before anyone outside the owner uses it), 12 of 12 on the launch checklist in `CLAUDE_CODE_BRIEF.md` §3.2, real-device mobile check passed.

Once live, **Rule 8 activates**: the ordering below becomes provisional and subject to what real users actually do.

---

## Phase 3 — F2 Recurring obligations with end dates

**Status:** built (updated 2026-11-23, session 61: every requirement below is on main, each re-checked in the code: end dates, `capacityFreedFrom`, remaining installments, P3-A, P3-B, P3-C and the due reminder); the owner's check pending · **Depends on:** Phase 1, Phase 2.5 · **Blocks:** nothing (see 2026-09-01 note)

**2026-09-01 — owner's explicit decision (path B, F3 design session):** Phase 4 (F3) no longer waits on this phase. F3 needs only the *capacity step-change* this phase would eventually surface — computable directly from the already-existing `StoredRecurring.endDate`/`isRecurringActive()` as F3's own internal sub-phase 0, without building this phase's product surface first. **This phase stays explicitly open, with its own acceptance criteria intact — partially satisfied by F3's internal capacity math, product surface (remaining-installments UI, a dedicated forward view screen) still unbuilt.** Deliberately visible as unfinished, not quietly absorbed into F3. *Updated 2026-11-23 (session 61): the product surface is built since: remaining installments (2026-09-05, below) and the forward view (P3-C, `85eae5c`, "The next 12 months" on Recurring).*

**Dependency note added 2026-08-22:** Phase 2.5 now sits between Phase 1 and this one, and both touch `StoredRecurring` directly. Building this phase's forward-capacity view on the live-estimate model would mean redoing it once 2.5 lands — plan this against the confirm-on-due model, not the one described below.

**2026-09-05 — remaining-installments UI built and merged**, closing the "UI surfaces remaining installments and total remaining commitment" requirement below. New pure function `remainingInstallments(r, transactions, asOf)` (`client/lib/localData.ts`, tests-first: endDate-only, totalAmount-only, both, neither, already-ended) reuses `dueCycles`/`nextOccurrence` for an endDate-bounded item and anchors to `recurringPaidSoFar` (not a calendar-position assumption) when `totalAmount` is set — the same real-confirmed-dollars figure the existing progress bar already shows, since the naive calendar-position count silently disagreed with it the moment a payment was missed or confirmed late (caught by the tests, not shipped). Displayed on both `InputPanel.tsx`'s Recurring section and `RecurringScreen.tsx`. **The forward-capacity view screen — the other half of this phase's requirements — remains unbuilt**, scoped as a separate, larger follow-up, not attempted here. *Updated 2026-11-09 (session 45): built since. P3-C, merged at `85eae5c` (2026-11-02), shows the next 12 months of commitments on Recurring. P3-A and P3-B are below.*

The owner's own dominant financial fact is a fixed monthly installment with a known termination date. Modelling recurring obligations as indefinite understates future capacity and produces a misleading forward picture. `StoredRecurring` already supports an optional `endDate` and `isRecurringActive()` enforces it — this phase surfaces it in the product rather than building it from nothing.

**Requirements**
- An obligation has amount, currency, frequency, start date, optional end date.
- Excluded from projections beyond its end date.
- UI surfaces remaining installments and total remaining commitment. ✅ **2026-09-05**
- A forward view shows monthly disposable capacity, **including the step change when an obligation terminates.** ✅ **Step change: 2026-09-13** (see below). 🔴 **Monthly disposable capacity figure: still not started** — the shipped strip reports what frees up and when, at base capacity 0; it does not render a per-month disposable-capacity figure, because what that figure *is* remains undecided (`month.netCashFlow` and `budgetTargets.savings` are different numbers, and Projections seeds its planning amount from the latter). ✅ **Updated 2026-11-09 (session 45): decided and built.**
  - The owner set the base in session 33: Setup income minus what the recurring items cost each month (`committedMonthlyUSD`).
  - P3-A, merged at `b02cb73` (2026-11-01), shows it on Projections as "Free after your commitments", now and as each item ends.

**Copied 2026-10-20 (owner, session 28) from the branch `claude/progress-check-98c6z0` (`3cb317e`, 2026-08-20), which never reached main:**
- **In-app due-date reminder banner** (owner request, 2026-08-20). When a recurring obligation is due or overdue, show a prominent in-app banner/modal on open — e.g. "University tuition due, is it paid?" — Yes/No. Yes reuses the existing `buildRecurringPaymentLog` + `lastPaidCycle` path (already built, tested, and wired to the dashboard's "Renewing soon" panel) so it logs the same way the manual "Log payment" button does today. **Scoped to in-app only — no push/`Notification` API, no service-worker changes.** `sw.js`'s no-op caching was a documented, deliberate non-goal for this app (reversed by the owner in session 34, decision 26: the app shell and the build's files are now precached, never data or `/api`); a real push notification (fires with the app closed) would need a permission flow, a push subscription, a server-side sender, and a service-worker push handler — out of scope here, revisit only if the owner explicitly asks for it later.
- Its acceptance, as written there: opening the app with a due/overdue obligation shows the reminder banner, and confirming "paid" produces the same transaction/state result as the existing manual Log-payment button.
- *Note added on copying:* since that note, Phase 2.5's confirm-on-due model became the app's way to log a due payment: the dashboard confirms it with `buildRecurringConfirmLog` at the due date `nextConfirmTarget` gives. `buildRecurringPaymentLog` and `lastPaidCycle` remain in `lib/localData.ts`, but nothing in the app calls the former any more, so the confirm path is the one such a reminder would reuse today.
- ✅ **Built (updated 2026-11-09, session 45: this list still read as a plan):** `client/components/DueReminder.tsx` (`7cf99bd`, 2026-10-30, owner's session 31, wording approved), wired in `client/app/page.tsx`.
  - A banner on every screen when a recurring item is due today or overdue.
  - Its Yes confirms through the dashboard's own Confirm (`buildRecurringConfirmLog`).
  - Several items show a count and a way to Recurring.
  - In-app only.

**Acceptance:** given the owner's real installment schedule, the forward view correctly shows capacity increasing at termination. **Met for the step change, 2026-09-13; the phase stays open.** *Updated 2026-11-23 (session 61): the rest is built too (P3-A, P3-B, P3-C, the due reminder), so the phase is built; the check against the owner's real schedule is the owner's (rule 6).*

**2026-09-13 — bounded recurring wired into Projections** (`feat/bounded-recurring-capacity`). `capacityByMonth` had been built and tested since 2026-09-01 and called from nowhere; wiring it in unchanged would have produced a permanently flat line for the owner's real data, because it filtered on `endDate !== null` and the only bounded obligation in that data (Uni, $750/mo capped at $6,750) has `endDate: null` and a `totalAmount` cap. The one bound type it handled was the one not in use — and that blindness was asserted as intended behaviour by a shipped single-fixture test, now rewritten around a fixture PAIR (both `endDate: null`, opposite outcomes), since one fixture structurally cannot discriminate here.

New resolver `capacityFreedFrom(r, transactions, asOf)` answers "from what date does this stop consuming capacity", which is a different date per bound type: `endDate` already means "terminates on this date" and passes through unchanged (every prior `capacityByMonth` expectation preserved), while `totalAmount` resolves via `remainingInstallments` to `endsOn` — the *last owed* payment, still due — so freed-from is the cycle that would have followed. Conflating them puts Uni's step in April 2027, a month in which $750 is genuinely owed. `RecurringCapacityInput.endDate` renamed to `freedFromDate`, because callers building the old field from `StoredRecurring.endDate` alone *was* the defect. Acceptance verified against the owner's real Uni item, asserting the step lands May 2027 and **not** April, with a regression lock proving the old `endDate`-only path reports nothing at all. 670/670 tests, tsc and build clean.

**What this deliberately does NOT do:** the plan below the strip is still computed on one flat monthly amount for every month and does not consume the freed capacity — the strip's own copy says so outright rather than implying otherwise, since two irreconcilable figures on one screen is a failure mode this project has already logged once. Making the projection engine consume a capacity *schedule* (`projectCompletion` is closed-form `remaining / rate`; `runSimulation` resets `budget` to a constant each month; `fastestGoalCompletion`'s O(1) shortcut is load-bearing on flat capacity) is a separate, much larger change, gated on an open product decision: **when a bounded obligation ends, does the plan spend the freed money, or keep spending what the user dialed and merely report that more became available?** A pre-check on 2026-09-13 confirmed every currently projected date (EF 2030-09, debt 2031-11, South Korea 2036-06) falls years past Uni's 2027-05 step, so the change would not be cosmetic — but the decision is the owner's, not a technical one. *Updated 2026-11-09 (session 45): the owner decided in session 33: freed money goes to goals by default, changeable. It was kept as built in session 34. P3-B, merged at `cb7bc02` (2026-11-02), applies it: from the month an obligation frees up, its amount joins the goals' monthly amount (`allocateGoalCapacityScheduled`), unless the setting "Freed money goes to" says otherwise (`freedMoneyTo`). The safety net and debt keep the amount set.*

**SAFE STOP.**

---

## Phase 4 — F3 Goal feasibility engine

**Status:** COMPLETE 2026-09-01 — all four sub-phases built and merged to `main`, Vercel `Ready` in production. 2.4.44 and 2.4.50 closed (`docs/AUDIT_2026-08.md`). Owner's real-account spot-check (their own 1-active/3-paused goals, unpausing a second) still outstanding, planned for their next laptop session — doesn't block this phase's own completion, since it verifies the account, not the mechanism (already fixture- and test-verified). · **Depended on:** Phase 1, 2.4.44 — no longer blocked on Phase 3 in full (path B, see Phase 3's own 2026-09-01 note; Phase 3 itself stays open with its own acceptance criteria, only partially satisfied by F3's internal capacity math)

**This is the highest-value feature in the roadmap and the strongest reason for the product to exist.** It automates the question the owner currently answers by exporting a report and reasoning over it manually: *can I actually afford this, by that date?*

**Requirements**
- A goal has target amount, target date, currency, and active/archived status (`pausedAt` already serves as "archived" — its own existing comment already says "paused/archived," no new field needed).
- Given current balances, projected capacity, and existing allocations, the engine reports per goal: **achievable**, **achievable with adjustment**, or **not achievable by the target date**.
- Where not achievable: state the specific shortfall and the monthly contribution required to close it.
- Where goals compete for the same capacity: **state the conflict explicitly.** Never silently assume parallel funding.
- Archived goals excluded from capacity, retained as records.

**Design note (original).** The conflict case is the one that makes this feature honest. An engine that reports three goals each individually achievable, while funding all three from the same money, is worse than no engine. Test that case first.

**Design, completed 2026-09-01 — full detail below, confirmed against current code, not assumed:**
- **F3 does not re-decide EF/Debt/Goals priority** — `ProjectionsScreen.tsx` already owns that 3-way waterfall (user-reorderable). F3 consumes whatever capacity currently reaches the Goals stage and replaces that stage's single lumped "In your plan (combined)" line with a real per-goal, conflict-aware breakdown.
- **Allocation model mirrors `simulateDebtPayoff`'s already-proven shape** (`debtEngine.ts`) — sequential priority, not independent per-goal checks, not proportional splitting. Default priority: soonest target date first (no configuration needed for v1; user-reorderable is a natural v2).
- **The conflict flag is computed independently of any single goal's status**: `totalRequired = Σ(required rate across active goals)` vs. total Goals capacity — can never be silently true while every goal reads "achievable," by construction.
- **2.4.44 dependency, resolved:** `goalPace`'s existing `pace`/`onTrack` (`computeDashboard.ts`) cannot be reused for feasibility — it's the exact bug 2.4.44 documents, dividing the whole Savings pool against each goal independently. F3 builds its own correct sequential allocation from scratch; see 2.4.44's own re-rated entry in `docs/AUDIT_2026-08.md` for why this isn't optional.
- **Phase 3 dependency, resolved (path B, owner's decision):** F3's sub-phase 0 computes the capacity step-change internally from `StoredRecurring.endDate`/`isRecurringActive()` directly, rather than waiting on Phase 3's full product surface. Phase 3 stays open with its own acceptance criteria — see its own entry above.

**Sub-phases:**
1. **Pure allocation engine, tests-first, unwired** (`allocateGoalCapacity`, sibling of `simulateDebtPayoff`/`projectCompletion`). Conflict case written first. **Built 2026-09-01 on `feat/goal-feasibility-engine-subphase1` (`aa4e5de`). Merged to `main` 2026-09-01.**
2. **Capacity input including the step-change** — internal Phase-3-slice per path B above (`capacityByMonth`, UTC-anchored month-stepping off `StoredRecurring.endDate`). **Built 2026-09-01 on `feat/goal-feasibility-engine-subphase2` (`7d0aea8`). Merged to `main` 2026-09-01. Wired 2026-09-13** — first consumer is Projections' "Looking ahead" strip (`feat/bounded-recurring-capacity`), which also had to widen the input from `endDate` to a resolved `freedFromDate` before it reported anything for the owner's real data. Phase 3's fuller forward-view UI (a per-month disposable-capacity figure) remains the open item.
3. **Wire into `ProjectionsScreen.tsx`**, replacing the lumped combined line with the per-goal breakdown and conflict banner. **This sub-phase fixes 2.4.44's Projections half as a side effect** — the individual goal rows currently using `goalPace`'s flawed math switch to the new engine's correct allocation. **Built 2026-09-01 on `feat/goal-feasibility-engine-subphase3` (`3af74ef`), tsc clean, 487/487 full suite, client build clean. Mechanism verified against a disposable local fixture account (4 goals, 3 paused/1 active, matching the owner's real shape) — unpausing a second competing goal correctly produced the conflict banner with the exact hand-computed numbers ($2,000/mo combined required, $800/mo shortfall against $1,200/mo capacity; soonest-deadline goal allocated first and reads achievable, the other reads achievable-with-adjustment needing exactly $800/mo more). Merged to `main` (`0c3c61b`) 2026-09-01, Vercel `Ready` in production. Owner's real-account spot-check (their own 1-active/3-paused goals, unpausing a second) still outstanding — planned for their next laptop session.**
4. **Cleanup, decided (owner, 2026-09-01): aggregate coverage ratio, not a reuse of `allocateGoalCapacity`.** `goalPace`'s health-score usage (`avgGoalPace`/`goalScore`, feeding Overview's composite score and GoalsScreen's own "Goal momentum" card) is the OTHER live surface of 2.4.44 — still comparing each goal's own requirement against the whole Savings pool independently even after sub-phase 3. Considered reusing sub-phase 1's engine directly and rejected it: `allocateGoalCapacity` answers a prospective question (a chosen amount, a chosen priority order) — Goal Momentum is retrospective, reporting how the month actually went, with no priority ever expressed by the owner. Applying a priority ordering to money already spent would assert an intention that was never there. Instead every still-open active goal now shares ONE aggregate coverage ratio (`totalRealSavings / totalRequiredAcrossActiveGoals`, capped at 1) — two goals each 60% covered both read 60%, honest, instead of one reading ~100%+ independently and the other unaffected. Extends to `dashData.goals[].projection.onTrack`/`paceRatio` too (GoalsScreen's per-goal "on pace"/"needs push" badge reads the same shared `goalPace` function — confirmed as the only other consumer before writing any code). Tests-first: the exact $1,000/$1,000-vs-$1,200 fixture case (expects score 60, was 100) plus an asymmetric-requirement case proving no priority order was smuggled in. **Built 2026-09-01 on `feat/goal-feasibility-engine-subphase4` (`2b64c80`), tsc clean, 489/489 full suite (2 new), client build clean. Merged to `main` (`1bb7d78`) 2026-09-01, Vercel `Ready` in production.**

**Acceptance:** mechanism validated against a disposable fixture (sub-phase 3) and against direct test fixtures (sub-phase 4); conflict case produces an explicit warning (confirmed). 2.4.44 and 2.4.50 both closed (`docs/AUDIT_2026-08.md`, both live surfaces fixed). The owner's real-account spot-check (their own goals, not a fixture) remains outstanding by choice, not as a blocker — planned for their next laptop session.

**SAFE STOP** per sub-phase, per the standard discipline.

---

## Phase 5 — F4 In-app monthly report

**Status:** built (session 57): the Monthly report screen under More, one period of the account's own cycle at a time, with the comparison with the period before and a shared image (made on the device, after a confirmation). A PDF is not built. Session 69 (TODO 135, step D): Money in lists Income entries by category ("Extra income" for none), its total unchanged, and a "Paid back and borrowed" section follows it. The owner's phone check is pending · **Depends on:** Phase 1, Phase 3

The owner already produces and reads a monthly report externally. It should be a first-class product output.

**Requirements**
- One page per month, generated on demand: income, obligations, category spending, savings movement, goal progress.
- Month-on-month comparison highlighting material changes.
- Shareable as image or PDF, sized for WhatsApp.
- Contains no data belonging to any other user.

**SAFE STOP.**

---

## Phase 6 — F5 Spending intelligence

**Status:** built (sessions 61-62): the three-month average and the plain-language observations ("Your usual month" on Statistics); undeclared recurring charges ("Bills you log by hand" on Recurring, session 62); the owner's check pending · **Depends on:** Phase 5

- Category spending compared against **the user's own trailing three-month average**, never generic benchmarks. ✅ **Built (session 61):** "Your usual month" on Statistics (`lib/usualMonth.ts`): each category this period so far against the average of the three periods before it (shown once each has an entry), lira rows at their own day's rate, Savings and deleted rows out.
- Detection of recurring subscription charges the user has not explicitly declared. ✅ **Built (session 62):** "Bills you log by hand" on Recurring (`lib/billHints.ts`): a bill logged by hand about once a month (every gap between payments 20 to 40 days, at least three, the latest at most 62 days old, amounts within 50% of their median in their own currency) is offered as a recurring item starting one month after its latest payment, or set aside with "Not a bill" (kept in the data, synced). Monthly bills only.
- The daily spend page (TODO 171's plan D, approved by the owner on 2026-12-11: "as recommended, 'the month' is the budget period; changing the planned categories re-splits the bars but never the totals. Build last."). ✅ **Merged 2026-12-14 (PR 81).** 🟡 **Calendar view on draft branch `s76/daily-calendar` (2026-12-14), not merged:** the owner found the bars and table hard to read and asked for each day's number in squares (mockup approved, "Build it"), so the page is now one square per day of the budget period, weeks from Monday, each with that day's total in whole dollars (planned payments included and dotted, a darker square for a day over the daily budget), tap a day for its entries; on top, spent so far and left per day (budget left over the days left, today included); the bars, the pace chart, the table and the toggle are gone; on 2026-12-17, after his "still not user friendly", fitted to a phone (a big day shortened in its square, like $1.3k; the planned categories behind a button; less padding). Before: "Day by day" in the menu (`lib/dailySpend.ts`, `DailySpendScreen`): the budget period day by day in US dollars (each row at its own day's rate; a currency with no rate that day left out and named), bars of day-to-day spending with a 7-day average, planned payments marked on their day and listed under the chart with a toggle to put them in the bars, "day-to-day + planned = total" to the cent, spending so far against the budget's pace (salary x (Needs + Wants)), every day in a table, earlier periods with the arrows (by the payday log, so they don't move). Savings, income, transfers and debt payments are not counted. Which categories are planned payments is the person's own list, `plannedCategories`, synced and merged like "Not a bill": schema 16. Its wording and the pace's base are drafted, waiting for the owner; the full plan text on his laptop is not checked yet.
- Plain-language observations: "Fuel is 40% above your usual month," not a variance table. ✅ **Built (session 61):** at most three lines, for a category already 25% and $50 or more above its usual month ("Uncategorized" never gets one), with the figures in a table below them, as the owner approved.

**Tone constraint (from the brief).** This feature observes a person's finances during difficult periods. It reports facts and highlights options. It does not congratulate, admonish, or moralise.

**SAFE STOP.**

---

## Phase 7 — F6 PWA and offline resilience

**Status:** partly built (corrected 2026-11-05; this line read "not started" while the list below already recorded the offline shell as built). Built and on `main`: the offline app shell and update notice (`bb5c352`, 2026-11-02, session 34, decision 26); screens loaded on first use and precached (R3, `9585ea8`, 2026-11-02); unchanged files reused across deploys (`e87e4d6`, 2026-11-03). **Installable app, phases P1, P2, P3 and P5 merged at `f5b82bc` (2026-11-05; plan, decisions and wording in `docs/plans/pwa.md`):** manifest identity and maskable icons, iPhone home-screen settings, safe areas and a status bar that follows the theme, honest offline wording (home screen, statement import), a storage-persistence request from a button in Profile, and the version line with "Check for updates". Not complete (Rule 6): phone checks pending (Samsung, Chrome, on production); iPhone not tested. Not built: the install prompt (P4, gated on LB3, LB6 and an iPhone storage check), the sign-in offline note, and the offline-write report required by the conflict warning below. · **Depends on:** none after Phase 1

Users are on inconsistent Lebanese mobile networks.

- Installable to a phone home screen.
- Offline app shell (built in session 34, decision 26): the service worker precaches the pages and every file of the build in a cache named for it, so the app and every screen open offline; a new build waits for "Reload". Never `/api/*` or data.
- Offline read of previously loaded data; queued write syncing on reconnection.
- Deferred loading to reduce initial bundle. Current (re-confirmed 2026-08-29, VER-02): 87.7 kB shared, 266 kB first load, all 14 screens in one non-route-split bundle. **Superseded 2026-11-05:** a production build of `f74c6e6` (Next.js 15.5.28) reports 103 kB shared and 287 kB first load for `/`. Every screen but the Overview now loads on first use (R3, `9585ea8`), so the "one non-route-split bundle" no longer holds. The 287 kB figure is from that build's own route table; why it is larger than 266 kB was not investigated.

**Conflict warning.** Queued offline writes interact with sync conflict resolution. Report the interaction before implementing.

### Installable app: owner decisions and gate (2026-11-05)

Taken after a read-only app-readiness assessment (2026-11-04). The plan is website first, app second. A PWA stays the target; a Google Play listing through a Trusted Web Activity is the later option. A native wrapper is not planned.

**Owner's decisions:**
- **The session key stays in `sessionStorage`.** An installed app asks for the password on every cold start. This is deliberate and not a defect (`client/lib/crypto.ts`, `activateSessionKey`).
- **Custom domain: deferred** until the owner is ready for Google Play. The PWA stays on `vercel.app` until then. A Play app is tied to its domain, so the domain comes first in that work.
- **Export reminder: 14 days.** The interval for the reminder shown when backup is off and nothing has been exported. *Built and merged in session 52 (`client/lib/exportReminder.ts`; wording approved by the owner).*

**Gate before any app-store work.** These are live bugs from a separate audit session, planned there as Phase 2.8; they are not specified here.
- Must be fixed first: **LB3** and **LB6**.
- Should be fixed first: LB0, LB1, LB2, LB4, LB5.

**Who owns what:** the install prompt, storage persistence and offline hardening belong to a separate PWA session. The mobile-correctness pass (16 px inputs, 44 px tap targets) belongs to the session that recorded this note.

**Own-work finding (Rule 17), from the 2026-11-04 assessment.** This has no audit number because the audit document isn't in the repository; the owner assigns one when copying it in. The first 375 px sweep (Playwright, a new empty account) reported figures for all 16 screens, but it measured the Overview 16 times. The blocking backup-choice prompt (`SyncChoicePrompt`) covered the bottom navigation, so every navigation click failed, and the script logged "nav fail" and measured the screen it was still on. This was caught from those log lines and a screenshot, before anything was reported. A re-run that first chose "Keep it off" measured each screen, and only those figures were reported. **Lesson:** a sweep that navigates must check it arrived on the screen it names before measuring it. A failed click that is logged and then ignored produces plausible numbers for the wrong screen.

**SAFE STOP.**

### Store app (Capacitor): owner decisions (2026-12-12)

The owner chose one Capacitor app with phone features, Google Play first and then the App Store ("Google first, then Apple"), and said to build it as draft PRs ("Start building"). This replaces the note above that a native wrapper is not planned. The gate above still holds for anything submitted to a store: LB6's fix is planned for the owner's yes before it's built. Plan, items and status: `docs/plans/phone-app.md`. **Status:** item 1 (the app build) is a draft PR; items 2 to 9 not started. Not complete (Rule 6) until checked on a phone.

**SAFE STOP.**

---

## Phase 8 — F7 Arabic and RTL

**Status:** part 1, Arabic digits in the number boxes, is live (2027-01-01); the rest is approved, French alongside Arabic, part 2 is live out of sight, and part 3 is in draft pull requests (`docs/plans/arabic.md`) · **Depends on:** Phase 5

- Full translation with right-to-left layout.
- Locale-appropriate number and date formatting.
- Language selectable independently of currency.

**Do this last.** Every string added in Phases 3–7 is a string that must be translated; doing it earlier means translating twice.

**SAFE STOP.**

---

## Phase 9 — Generalized currency (beyond USD/LBP)

**Status:** APPROVED 2026-09-01, before the cohort — design below, not yet built. Sub-phases with SAFE STOP markers, tests-first, same discipline as Phase 1/2.6 · **Depends on:** Phase 1 · **A THIRD, DISTINCT tier — not "small" or "large."** Originally split into two versions 2026-09-01 (small: USD-plus-one, locked at setup; large: any currency pair, no privileged base); a real cohort case (a tester in Egypt needing EGP and SAR *simultaneously*) proved the small version has zero value for her, and reassessment found the large version's own "any pair, no privileged base" framing overstates what's actually needed. **Phase 9-N**, below, is genuinely its own size: N currencies, but still USD-anchored (every currency converts to/from USD; no currency converts directly to another), which is the structural fact that keeps this well short of Phase 9-large.

**The ask:** a user needs more than one non-USD currency in the same account at once (the diaspora case: a Lebanese person in Dubai thinks in AED; a tester with ties to both Egypt and Saudi Arabia needs EGP and SAR simultaneously) — not just a configurable single second currency (Phase 9-small, below, confirmed to not cover this case at all).

### Phase 9-N — N configurable currencies, USD-anchored (APPROVED, this is what gets built)

**Status (2026-12-24):** sub-phases 1 to 6 merged 2026-12-13 to 2026-12-14 (PRs 63-69); the note below is how it stood on 2026-12-12.

**Status (2026-12-12):** the owner approved the revised plan "ESSA beyond two currencies" (a Claude Doc) and said "Build phases 1 to 3". Sub-phase 1 (data model + migration, schema 15) is built on `s72/9n-1-currency-list`, stacked on PR 62. The revised plan keeps the LBP rate fields as the source of truth for now: `rates.LBP` is a copy rebuilt from them at every load and write, and `currencies` lists USD, LBP and each foreign cash code, each with its decimals and symbol. Nothing reads either yet. Sub-phase 2 (one converter for any currency, through USD; a missing rate is left out, never 89,500) is built on `s72/9n-2-converter`, stacked on sub-phase 1, with a golden copy proving a USD/LBP account byte-identical in three zones. Sub-phase 3 (every conversion between two currencies through USD: debts, recurring caps, goals, the period close and a statement's re-anchor; the mistyped-entry check and the rate and amount limits per currency, LBP's L£500 and 100-to-10,000,000 unchanged) is built on `s72/9n-3-pair-arithmetic`, stacked on sub-phase 2; the golden copy still matches. Its close line for a currency with no rate is drafted wording, waiting for the owner. Asking the mistyped-entry question for other currencies in the entry forms waits for sub-phase 4. The owner then said "Start phase 4". The revised plan splits it: 4a (savings first) is built on `s72/9n-4a-savings-currencies`, stacked on sub-phase 3. The Currency screen adds a currency with its rate typed either way round, lists each with its rate both ways and its staleness (confirm or change), and "Cash & assets, by currency" shows it; accounts, assets and goals can be held in it at today's rate; two devices merge the list and the rates by code and day (each rate with its own edit stamp). A new currency's first rate covers the days before it. No schema change. All of its wording is drafted, waiting for the owner. Asked to work on another part while the earlier branches wait for him, 4b (entry forms and recurring items in any ledger currency) is built on `s72/9n-4b-entry-currencies`, stacked on 4a. The entry form, the edit sheet, recurring items and debts offer each of the person's currencies; each row keeps its own currency and is priced at its own day's rate; the mistyped-entry question is asked for a currency of 1,000 or more per dollar (LBP's L£500 unchanged) and names that currency; "looks like your salary", Log again, the history, trips and "This period's spending, by currency" handle it. Transfers (sub-phase 5), a split payment in two currencies (sub-phase 6), the wishlist and foreign cash forms stay USD and LBP. No schema change. Its new wording is drafted, waiting for the owner. Told to keep going through the phases, sub-phase 5 (exchanges) is built on `s72/9n-5-exchanges`, stacked on 4b. Money changed into any of the person's currencies is CUR-06's two linked transfers (not spending, asking where it went), paid in any of their other currencies; dollars can be received once a third currency exists; lira keeps its words and is paid in dollars; a code that isn't theirs stays a Travel exchange row and a cash sheet. A cash currency becoming a ledger one from a chosen day (question 4) is not built. No schema change. Its new line is drafted, waiting for the owner. Sub-phase 6 (close and counting) is built on `s72/9n-6-close-split`, stacked on 5. The period close and Balance Check take each account in its own currency up to $100,000,000 worth (a rial account was capped near $2,400), and a close record keeps a third currency's rate as `rateAtClose` on that account, beside `lbpRateAtClose` (the plan said one `ratesAtClose` per close; per account matches the arithmetic each row used). A split payment takes any two of the person's currencies, each leg asked the mistyped-entry question in its own currency; a USD/LBP account sees no change. No schema change. Its new toggle words are drafted, waiting for the owner.

**Why this is neither small nor large.** `toUSD(amount, currency, lbpRate)` already takes `currency` as an explicit parameter at every one of its ~33 production call sites (confirmed by direct grep, 2026-09-01) — it's never a global/implicit lookup. That's the load-bearing fact: replacing the scalar `lbpRate: number` with a map (`rates: Record<string, number>`) and having `toUSD` index by the currency it's already given is a **uniform, mechanical change** at nearly all 33 sites, not a redesign per site — the same class of touch Phase 9-small's own 170-of-172 finding already established, just applied to a lookup instead of a rename. The architecture stays USD-anchored throughout: N independent USD-rates, never an N×N cross-rate matrix — that's what Phase 9-large's "any pair, no privileged base" framing would actually require, and this doesn't.

**Real logic sites, not just naming (2 today, becomes N-aware, not N-times-larger):** the "amount < 500 in LBP looks like a mistyped USD entry" heuristic (`InputPanel.tsx:212`, `EditTransactionSheet.tsx:95`) is tuned to LBP's ~89,500/USD magnitude. For SAR (~3.75/USD) or EGP (~48/USD), that threshold is nonsense as written — a SAR entry of 500 is a completely ordinary, legitimate amount, not a likely mistype. **Owner's explicit requirement:** this becomes currency-relative (e.g., a threshold scaled by that currency's own rate, not a flat 500), not left as a single hardcoded constant with a new currency silently inheriting LBP's assumption.

**Migration:** cheap, not the expensive part. Wrap the existing scalar `lbpRate` and `lbpRateHistory` array into `{ LBP: oldValue }` / `{ LBP: oldHistory }` — non-clobbering, zero risk to existing USD/LBP data, identical shape to every migration this project has already shipped (2.5.1, 2.6.1, Phase 1.2's own currency migration).

**The genuinely new work is UI, not data:** Setup's rate field is one labeled number input today (`SetupScreen.tsx`) — becomes a repeatable list (pick a currency, enter its rate, add another). `CurrencyScreen.tsx`'s rate-history/devaluation-stress-test view is scoped to one currency today — needs a per-currency section or selector. Neither is a small tweak; both are real screen redesigns.

**Sub-phases, tests-first (money-adjacent), SAFE STOP after each — held for review, none merged without explicit go-ahead:**

1. **Data model + migration.** `Currency` widens from `"USD" | "LBP"` to an open string keyed against a new `currencies: string[]` list on `LocalFinancials` (which currencies this account has ever used, append-only — no removal once a transaction references one, matching every other "can't un-happen" constraint already in this codebase). `lbpRate`/`lbpRateHistory`/`DEFAULT_LBP_RATE` become `rates: Record<string, number>` / `rateHistory: Record<string, {ym,value}[]>`, migration wraps existing values under `"LBP"`. **Nothing reads the new fields yet** — same "invisible sub-phase" discipline as every prior Phase's sub-phase 1. SAFE STOP: trivial, `main` behaviorally identical, richer schema only.
2. **Conversion engine rewiring.** `toUSD`/`toUSDForMonth`/`valueForMonth`-family functions become map-aware (`rates[currency]` instead of a bare scalar). The ~33-site sweep: every call site threads `.rates` instead of `.lbpRate`. Tests-first: the exact multi-currency case written first (an account with USD + EGP + SAR transactions in the same month, each converting correctly against its own rate, none bleeding into another's). Still unwired from any NEW currency being selectable — existing LBP-only accounts must produce byte-identical output before this sub-phase is considered done, proven by re-running the full pre-existing currency test suite unchanged. SAFE STOP: the conversion layer is correct and proven, but nothing new is user-reachable yet.
3. **Mistyped-entry heuristic becomes currency-relative.** Tests-first: LBP at its existing ~500 threshold (regression-locked, must not change for current users), plus a currency with a materially different magnitude (e.g. SAR) proven NOT to false-positive at the same raw number. SAFE STOP: a narrow, self-contained fix, real behavior change but tightly scoped.
4. **Setup UI: add/manage N currencies.** The repeatable currency-picker-plus-rate-entry list, replacing the single LBP field. Each currency, once it has any transaction referencing it, becomes non-removable from the account (append-only `currencies` list, per sub-phase 1). SAFE STOP: real, user-visible, but additive — an LBP-only account sees no behavior change until they deliberately add a second currency.
5. **`CurrencyScreen.tsx`: per-currency rate history and stress test.** Extends the existing single-currency devaluation view to a per-currency selector or stacked sections. SAFE STOP: the last piece, completes the acceptance criteria below.

**Acceptance:** an account can hold transactions in USD plus any number of additional currencies simultaneously, each converting correctly against its own historized rate; a currency, once used, can't be silently reinterpreted as a different one later; the mistyped-entry guard doesn't false-positive on a legitimately-small amount in a low-magnitude currency; an existing USD/LBP account is byte-identical in behavior unless the owner deliberately adds a currency.

**Estimate: 4–6 sessions** (owner-approved at this range, 2026-09-01) — data model/migration (session 1), conversion engine + the 33-site sweep + tests (sessions 2-3), the mistyped-entry fix (partial session), Setup's multi-currency UI (session 4-5), CurrencyScreen's per-currency view (session 5-6). Scheduled **before the cohort launch** — update the Phase 2 precondition list and the sequencing summary below once sub-phase 1 actually starts.

**SAFE STOP** (Phase 9-N, per sub-phase above).

---

### Phase 9-large — any currency pair, currency-keyed conversion, no privileged base

**Why this is Phase-1-sized.** `Currency` is a closed 2-value union (`"USD" | "LBP"`, `client/lib/localData.ts:3`), and that assumption is load-bearing for this version specifically:
- Widening `Currency` to an open set (ISO codes), rippling into every `Currency`-typed field across `StoredTransaction`/`StoredRecurring`/`StoredGoal`/`StoredDebt`/`StoredAsset`/`TrackedBalance`.
- `lbpRate`/`lbpRateHistory`/`lbpRateAtEntry`/`DEFAULT_LBP_RATE` becoming a currency-keyed rate map (`exchangeRates: Record<string, number>`, and the historized equivalent) — a real data-model change, not a rename.
- `toUSDShared`/`toUSDForMonth`/`valueForMonth` (the entire conversion engine) assume exactly one foreign currency anchored against USD — generalizing to *any* pair, with no privileged base, is an architecture change to the conversion layer itself.
- Every currency-symbol/toggle site needs a symbol/formatting lookup instead of a binary choice.

Phase 1 (1.1–1.5) took multiple sub-phases to introduce exactly *one* additional currency correctly. This version is comparable in size, arguably larger.

**Acceptance (sketch, not final):** any currency pair, no privileged base; historized past-month figures for an account that switches currencies mid-history don't retroactively rewrite what was already shown.

**Not building before the cohort — no active argument for this version at all right now** (see small version below for the version that actually has a near-term case).

### Phase 9-small — second currency becomes a setting, still USD-plus-one

**The real ask, reassessed 2026-09-01.** The cohort is Lebanese, so LBP is correctly hardcoded for them — but Phase 2's market is the diaspora, and a Lebanese person in Dubai thinks in AED, not LBP. This version doesn't need any-currency-pair generality: USD stays the anchor, exactly as today, and the *second* currency becomes a user-chosen setting instead of a hardcoded literal.

**(a) How much of the 90/172-site estimate is real logic vs. naming.** Fresh grep, 2026-09-01: 172 occurrences across 23 files (the file count grew from 18 since this was last estimated — Batch A/B/C added new components). Broken down: `lbpRate` (89), `DEFAULT_LBP_RATE` (49), `lbpRateAtEntry` (20), `lbpRateHistory` (15) are all naming only. `"L£"` (20) is a cosmetic lookup. `=== "LBP"` comparisons (38) are mostly symbol/label selection, not behavioral branching. **Genuinely LBP-specific logic: exactly 2 sites** (`InputPanel.tsx:212`, `EditTransactionSheet.tsx:95`) — the "amount < 500 in LBP looks like a mistyped USD entry" guard, which embeds an LBP-specific magnitude assumption that doesn't generalize and needs to become conditional on `secondCurrency === "LBP"` rather than deleted. The devaluation stress-test on `CurrencyScreen.tsx` is mechanically generic already (only its copy is LBP-specific). **170 of 172 sites are rename-and-thread, not new logic** — real work, but TypeScript's own type system finds every site once `Currency` widens, unlike the large version's genuine architecture change.

**(b) Migration:** trivial. Schema v4→v5, one additive field `secondCurrency: string`, backfilled to `"LBP"` for every existing account — zero behavior change for current users, same non-clobbering pattern as every migration this session.

**(c) Rate history and the locked-at-setup decision (owner's decision, 2026-09-01):** `secondCurrency` is chosen once at setup and **never changeable afterward** — same rule, same reasoning, as goal currency (`addGoal`'s existing "locked at creation... changing it later would silently reinterpret" comment). `lbpRateHistory` stays one sequence, forever, under this rule — a user's second currency never changes, so there's never a second currency's history to reconcile against. **This is the design decision that keeps the small version small.** Allowing a later switch would require currency-keyed history, per-currency migrations, and a decision about what happens to reports that already showed the old currency's figures — that complexity is what makes the large version large. If switching is ever wanted, it gets designed as its own decision, not folded into this one.

**(d) Real size and timing:** not "a session," not Phase-1-sized — genuinely between the two. Estimate: 2–3 focused sessions (type widening + threading, a curated setup picker, scoping the 2 real logic sites, a copy pass on ~6-8 LBP-specific strings). **Recommended post-cohort:** delivers zero visible change for the current (100% LBP) cohort, and unlocks the diaspora market specifically, which isn't this launch.

**Acceptance:** a user picks their second currency once at setup (curated list, not full ISO-4217); every screen behaves identically for the chosen currency; the choice is permanently locked after first use.

**SAFE STOP** (both versions).

---

## Phase 10 — New sections (owner, 2026-12-21)

**Status:** all three merged 2026-12-22: Can I afford it? (PR 148), Yearly costs set aside (PR 149), Money you lent (PR 151). The owner's phone check pending.

The owner asked for a new section that would help, then, on three ideas, "Build everything till the end". In that order, one plan and one pull request each:

- **Can I afford it?** (`docs/plans/can-i-afford-it.md`): a screen after Projections; a price, one payment or every month, against what's free this cycle, your usual month, your monthly savings and your safety net. Reads the data, saves nothing. ✅ **Merged 2026-12-22 (PR 148).** Wording drafted, waiting for the owner.
- **Yearly costs set aside**: yearly bills from Recurring as a monthly amount to put aside. ✅ **Merged 2026-12-22 (PR 149).**
- **Money you lent**: who owes you, in which currency, paybacks kept out of income. New stored records (backup and sync affected). ✅ **Merged 2026-12-22 (PR 151).**
- **Bills before payday** (`docs/plans/bills-before-payday.md`): the Payday plan and Can I afford it count every bill before payday, not Renewing soon's 7 days. ✅ **Merged (PR 158).**
- **Quick cash logging** (`docs/plans/quick-cash.md`): "+ Log cash" on Home, a home-screen shortcut and an optional evening nudge on the phone, each opening a cash entry for today. ✅ **Merged (PR 159).**
- **Encrypted server backup** (`docs/plans/encrypted-backup.md`): the server copy is sealed on the device under a backup key that the password or the recovery code opens; the server refuses a plain copy over a sealed one. ✅ **Merged (PR 160)** on the owner's "Merge all eight" (23 Dec), after a fresh Neon backup branch. Switched on per account when a device has signed in with the password and made a new recovery code.
- **Bills logged by hand** (`docs/plans/hand-logged-bills.md`): a bill already logged by hand before payday is counted once in the Payday plan and Can I afford it. ✅ **Merged 2026-12-24 (PR 161).**
- **Months to save** (`docs/plans/months-to-save.md`): Can I afford it? counts the months for what you're short by, not the whole price. ✅ **Merged 2026-12-24 (PR 162).**
- **Cent rounding copies** (`docs/plans/rounding-copies.md`): the last six money figures round with roundMoney. ✅ **Merged 2026-12-24 (PR 163).**
- **Rate reminders** (`docs/plans/rate-reminders.md`): part 1, Home warns when an added currency's rate is 14 days old, as for the lira. ✅ **Merged 2026-12-24 (PR 164).**
- **Payday rate check** (`docs/plans/payday-rate-check.md`): in the first week of a cycle, Home asks about each rate not checked since payday. ✅ **Merged 2026-12-24 (PR 165).**
- **Cash below zero** (`docs/plans/cash-recount.md`): a cash balance below zero leaves net worth and is listed for a recount, not as owed. ✅ **Merged 2026-12-24 (PR 166).**
- **Payday cash count** (`docs/plans/payday-cash-count.md`): in the first week of a cycle, Home suggests counting cash not counted since payday. ✅ **Merged 2026-12-24 (PR 167).**
- **Cash out from a card** (`docs/plans/cash-from-card.md`): one tap above Transfer sets from a card to Cash. ✅ **Merged 2026-12-24 (PR 168).**
- **Payday exchange plan** (`docs/plans/payday-exchange.md`): the Payday plan says how many dollars to change for the lira bills before payday. ✅ **Merged 2026-12-24 (PR 169).**
- **Lent money reminder** (`docs/plans/lent-reminder.md`): a friendly message to edit, copy or open in WhatsApp and send yourself. ✅ **Merged 2026-12-24 (PR 170).**
- **Rate gain or loss** (`docs/plans/rate-gain-loss.md`): a line under net worth on what rate changes since payday did to what you hold outside dollars. ✅ **Merged 2026-12-24 (PR 171).**
- **Dollar share alert** (`docs/plans/dollar-share.md`): Home warns when less than half of what you own is in dollars. ✅ **Merged 2026-12-24 (PR 172).**
- **CI gaps** (`docs/plans/ci-gaps.md`): CI checks a pull request into any branch, reports coverage and audits dependencies without blocking; `.nvmrc` 24. ✅ **Merged 2026-12-24 (PR 173).**
- **Laptop test fixes** (`docs/plans/laptop-test-fixes.md`): "+ Log cash" always picks Cash, old-rate warnings stay on Home when bills are due, no overlaps at phone width in the wishlist and Money you lent, and every screen opens at its top. ✅ **Merged 2026-12-25 (PRs 175-178).**
- **Laptop test, four smaller findings** (`docs/plans/laptop-test-small-fixes.md`): the Payday plan names each bill once, the savings percentage says what it is of, Home's expected balances use today's rate, and Copy on a loan reminder says it copied. ✅ **Merged 2026-12-25 (PRs 179-182).**
- **Android test app** (`docs/plans/android-test-build.md`): after each merge, an installable "ESSA Test" for the owner's phone that updates in place (PR 183), and says when a newer one is ready (PR 184). Merged 26 Dec 2026.
- **Encrypted backup keys** (`docs/plans/sealed-backup-keys.md`): a new password or recovery code opens the encrypted copy at once, also when the phone is lost right after, the network fails halfway or a second phone holds the old keys. Merged 26 Dec 2026 (PR 185).

**SAFE STOP.**

---

## Deferred backlog

Not scheduled. Each requires an explicit decision to activate.

| Item | Why deferred | Trigger to revisit |
|---|---|---|
| Next.js 14→16 (rewrite-smuggling CVE) | Major version bump; adversary must be positioned on infrastructure path; not a ten-person risk. **Updated 2026-11-05: 14→15 is done.** Next.js 15.5.28 merged 2026-10-19 (`3e4f4f4`, SEC-K1). 15→16 remains deferred. Whether 15.5.28 already closes the CVE this row names was not checked in this pass: UNKNOWN | After cohort is stable, or any sign of exploitation |
| Finding 2.2.16 — server-side registration gap | Zero of 36 live rows affected; naive fix is an account-takeover bug | If any account is found in the gap state |
| Email ownership verification | Enables email squatting; support friction, not data exposure | If squatting actually occurs, or before public launch |
| Password change while signed in | Path exists via recovery code. **Built 2026-12-29:** Profile, Password (`docs/plans/change-password.md`) | — (built) |
| Staging environment (option B) | New infrastructure; runbook written and ready | After cohort is live and stable |
| Environment identifier in `/api/health` | Bundle with staging work | With staging |
| Server-side admin gating | Nothing cross-user behind the gate | If anything sensitive is ever added to `/admin` |
| Dual-currency single transaction (one bill paid partly USD, partly LBP — e.g. $10 + L£200,000) | Real gap, but small compared to Phase 9 above — added 2026-08-25. `StoredTransaction` has exactly one `amount`+`currency` pair; a schema-level split (`amount2?`/`currency2?`) would touch every one of the dozens of `t.amount`/`t.currency` read sites across the app. The pragmatic version doesn't touch the schema at all: one form submission in `InputPanel.tsx` creates *two* ordinary `StoredTransaction` rows (one per currency), no new fields, no consumer changes needed anywhere else — sized at roughly a day, not a phase. Minor accepted tradeoff: two line items in Transactions instead of one for what was conceptually a single payment. **Built 2026-08-31** (`4c7a662`; row corrected 2026-11-23, session 61): the entry form's "Split across USD and LBP" logs the two ordinary rows, one per currency, as the pragmatic version above | — (built) |
| React 18→19 | Major version, real breaking changes (new JSX runtime expectations, `ref` as a plain prop, several removed legacy APIs) — added 2026-08-29, external audit AUD-14/`PROCESS_IMPROVEMENTS` §5. React 19 is Next.js 15+'s own baseline, not something to upgrade independently of Next | Bundle with the Next.js 14→16 upgrade above — don't upgrade React alone first. **Done 2026-10-19:** React 19 merged with Next.js 15.5.28 (`3e4f4f4`) |
| ESLint 8→9 + `eslint-config-next` | ESLint 9's flat-config format is a real authoring-format breaking change; `eslint-config-next` (pinned to Next 14.2.35 when this was written; `^15.5.28` since `3e4f4f4`, 2026-10-19, ESLint itself still 8) needs its own compatible bump at the same time, they're coupled — added 2026-08-29, AUD-14 | When `eslint-config-next` ships a version that supports flat config cleanly against whichever Next version is current then, or bundle with the Next.js upgrade |
| Tailwind 3→4 | Significant rewrite (new engine, different config authoring) with no security driver — purely a DX/performance upgrade. Real regression risk specific to this app: 6 themes, every one needs to render identically after the bump — added 2026-08-29, AUD-14 | Post-cohort, when there's time to visually re-verify all 6 themes end to end, not squeezed in alongside other work |
| Prisma 5→6 (server) | Major version — added 2026-08-29, AUD-14 | Review the Prisma 6 migration guide and confirm a supported window against whichever Postgres/Neon version is in production at the time |
| Zod 3→4 (server) | Major version, several schema-authoring APIs changed — added 2026-08-29, AUD-14. **Done 2026-10-30** (row corrected 2026-11-09, session 45): zod 4.6.7 merged with the server's runtime advisories (`41fbf05`, merge `abbf3ae`, owner's session 30); `server/package.json` reads `^4.6.7` | — (done) |
| Server-side test infrastructure (no lint or test script in `server/` at all) | Real gap — `normalizeSync.ts` has several confirmed, unaddressed correctness gaps (AUD-17 through AUD-20) that a minimal test suite covering its pure transform functions would catch automatically on every future change to `StoredTransaction`/`StoredRecurring`, instead of relying on a periodic manual audit to notice drift again. Not decided now — a real new-tooling decision (which runner, what to actually test given most of this file is DB-coupled), not a one-line CI wiring fix — added 2026-08-29, `VERIFICATION_2026-08-28.md` VER-05, `PROCESS_IMPROVEMENTS` §4. **Tests: done** (row corrected 2026-11-09, session 45). `server/` has `npm test` (vitest, since `eb11ed6`, 2026-09-29; 19 test files) and `typecheck:tests`, and CI's server job runs both after `npm run build`. **Lint: done** (session 51, review 51 A): `npm run lint` in `server/` mirrors the client's ESLint 8 setup (the parser and its one rule that isn't about React, Next or accessibility; the client turns on no @typescript-eslint rule), and CI's server job runs it. `normalizeSync.ts` itself is no longer written (2.4.132 step 1) | — (done; stricter rules, eslint:recommended and @typescript-eslint/recommended on both sides, built in session 52, merged in session 53) |
| Real server-side transmission for `about/page.tsx`'s feedback form | The form used to write to the *submitting user's own* `localStorage` and transmit nothing — fixed 2026-08-29 (pre-cohort completion plan) with a pre-filled `mailto:` link, which genuinely reaches the owner today and was the explicitly-approved stopgap. The real fix (a dedicated endpoint distinct from `/api/events`'s deliberately allow-list-only design, plus a decision on where free-text feedback is actually stored so it's readable — a log line nobody greps is barely better than the localStorage bug it replaces) is real feature work, not folded into the stopgap | Post-cohort, or sooner if `mailto:`'s reliance on the user having a configured default mail client turns out to be a real friction point in practice |

---

## Sequencing summary

```
Phase 0    Loose ends                — ✅ complete 2026-08-18
Phase 1    Dual-currency             — ✅ complete 2026-08-21
Phase 2.5  Recurring confirm-on-due  — merged; the owner's live check pending (its status line)
Phase 2.6  EF/debt ledger-derived    — merged (4a77742; 2.6.4 at 22d2b1f); the owner's live check pending
Phase 2.7  Sync merge (transactions) — all three sub-phases merged (3a225da); the owner's mark: UNKNOWN
Phase 2.8  Goal progress from ledger — plan H 5a (72de874), 2.8.5 (5a5ef2c), LB2's merge fix and 2.8.1–2.8.3 merged; 2.8.4 on
Phase 2    COHORT LAUNCH             — not yet: its preconditions (below) aren't all marked complete
Phase 3    Recurring end dates       — built: installments, the step change, P3-A/B/C, the due reminder; the owner's check pending
Phase 4    Goal feasibility          — ✅ complete 2026-09-01
Phase 5    Monthly report            — built (session 57): screen and shared image; PDF not built; the owner's phone check pending
Phase 6    Spending intelligence     — built: your usual month (session 61); bills you log by hand (session 62); the owner's check pending; plan D's daily spend page merged 2026-12-14, its calendar view merged 2026-12-17 (PR 106)
Phase 7    PWA / offline             — partly built: offline shell, P1/P2/P3/P5 (f5b82bc); P4 not started; store app (Capacitor) items 1-9 draft PRs, docs/plans/phone-app.md
Phase 8    Arabic / RTL              — part 1, Arabic digits, live; French and Arabic approved (docs/plans/arabic.md), part 2 live out of sight, part 3 in draft
Phase 9    Generalized currency      — 9-N approved 2026-09-01; sub-phases 1 to 3, 4a, 4b, 5 and 6 merged 2026-12-13 to 2026-12-14 (PRs 63-69)
Phase 10   New sections              — all three merged 2026-12-22 (PRs 148, 149, 151); the owner's check pending
```

**Critical path to the cohort:** Phase 2's preconditions (Phase 2 section, below Phase 2.8). Everything after Phase 2 waits on evidence from real users.

**Note (2026-11-09, session 45):** the diagram is rewritten. Each line comes from that phase's own status line, and each merge was re-checked as an ancestor of `main`. The order is unchanged. Sequencing authority is still Amendment 13 (the 2026-09-02 note below). This replaces the 2026-11-05 truth-pass note, which recorded the diagram as out of date.

**Note (2026-09-02; its first sentence superseded 2026-11-09, the diagram now rewritten): the diagram above predates several completed phases (2.6, 2.6.4, 2.7 are all merged and live; Phase 9 was re-split into 9-N, approved before cohort) and is not being rewritten here — not in scope for this note.** Current sequencing authority is `docs/AUDIT_2026-08.md`'s Amendment 13: the owner reframed the launch goal from "pre-cohort polish" to "daily-use completeness" (never needing a spreadsheet or mental arithmetic to correct a number ESSA shows), triggering a full re-triage. Approved build order, ahead of Phase 9-N and the deferred backlog above: (1) TRANSFER retag sign bug [2.4.56], (2) Balance Check re-anchoring [2.4.53], (3) reimbursement repayment quick-entry [2.4.55 remainder], (4) goal `currentAmount` derivation [2.4.57, scope before building; **core built and merged as plan H 5a, 2026-10-09 — see Phase 2.8 for what remains**], (5) Overview past-month view [scope before building], (6) cross-device non-transaction merge detection [2.4.52, detection-only]. The original 9-item pre-cohort queue, Phase 9-N, and F4-F7 stay explicitly logged, not abandoned, sequenced behind this list.

---

## Session protocol

Open a session by stating which phase and sub-phase is being worked, confirming its dependencies are complete, and presenting a plan. Wait for approval.

Close a session by stating what shipped, what did not, whether `main` is in a SAFE STOP state, and what the next session should pick up. **If `main` is not in a safe state, say so explicitly and first** — that is the single most important line in any session summary, because the next session may be three weeks away.
