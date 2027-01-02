# ESSA — Earn · Spend · Save · Achieve

A local-first personal finance tracker: 50/30/20 (or custom) budget tracking, a Financial Health Score, an emergency fund tracker, Snowball/Avalanche debt payoff projections, and milestone goals with required-monthly-contribution math. Supports USD and LBP (Lebanese Pound) with a user-set exchange rate.

**Stack:** Next.js 15 (App Router, TypeScript) + Tailwind CSS + Recharts · Node.js/Express · Postgres (Neon) + Prisma (optional cross-device sync).

---

## How it actually works

**Your financial data lives in your browser, not in a database.** Everything — transactions, goals, debts, recurring payments — is stored in `localStorage`, encrypted at rest (AES-GCM), and all dashboard math (health score, debt payoff plans, goal projections) runs client-side in [`client/lib/computeDashboard.ts`](client/lib/computeDashboard.ts). There is no server-side session or user database backing sign-in.

**The Express + Postgres backend is optional and does one thing today, sync:**
1. **Sync** (`/api/sync/push` / `/api/sync/pull`) — lets you carry your data to a second device. Push uploads a JSON blob keyed by email; pull downloads it. Protected by a token derived from your account password (see [Security model](#security-model)) — the server never sees your password. **The uploaded blob is encrypted on the device** (AES-256-GCM) under a backup key of its own, wrapped once under a key from the password and once under a key from the recovery code (PBKDF2, 600,000 rounds), so either opens it on a new device; the server stores it as sent and can't read it ([`client/lib/backupKey.ts`](client/lib/backupKey.ts), [plan](docs/plans/encrypted-backup.md)). A copy is sealed only once a device holds both wraps' keys; until then (accounts made before the change, until a new recovery code) it goes as plain JSON, and the server refuses a plain copy over a sealed one. See [`client/app/security/page.tsx`](client/app/security/page.tsx) for the full explanation.
2. **Analytics warehouse: no longer written.** The star-schema tables (`dim_date`, `dim_category`, `fact_transaction`, etc. — see [`prisma/schema.prisma`](server/prisma/schema.prisma)) and the BI views are still in the schema, but a push doesn't fill them any more (2.4.132; the note in [`server/src/routes/sync.ts`](server/src/routes/sync.ts) says why: the decomposition ran after the push had already answered `ok`, sometimes failed without anyone seeing, and nothing reads the tables). Rows written before that stay until the account is deleted, which still purges them (`deleteAllDataForEmail` in `server/src/lib/normalizeSync.ts`). LB6: the one-time migration `server/prisma/migrations/20261212180000_lb6_remove_unprotected_warehouse_copies` removes those older rows for every account except protected-domain ones, which the owner chose to keep for now; the tables and views stay.

If you never run the server, the app works fully offline — sign-up, sign-in, and all the screens work purely against `localStorage`.

**The monthly report is made on your device too.** The Monthly report screen builds one period from the data in your browser; "Share this report" asks first, then draws an image on the device and hands it to the phone's share sheet (or downloads it). Nothing is uploaded.

---

## Repository layout

```
Finance-Prodigy/
├── client/                        # Next.js app — the actual product
│   ├── app/
│   │   ├── page.tsx                   # Main app shell: auth gate + all screens (Overview, Budget, Goals, Debts, Transactions)
│   │   ├── error.tsx, global-error.tsx  # Client-side error boundaries (friendly screen, not Next's default crash page)
│   │   ├── sign-in/, sign-up/         # localStorage auth
│   │   ├── recover/                   # Forgot-password flow (recovery code, see Security model)
│   │   ├── profile/                   # Account settings, theme picker, sync push/pull, data export, analytics switch
│   │   ├── about/, terms/, privacy/, security/  # FAQ, Terms of Service, Privacy Policy, Trust & Security
│   │   ├── admin/                     # Diagnostics: API health, registered users, sync status — gated to admin accounts only (see Security model)
│   │   └── api/[...path]/route.ts     # Forwards /api/* to the Express server (see API_URL and ESSA_PROXY_KEY below)
│   ├── lib/
│   │   ├── auth.ts                    # Sign-up/in/out, password hashing, recovery, sync-relink token
│   │   ├── crypto.ts                  # AES-GCM encryption + the DEK-wrapping scheme behind recovery codes
│   │   ├── localData.ts               # Data types + encrypted localStorage load/save
│   │   ├── computeDashboard.ts        # Pure function: your data → everything the dashboard shows
│   │   ├── syncService.ts             # Push/pull/relink to the Express API (relative /api/* paths)
│   │   ├── analytics.ts               # First-party-only product analytics (on by default; Profile turns them off)
│   │   └── statementImport/           # Bank-statement PDF import: text extraction, one bank's parser, category guessing
│   ├── components/
│   │   ├── screens/                   # One component per screen (Budget, Goals, Debts, Transactions, Statistics, Currency, Wishlist, …)
│   │   ├── shell/                     # TopBar, Sidebar, BottomNav, SyncDot — the app chrome around each screen
│   │   ├── charts/                    # Donut and other chart primitives
│   │   └── FinancialDashboard.tsx, InputPanel.tsx, OnboardingChecklist.tsx, EssaBrand.tsx, …
│   ├── contexts/
│   │   └── ThemeContext.tsx           # The 6-theme system (light/dark-aware, per-account persisted)
│   ├── public/                        # manifest.webmanifest, sw.js, icons — PWA/installable support
│   └── next.config.js                 # Security headers; its /api rewrite is only the route's fallback
├── server/                        # Express API — sync (the analytics warehouse is no longer written)
│   ├── prisma/
│   │   ├── schema.prisma              # user_sync (the backup) plus the old warehouse tables, no longer written
│   │   ├── analytics_views.sql        # BI-facing views (vw_fact_ledger, vw_monthly_bucket, vw_category_variance)
│   │   └── seed.ts                    # Master calendar, category tree, demo user
│   ├── src/
│   │   ├── index.ts                   # Bootstrap, CORS, helmet, rate limiting, error handling
│   │   ├── routes/sync.ts             # push / pull / relink / delete
│   │   ├── routes/auth.ts             # check-email (interim cross-device duplicate-email warning), email-code and email-confirm
│   │   ├── routes/events.ts           # Analytics event sink — allow-listed event names only
│   │   └── lib/{normalizeSync,logger}.ts  # Account deletion's purge of old warehouse rows (the decomposition is no longer called) + structured JSON logging
│   └── .env.example
└── demo/
    └── momentum-planner.jsx           # Standalone interactive planner, no backend — a design reference, not part of the app
```

---

## Quickstart

### Client only (no server, fully functional)

```bash
cd client
npm install
npm run dev
```

Open http://localhost:3000, sign up, and start using it. That's it — sync is opt-in from the Profile page.

### With sync (optional)

You'll need a Postgres database — [Neon](https://neon.tech) (free tier) works well and is what this is verified against; any Postgres 14+ host works the same way.

```bash
cd server
npm install
cp .env.example .env        # fill in DATABASE_URL + DIRECT_URL — see below
npx prisma migrate deploy   # applies the existing migrations
npx prisma generate
npx prisma db seed          # master calendar + category tree (safe to re-run)
npm run dev                 # → http://localhost:4000
```

In another terminal:

```bash
cd client
npm install
npm run dev                 # → http://localhost:3000
```

Then in the app: Profile → Push (uploads your local data) or Pull (restores from server, e.g. on a second device).

---

## Environment variables

| Variable | Where | Example | Purpose |
|---|---|---|---|
| `DATABASE_URL` | `server/.env` | `postgresql://USER:PASSWORD@HOST-pooler/DBNAME?sslmode=require&pgbouncer=true` | Pooled Postgres connection (Prisma) — what the running app uses |
| `DIRECT_URL` | `server/.env` | `postgresql://USER:PASSWORD@HOST/DBNAME?sslmode=require` | Non-pooled connection — Prisma Migrate needs this because PgBouncer's transaction pooling mode doesn't support the prepared statements migrations use |
| `PORT` | `server/.env` | `4000` | Express listen port |
| `CLIENT_ORIGIN` | `server/.env` | `http://localhost:3000` | CORS allow-origin |
| `APP_ORIGINS` | `server/.env` | unset (or `https://localhost,capacitor://localhost`) | Extra origins allowed to call the API, comma-separated: the phone app's own (Android serves its pages from `https://localhost`, iPhone from `capacitor://localhost`). Only bare `https://` or `capacitor://` origins count; anything else is ignored. Unset, only `CLIENT_ORIGIN` is allowed, as before |
| `OWNER_EMAIL` | `server/.env` | unset | The account that may publish changes to the French and Arabic lines (`server/src/lib/owner.ts`). It needs its backup on. Unset: nobody can |
| `LOG_EMAIL_KEY` | `server/.env` | 32 random bytes as hex (64 characters) | Key for the HMAC references that stand in for email addresses in log lines. Unset or shorter than 32 characters: accounts are logged as `unkeyed` and the server warns at startup. It also keys the `sign_in_guard` table (`docs/plans/lock-kept.md`): unusable, the wrong-password limit lives in memory; changed, it starts again. The emailed code uses it too (`docs/plans/email-code.md`) |
| `EMAIL_CODE_URL` | `server/.env` | `https://script.google.com/macros/s/…/exec` | The Google script that emails the code confirming an address (`server/email-script/Code.gs`; setup in `docs/plans/email-code.md`). Unset, or without `EMAIL_CODE_KEY` or the `email_check` table, ESSA asks nobody for a code |
| `EMAIL_CODE_KEY` | `server/.env` | shown by the script's `setUp` | The key that script answers to. At least 32 characters |
| `ESSA_PROXY_KEY` | `server/.env` and `client/.env` (the same value in both) | 32 random bytes as hex (64 characters) | Shared secret between the site's `/api` route and the server, so the rate limits count each person rather than the site's proxy. The route sends the caller's address with it, and the server believes that address only when the secret matches. Unset or shorter than 32 characters: nothing is sent and the limits count by the address that connected, as before. Never give it a `NEXT_PUBLIC_` name |
| `API_URL` | `client/.env` | `http://localhost:4000` | Where the site's `/api` route (`app/api/[...path]/route.ts`) forwards `/api/*` to — the website only ever calls relative `/api/*` paths, so this is the one place that needs to change for a deployed setup (e.g. your Render API URL). The phone app build calls the server directly instead (`NEXT_PUBLIC_ESSA_API_BASE`) |
| `NEXT_PUBLIC_ESSA_API_BASE` | `client/.env` (read only by `npm run build:app`, the phone app build) | `https://your-api.onrender.com` | The server's bare https origin, which the phone app's pages call directly (they have no `/api` route of their own). Required by the app build, which refuses to start without it; the website build ignores it. Plan: `docs/plans/phone-app.md` |
| `ESSA_CSP_REPORT_ONLY` | `client/.env` (read at build time; on Vercel, the project's environment, then a redeploy) | unset (or `1`) | The content security policy (`client/securityHeaders.js`) is enforced; leave this unset. `1` switches it back to report-only: violations are reported, nothing is blocked. The rollback if the enforced policy blocks something it shouldn't |
| `VERCEL_GIT_COMMIT_SHA` | set by Vercel at build time | (none locally) | Not configured by hand. `sw/build-sw.mjs` puts its first 7 characters in the service worker so Profile can show which commit a phone is running; unset, the version shows the build ID only |

On Neon specifically: both URLs come from the same project's Connect panel — `DATABASE_URL` is the default pooled one it shows you, `DIRECT_URL` is the same string with `-pooler` dropped from the hostname and `pgbouncer=true` removed.

---

## Deployment

**Code-side readiness (everything that doesn't require an external account) is done:** input validation, rate limiting, security headers, structured logging, client-side error boundaries, an admin diagnostics page gated to admin accounts (checked in the browser only; the server has no admin accounts), Terms of Service + Privacy Policy + a Trust & Security page, PWA installability, and a full green run of `tsc --noEmit` + the test suite + production builds for both client and server (Postgres migrations included) against a live Neon database. See [`client/app/security/page.tsx`](client/app/security/page.tsx) for the plain-language version of what is and isn't protected.

**Verified against a real cloud database (Neon):**
- `cd server && npm install && npm run build` (`prisma generate && tsc`) builds clean standalone.
- `npx prisma migrate dev` + `npx prisma db seed` against a live Neon Postgres project, run twice — the seed is genuinely idempotent (second run: 0 rows inserted, all already existed).
- `npm run dev` against Neon's pooled connection, then real `/api/sync/push`, `/pull`, `/relink`, and `DELETE` round trips against it (verified with throwaway test records, cleaned up after).
- `cd client && npm run build && API_URL=http://localhost:4000 npm start` — the **production** build (not `next dev`) serves correctly and `next.config.js`'s `/api/*` rewrite honors `API_URL` as documented.
- CORS: the server always responds with the configured `CLIENT_ORIGIN` value in `Access-Control-Allow-Origin`, regardless of the request's actual `Origin` header — this is what makes a browser reject responses to any page that isn't running at `CLIENT_ORIGIN`, even though a non-browser client like `curl` won't visibly enforce that itself.
- `/admin` redirects any signed-in user whose account isn't marked `isAdmin` (and any signed-out visitor) back to `/`, confirmed against a real production build (`next build && next start`) with a non-admin session.

**Hosted:** the client runs on Vercel and the server on Render, with the database on Neon.

**Not yet verified — requires an actual account/host, so this is deliberately scoped out until you want to commit to one:**
- A real domain name + SSL certificate.
- Safari/iOS testing on an actual device — the calendar-picker button (`DateFieldDMY` in `client/components/form/Primitives.tsx`) uses `HTMLInputElement.showPicker()`, which has a `.focus()` fallback if unsupported but hasn't been confirmed to feel right on real iOS Safari.
- A rollout decision on whether to open signup to strangers immediately or run a private beta first — recommended, since no amount of code review substitutes for real usage surfacing what it can't predict.

---

## Security model

- **Encryption key:** a random 256-bit key (DEK) generated per account (one made before 4 July 2026 starts with a key derived from its password until it is replaced; [plan](docs/plans/older-data-keys.md)). It's wrapped (encrypted) once under a key derived from your password, and once under a key derived from a one-time **recovery code** shown at sign-up. Either one unlocks the same DEK.
- **Forgot your password?** Use the recovery code shown at sign-up (`/recover`). There is no email-based reset — if you lose both the password and the recovery code, that account's data is unrecoverable by design (that's what "encrypted" means).
- **Passwords** are hashed with PBKDF2-SHA256 (600,000 rounds, random per-account salt; an older hash took 120,000, and is remade at the next sign-in with the password) before ever touching `localStorage`.
- **Sync auth:** push/pull require a token derived from your password (PBKDF2, 600,000 rounds in all, independent of the encryption key; [plan](docs/plans/stronger-passwords.md)). The server stores only a hash of it, never the token, never your password. The first push for an email registers the hash (trust-on-first-use); every push/pull after that must match.
- **Password reset re-links sync automatically.** Resetting your password (`/recover`) changes the sync token, which used to leave the server stuck expecting the old one until the `user_sync` row was cleared by hand. A second, independent token derived from your recovery code (`POST /api/sync/relink`) now proves ownership across the reset instead — the old recovery code is exactly what `/recover` already required you to type in. This only works if the account had synced (pushed) at least once before the reset, since that's the only point a recovery token gets registered server-side in the first place; accounts that had never synced simply register fresh on their next push, same as a brand-new account.
- **Deleting your account also purges the server-side copy.** `DELETE /api/sync` (called automatically from Profile → Delete account) removes the `user_sync` backup row and everything derived from it in the analytics warehouse, not just your local browser data.
- **API hardening:** every request body is validated with zod (malformed requests get a 422, not a crash); `/api/sync/*` and `/api/auth/*` are rate-limited; security headers are set via `helmet`; the admin diagnostics page redirects any signed-in user whose own account isn't marked `isAdmin` (and any signed-out visitor) rather than just being link-hidden.
- **Cross-device signup collisions:** there's no real server-side user registry (see Roadmap below), so `GET /api/auth/check-email` is an interim, narrower check — it can only tell you "this email has synced before," which is enough to warn someone signing up with an email that already has data elsewhere before they invest in an account that'll conflict with it.

---

## Roadmap

- **Server-side accounts** — the architecturally "correct" long-term fix for real password reset (email-based) and multi-device sync without the recovery-code workaround. Requires real user records + sessions on the server, migrating sign-up/sign-in off `localStorage`, and deciding whether to cut over to the normalized SQL tables as the source of truth. Sizable, deliberately scoped as its own future project — not a quick add-on.

---

## Testing

```bash
cd client
npm test              # run once
npm run test:watch    # watch mode
npm run test:coverage # with coverage report
```

Vitest, covering the money-math engines and security-critical code: `computeDashboard.ts` (health score, budget pace/rollover, debt plan, net worth, balance reconciliation — plus a timezone-isolated companion, `computeDashboard.tz.test.ts`, see below), `debtEngine.ts` (Snowball/Avalanche simulation, likewise split into a `.tz.test.ts` companion), `localData.ts`'s date-math helpers, `printReport.ts` and `statementImport/neoBankAudiParser.ts` (PDF report generation and bank-statement parsing), `crypto.ts`/`auth.ts`/`syncService.ts` (envelope encryption, password hashing, sign-up/in/recovery flows, push/pull), and — via `@testing-library/react` — real component-level tests (`app/admin/page.test.tsx`, `components/screens/StatisticsScreen.test.tsx`) for logic that can't be expressed as a pure function. A `.tz.test.ts` file exists specifically where a test needs `process.env.TZ` changed to reproduce a bug at all: V8/Node caches the resolved timezone per-process and doesn't reliably re-read the env var afterward, so those cases are isolated into their own file (Vitest's default per-file worker) rather than risk corrupting every other date-dependent test in a shared one. The server has its own Vitest suite in `server/test` (`cd server && npm test`), which CI runs against an in-memory stand-in for the Prisma client, so it never needs a database.

`tsc --noEmit` and `npm run build` remain the other correctness checks.

---

## Demo

`demo/momentum-planner.jsx` is a standalone interactive planner — the debt payoff simulation and rollover waterfall running on sample data, no backend required. A design reference, not part of the running app.
