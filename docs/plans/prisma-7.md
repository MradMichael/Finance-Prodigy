# Prisma 7 upgrade: plan

**Status:** plan only, waiting on the owner's yes. Nothing is built, merged or deployed. Dependabot PR #93 (Prisma CLI 5 to 7) stays open and unmerged; its server check fails because Prisma 7 no longer accepts connection URLs in `schema.prisma`.

**Pillar:** keeping the base safe. No user-facing change is intended.

**Cost before starting:** step A is small (2 files). Step B touches about 12 files and needs one working session plus a scripted run against the Neon `dev` branch.

---

## 1. How the server reaches Neon today

Checked in code, not inferred.

| Piece | Where | What it does |
|---|---|---|
| Client | `server/src/lib/prisma.ts` | One shared `new PrismaClient()`; Prisma's built-in engine opens and pools connections |
| App connection | `schema.prisma` `url = env("DATABASE_URL")` | Neon's pooled URL (`-pooler` host, `pgbouncer=true`) |
| Migrate connection | `schema.prisma` `directUrl = env("DIRECT_URL")` | Neon's direct URL, used by `prisma migrate deploy` |
| Prisma errors the server relies on | `src/routes/sync.ts`, `src/lib/normalizeSync.ts` | `P2002` (unique clash), `P2025` (not found), `P2028` and `PrismaClientInitializationError` (treated as "database unreachable, retry"), `P2034` (serializable transaction conflict, retried) |
| Transactions | `src/routes/sync.ts` (two places) | Interactive transactions at `Serializable` isolation |
| Seed | `package.json` `prisma.seed`, `prisma/seed.ts` | Its own `new PrismaClient()` after the seed guard |
| Tests | `test/support/setup.ts`, `test/isolation.test.ts` | Mock `@prisma/client` so no real client can exist; an in-memory fake stands in |
| Render | build `npm install && npm run build` (`prisma generate && tsc`), start `npm start` | Reads `DATABASE_URL` and `DIRECT_URL` from Render's settings |

The schema has 13 models, no implicit many-to-many relations, no `Bytes` fields, no middleware (`$use`) and no metrics, which are the features Prisma 6 and 7 change or remove. There are 4 migrations.

## 2. What Prisma 7 changes for ESSA

From Prisma's own upgrade guide (https://www.prisma.io/docs/guides/upgrade-prisma-orm/v7) and generator reference (https://www.prisma.io/docs/orm/v7/prisma-schema/overview/generators):

1. **The connection moves into our code.** Prisma no longer opens connections itself. The server passes it a driver adapter: `@prisma/adapter-pg`, which uses the standard `pg` driver. The pool, its timeouts and its SSL handling become `pg`'s, not Prisma's.
2. **URLs leave `schema.prisma`.** The app's URL is given to the adapter in `src/lib/prisma.ts`. The Migrate CLI reads its URL from a new `server/prisma.config.ts`, which must point at the direct URL.
3. **The client is generated into the repo's source tree** (`output` is required), and imports change from `@prisma/client` to that folder. The new `prisma-client` generator supports CommonJS through `moduleFormat = "cjs"`, so the server stays CommonJS.
4. **`.env` is no longer loaded automatically.** Render sets real environment variables, so production is unaffected. Local runs of the CLI need `dotenv` in `prisma.config.ts`.
5. **Seed settings move** from `package.json` to `prisma.config.ts`.
6. **Certificates are checked strictly**, and `pg` has no connection timeout by default (Prisma 5 had 5 seconds).
7. Minimums: Node 20.19 (Render runs 24) and TypeScript 5.4 (the server has ^5.4.5).

**No database change.** No new migration, no change to existing migration files, no change to `migration_lock.toml`. Render's environment variable names stay `DATABASE_URL` and `DIRECT_URL`, so no Render setting changes.

## 3. Recommendation: two PRs, one behaviour each

**PR A: Prisma 5 to 6.** Same engine, same connection, same `schema.prisma`. Changes only `server/package.json` and the lock. Needs all four CI legs green. This separates Prisma 6's own changes from the connection change.

**PR B: Prisma 6 to 7 with the `pg` adapter.** Everything in §2. Merged only after PR A, a passing dev-branch run (§5) and the owner's live check.

Dependabot's #93 closes once PR B merges.

## 4. Files PR B changes

| File | Change |
|---|---|
| `server/package.json`, lock | `prisma`, `@prisma/client` 7; add `@prisma/adapter-pg`, `pg`, `@types/pg`, `dotenv`; remove the `prisma` block |
| `server/prisma.config.ts` (new) | schema and migrations paths, seed command, `datasource.url` = `DIRECT_URL` |
| `server/prisma/schema.prisma` | generator `prisma-client`, `output = "../src/generated/prisma"`, `moduleFormat = "cjs"`; datasource keeps only `provider` |
| `server/src/lib/prisma.ts` | build `PrismaPg` from `DATABASE_URL` with an explicit pool size, a connection timeout sized for Neon waking from sleep, and SSL left at full checking |
| `server/src/routes/sync.ts`, `server/src/lib/normalizeSync.ts` | import `Prisma` from the generated folder; error checks kept, see risk R1 |
| `server/prisma/seed.ts` | same adapter; seed guard still runs first |
| `server/test/support/setup.ts`, `server/test/isolation.test.ts`, `server/test/support/fakePrisma.ts` | mocks move to the generated path; layer 1 must still refuse any real client |
| `.gitignore` | ignore `server/src/generated/` (rebuilt by `prisma generate` on every build) |
| `README.md`, `docs/STAGING_ENVIRONMENT_RUNBOOK.md` | how the two URLs are now read; local `.env` loading |

New tests:
- The client module builds its adapter from `DATABASE_URL` and refuses to start when it is missing.
- The isolation test still proves no real client can be constructed in the test process.
- `sync.ts`'s error handling is tested against the error shapes the adapter actually produces (taken from the dev-branch run).

## 5. Testing on the Neon `dev` branch

`dev` (`br-jolly-tree-atn36u5u`) holds the schema only, no real data. With the owner's yes, run PR B's server locally against it:

1. `prisma migrate status` through the new config: 4 migrations applied, nothing pending.
2. Start the server; sign up one throwaway test account; push and pull a few records through sync; read them back.
3. Force each error path `sync.ts` depends on and confirm the code and class it sees: a unique clash (`P2002`), two concurrent serializable writes (`P2034`), a missing row (`P2025`), and an unreachable host (still classed as "retry").
4. Suspend the dev compute, then confirm the first request still succeeds within the timeout.
5. Delete the throwaway account from `dev`.

No step touches the production branch, Render or Vercel. Results go in the PR as a CI-style artifact, not in the repo.

## 6. Risks

| # | Risk | What we do |
|---|---|---|
| R1 | Under the adapter, some database errors may not arrive as the same Prisma codes. Users have reported unique-clash errors not arriving as `P2002` with an adapter. `sync.ts` decides retry, conflict and "not found" from these codes. | §5 step 3 proves each one. If any differ, `sync.ts` also checks the Postgres code (`23505`, `40001`) underneath, with a test. |
| R2 | Neon's pooler and `pg`'s pool behave differently from Prisma's engine (timeouts, sleeping compute). | Explicit pool size and timeout; §5 step 4. |
| R3 | `pgbouncer=true` and `sslmode=require` in the URL were written for Prisma's engine. | Check how `pg` reads them on `dev`; strip `pgbouncer=true` in code if needed. No change to the stored URLs. |
| R4 | CommonJS output from the new generator fails to build or run. | Caught by CI and the dev-branch run; if it can't be made to work, stop at Prisma 6. |
| R5 | A bug in the new path writes bad sync data in production. | Neon snapshot and the owner's data export before merge, as with earlier merges; owner's live check right after. |

## 7. Rollback

There is no database change, so rolling back is a code change only:
- Revert PR B's merge commit on `main`. Render and Vercel redeploy the previous version automatically.
- Or, faster, use Render's "Rollback" to the previous live deploy.
- Rows written while Prisma 7 was live are ordinary rows that Prisma 6 reads unchanged.

## 8. Live check after PR B merges (owner)

1. Open ESSA and sign in.
2. Add a small test expense and wait for it to finish syncing.
3. Open ESSA on a second device or browser and check the expense is there.
4. Delete the test expense.

## 9. Approvals needed

1. Yes to this plan (PR A, then PR B).
2. Yes to the dev-branch run in §5 with one throwaway account on `dev`.
3. Separate yes to merge each PR, after its checks pass.
