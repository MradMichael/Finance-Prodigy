import { AMOUNT_MISSING, isMissing } from "../../lib/amount";
import { inCurrency } from "../../lib/figures";
// R17 (session 55): the Overview's money format, moved from FinancialDashboard.tsx so the charts, which now load
// after the first paint, use the same one.
export const money = (n: number | null, digits = 0) =>
  isMissing(n) ? AMOUNT_MISSING : inCurrency(n, "USD", digits);
