-- Keeps the French and Arabic lines the owner changed for everyone
-- (docs/plans/arabic.md, part 3b). One new table; no existing table, row or
-- index changes. Until it has run, the server answers that it has none.
-- Runs only on the owner's yes.

-- CreateTable
CREATE TABLE "changed_words" (
    "language" TEXT NOT NULL,
    "english" TEXT NOT NULL,
    "line" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "changed_words_pkey" PRIMARY KEY ("language","english")
);
