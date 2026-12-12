-- LB6: remove the old analytics warehouse copies of every account except
-- protected-domain ones, which the owner chose to keep for now.
--
-- Nothing has written these tables since 2.4.132 and nothing reads them.
-- Some of these copies belong to accounts whose backup row is gone, so
-- deleting the account in the app can't reach them; this removes those.
-- The kept accounts all still have their backup row, so deleting one of
-- them in the app still removes its copies (deleteAllDataForEmail).
--
-- Protected: the domain (everything after the last @, lower-cased) starts
-- with one of the labels below, the same rule test/support/fakePrisma.ts
-- enforces. Rows only: no table, view, index or the backup (user_sync)
-- changes. dim_date and dim_category are shared and stay.
-- Runs only on the owner's yes, after a Neon snapshot.

BEGIN;

CREATE TEMP TABLE lb6_remove ON COMMIT DROP AS
SELECT "id"
FROM "dim_user"
WHERE NOT (
     regexp_replace(lower("email"), '^.*@', '') LIKE 'hotmail.%'
  OR regexp_replace(lower("email"), '^.*@', '') LIKE 'outlook.%'
  OR regexp_replace(lower("email"), '^.*@', '') LIKE 'gmail.%'
  OR regexp_replace(lower("email"), '^.*@', '') LIKE 'googlemail.%'
  OR regexp_replace(lower("email"), '^.*@', '') LIKE 'live.%'
  OR regexp_replace(lower("email"), '^.*@', '') LIKE 'msn.%'
);

DELETE FROM "budget_line" WHERE "budget_id" IN (SELECT "id" FROM "budget" WHERE "user_id" IN (SELECT "id" FROM lb6_remove));
DELETE FROM "fact_goal_contribution" WHERE "user_id" IN (SELECT "id" FROM lb6_remove);
DELETE FROM "fact_debt_payment" WHERE "user_id" IN (SELECT "id" FROM lb6_remove);
DELETE FROM "fact_transaction" WHERE "user_id" IN (SELECT "id" FROM lb6_remove);
DELETE FROM "fact_monthly_snapshot" WHERE "user_id" IN (SELECT "id" FROM lb6_remove);
DELETE FROM "budget" WHERE "user_id" IN (SELECT "id" FROM lb6_remove);
DELETE FROM "goal" WHERE "user_id" IN (SELECT "id" FROM lb6_remove);
DELETE FROM "debt" WHERE "user_id" IN (SELECT "id" FROM lb6_remove);
DELETE FROM "dim_account" WHERE "user_id" IN (SELECT "id" FROM lb6_remove);
DELETE FROM "dim_user" WHERE "id" IN (SELECT "id" FROM lb6_remove);

COMMIT;
