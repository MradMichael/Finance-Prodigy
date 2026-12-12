// Phase 9-N, phase 1: stub, so the tests can run red before the code.
import type { LocalFinancials } from "./localData";
export const CURRENCY_FROM_START = "1970-01-01";
export function currencyMeta(code: string): { name: string; symbol: string; decimals: number } { return { name: code, symbol: code, decimals: 2 }; }
export function lbpRateBook(_d: LocalFinancials): unknown { return undefined; }
export function withCurrencyBook(d: LocalFinancials): LocalFinancials { return d; }
