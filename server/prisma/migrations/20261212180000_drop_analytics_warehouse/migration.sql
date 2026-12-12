-- LB6: drop the old analytics warehouse.
--
-- Nothing has written these tables since 2.4.132 step 1, and nothing reads
-- them: the server code that used them is removed in the same change. The
-- backup copy (user_sync) is not touched.
--
-- RUN ORDER: deploy the code first, then run this. The code before this
-- change still reads these tables when an account is deleted.
--
-- Not CASCADE on purpose: if anything else depends on one of these tables,
-- the drop fails and the whole transaction rolls back, instead of quietly
-- taking that other object with it.

BEGIN;

DROP VIEW IF EXISTS "vw_category_variance";
DROP VIEW IF EXISTS "vw_monthly_bucket";
DROP VIEW IF EXISTS "vw_fact_ledger";

DROP TABLE "budget_line";
DROP TABLE "fact_goal_contribution";
DROP TABLE "fact_debt_payment";
DROP TABLE "fact_transaction";
DROP TABLE "fact_monthly_snapshot";
DROP TABLE "budget";
DROP TABLE "goal";
DROP TABLE "debt";
DROP TABLE "dim_account";
DROP TABLE "dim_category";
DROP TABLE "dim_date";
DROP TABLE "dim_user";

COMMIT;
