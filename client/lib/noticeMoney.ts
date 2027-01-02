import { amountMissing, isMissing } from "./amount";
import { currencyMeta } from "./currencyBook";
import { inCurrency, signed } from "./figures";
// Owner, session 9: an amount in a merge sentence, in its own currency. Lira
// in the app's existing lira format (fmtCur, components/screens/shared.ts:
// "L£" and whole lira with separators); dollars as the approved merge
// sentences have always shown them (whole dollars, "$150").
export function noticeMoney(amount: number | null, currency: string | undefined): string {
  if (isMissing(amount)) return amountMissing(); // TODO 152
  if (currency === "LBP") return signed("L£", amount, 0); // session 52 (R12): the sign first
  if (!currency || currency === "USD") return inCurrency(amount, "USD", 0);
  // 9-N phase 4a: any other currency in its own symbol, whole units as dollars are ("€150", "KWD 30").
  return signed(currencyMeta(currency).symbol, amount, 0);
}
