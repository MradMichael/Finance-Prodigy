-- Keeps wrong sign-in tries and recently used addresses across restarts
-- (docs/plans/lock-kept.md). One new table; no existing table, row or index
-- changes. The server works without it, as before, until this has run.
-- Runs only on the owner's yes.

-- CreateTable
CREATE TABLE "sign_in_guard" (
    "key" TEXT NOT NULL,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "last_failure_at" TIMESTAMP(3),
    "locked_until" TIMESTAMP(3),
    "known_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sign_in_guard_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "sign_in_guard_updated_at_idx" ON "sign_in_guard"("updated_at");
