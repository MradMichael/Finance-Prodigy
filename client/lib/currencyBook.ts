// Phase 9-N, phase 1 (plan "ESSA beyond two currencies", approved by the owner 2026-12-12: "Build phases 1 to 3"):
// the currency list and the rates map, and the migration that adds them. Nothing reads either yet; phase 2 moves the
// converters onto them.
//
// - `currencies`: every currency the account uses. USD and LBP are the ledger currencies; each code already on a
//   foreign cash sheet is listed as a cash currency, from the first day it was used. An entry already listed is kept
//   as it is.
// - `rates[code]`: units of that currency per 1 USD (USD itself has no entry: it is the base). For now it holds only
//   LBP, as a copy of the four LBP rate fields (lbpRate, lbpRateUpdatedAt, lbpRateLog, lbpRateHistory). The copy is
//   rebuilt from them every time a copy of the data is migrated, which is every load and every write
//   (writeEncrypted migrates before it encrypts), so it can never drift from what the app reads. The four fields
//   stay the source of truth until a later phase moves the writers.
//
// Only types come from ./localData, so this module adds no runtime import cycle.
import type { LocalFinancials } from "./localData";
import type { CycleHistory } from "./period";

/** One currency the account uses. `role` is "ledger" for currencies rows are kept in, "cash" for foreign cash sheets. */
export interface CurrencyEntry {
  code: string;
  kind: "iso" | "custom";
  role: "ledger" | "cash";
  name: string;
  symbol: string;
  decimals: number;
  /** The first day (YYYY-MM-DD) the account used it; CURRENCY_FROM_START for USD and LBP. */
  addedAt: string;
}

/** A dated rate: from this day on, `value` units per 1 USD. */
export interface RateLogEntry { from: string; value: number; at?: string }

/** One currency's rates: the live rate, when it was last edited, the dated log and (LBP only) the older per-cycle history. */
export interface RateBook {
  live: number;
  /** When the rate was last checked: an edit or a "still right" confirm. Drives the staleness warning. */
  updatedAt?: string;
  /** 9-N phase 4a: when the rate was last changed (never by a confirm). Orders a two-device clash on the live rate. */
  editedAt?: string;
  log: RateLogEntry[];
  history?: CycleHistory;
}

/** USD and LBP have been there since before the first row. */
export const CURRENCY_FROM_START = "1970-01-01";

type Meta = { name: string; symbol: string; decimals: number };

/** Names, symbols and decimals for currencies an account is likely to meet. LBP has 0 decimals, as the app has always shown it. */
const KNOWN: Record<string, Meta> = {
  USD: { name: "US dollar", symbol: "$", decimals: 2 },
  LBP: { name: "Lebanese pound", symbol: "L£", decimals: 0 },
  EUR: { name: "Euro", symbol: "€", decimals: 2 },
  GBP: { name: "British pound", symbol: "£", decimals: 2 },
  CHF: { name: "Swiss franc", symbol: "CHF", decimals: 2 },
  CAD: { name: "Canadian dollar", symbol: "CA$", decimals: 2 },
  AUD: { name: "Australian dollar", symbol: "A$", decimals: 2 },
  AED: { name: "UAE dirham", symbol: "AED", decimals: 2 },
  SAR: { name: "Saudi riyal", symbol: "SAR", decimals: 2 },
  QAR: { name: "Qatari riyal", symbol: "QAR", decimals: 2 },
  KWD: { name: "Kuwaiti dinar", symbol: "KWD", decimals: 3 },
  BHD: { name: "Bahraini dinar", symbol: "BHD", decimals: 3 },
  OMR: { name: "Omani rial", symbol: "OMR", decimals: 3 },
  JOD: { name: "Jordanian dinar", symbol: "JOD", decimals: 3 },
  EGP: { name: "Egyptian pound", symbol: "E£", decimals: 2 },
  TRY: { name: "Turkish lira", symbol: "₺", decimals: 2 },
  JPY: { name: "Japanese yen", symbol: "¥", decimals: 0 },
};

export function isIsoCode(code: string): boolean {
  if (KNOWN[code]) return true;
  try {
    const supported = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("currency");
    return !!supported?.includes(code);
  } catch { return false; }
}

/** A currency's name, symbol and decimals. A code not in the table shows as its own letters, with 2 decimals. */
export function currencyMeta(code: string): Meta {
  const known = KNOWN[code];
  if (known) return { ...known };
  return { name: code, symbol: code, decimals: 2 };
}

/** The LBP rate book, copied from the four LBP rate fields. */
export function lbpRateBook(d: LocalFinancials): RateBook {
  const book: RateBook = {
    live: d.lbpRate,
    log: (d.lbpRateLog ?? []).map((e) => ({ ...e })),
    history: (d.lbpRateHistory ?? []).map((h) => ({ ...h })),
  };
  if (d.lbpRateUpdatedAt) book.updatedAt = d.lbpRateUpdatedAt;
  return book;
}

function entryFor(code: string, role: CurrencyEntry["role"], addedAt: string): CurrencyEntry {
  return { code, kind: isIsoCode(code) ? "iso" : "custom", role, ...currencyMeta(code), addedAt };
}

/** The list a new account starts with: USD and LBP, the two ledger currencies. */
export function defaultCurrencies(): CurrencyEntry[] {
  return [entryFor("USD", "ledger", CURRENCY_FROM_START), entryFor("LBP", "ledger", CURRENCY_FROM_START)];
}

/** Each code on a foreign cash sheet, with the first day it was used (deleted rows don't count). */
function cashCodesFirstUsed(d: LocalFinancials): Map<string, string> {
  const first = new Map<string, string>();
  const see = (code: string, day: string) => {
    const was = first.get(code);
    if (!was || day < was) first.set(code, day);
  };
  for (const t of d.transactions ?? []) {
    if (t.deletedAt) continue;
    if (t.fx?.kind === "exchange" || t.fx?.kind === "back") see(t.fx.code, t.date.slice(0, 10));
  }
  for (const e of d.foreignEntries ?? []) see(e.code, e.date.slice(0, 10));
  return first;
}

/**
 * Adds the currency list and rebuilds `rates.LBP` from the LBP fields. Keeps every entry already listed, adds USD and
 * LBP if missing, then each foreign cash code not yet listed (sorted by code). Other rates entries are kept.
 */
export function withCurrencyBook(d: LocalFinancials): LocalFinancials {
  const listed = [...(d.currencies ?? [])];
  const have = new Set(listed.map((c) => c.code));
  const add = (entry: CurrencyEntry) => { if (!have.has(entry.code)) { listed.push(entry); have.add(entry.code); } };
  for (const entry of defaultCurrencies()) add(entry);
  const cash = cashCodesFirstUsed(d);
  for (const code of [...cash.keys()].sort()) add(entryFor(code, "cash", cash.get(code)!));
  return { ...d, currencies: listed, rates: { ...(d.rates ?? {}), LBP: lbpRateBook(d) } };
}

/**
 * 9-N phase 3: the range a typed rate (units per 1 USD) is held to, per currency. LBP keeps its 100 to 10,000,000;
 * USD is the base, fixed at 1; any other currency takes any positive rate from 0.0001 (a dinar is about 0.3) up to the
 * same 10,000,000.
 */
export function rateBoundsFor(code: string): { min: number; max: number } {
  if (code === "USD") return { min: 1, max: 1 };
  if (code === "LBP") return { min: 100, max: 10_000_000 };
  return { min: 0.0001, max: 10_000_000 };
}

/** 9-N phase 4a: two devices' currency lists and rate books, merged. (stub) */
export function mergeCurrencyBook(local: LocalFinancials, server: LocalFinancials): Pick<LocalFinancials, "currencies" | "rates"> {
  void server;
  return { currencies: local.currencies, rates: local.rates };
}
