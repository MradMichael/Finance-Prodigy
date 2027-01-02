-- For the emailed code that confirms an address (docs/plans/email-code.md):
-- how many were sent, and the id of the one that works now. One new table; no
-- existing table, row or index changes. Until this has run, no code is sent
-- and nobody is asked for one.
-- Runs only on the owner's yes.

-- CreateTable
CREATE TABLE "email_check" (
    "key" TEXT NOT NULL,
    "sent" INTEGER NOT NULL DEFAULT 0,
    "sent_since" TIMESTAMP(3),
    "last_sent_at" TIMESTAMP(3),
    "code_id" TEXT,
    "code_expires_at" TIMESTAMP(3),
    "tries" INTEGER NOT NULL DEFAULT 0,
    "confirmed_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_check_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "email_check_updated_at_idx" ON "email_check"("updated_at");
