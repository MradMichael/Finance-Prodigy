import { AMOUNT_MISSING, isMissing } from "./amount";
// Owner, session 9: an amount in a merge sentence, in its own currency. Lira
// in the app's existing lira format (fmtCur, components/screens/shared.ts:
// "L£" and whole lira with separators); dollars as the approved merge
// sentences have always shown them (whole dollars, "$150").
export function noticeMoney(amount: number | null, currency: string | undefined): string {
  if (isMissing(amount)) return AMOUNT_MISSING; // TODO 152
  return currency === "LBP"
    ? `${amount < 0 ? "-" : ""}L£${Math.abs(amount).toLocaleString("en-US", { maximumFractionDigits: 0 })}` // session 52 (R12): the sign first
    : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(amount);
}
