// Figures and month names as each language writes them (docs/plans/arabic.md, part 2). Every figure on a screen is made here,
// in English first, and the same digits are then set out for the language: $1,500.50 is 1 500,50 $ in French. In Arabic it
// keeps its digits and order, held together as one piece: inside right-to-left text "-$1,500" would show as "$1,500-".
//
// Words and figures for the screens only. What's saved, exported or read back never comes through here.
import { currencyMeta } from "./currencyBook";
import { currentLanguage } from "./words";

const LTR = "\u2066", RTL = "\u2067", END = "\u2069"; // the marks that hold a piece of text in its own direction
const NARROW = "\u202f", STAY = "\u00a0"; // French's thousands space, and a space that never ends a line

const FIGURE = /^([-−+]?)([^\d\s−+-]*)\s?(\d[\d,]*(?:\.\d+)?)(?:\s?(%|[A-Z]{3}))?$/;

/** An English figure ("-$1,500.50", "L£89,500", "KWD 30.000", "12.5%") as the language writes it. Anything else stays. */
export function written(figure: string): string {
  const language = currentLanguage();
  if (language === "en") return figure;
  const m = FIGURE.exec(figure);
  if (m === null) return figure;
  const [, sign, before, digits, after] = m;
  if (language === "fr") {
    const unit = after ?? (before === "" ? null : symbolShown(before));
    return `${sign}${digits.replace(/,/g, NARROW).replace(".", ",")}${unit === null ? "" : STAY + unit}`;
  }
  return before === "L£" ? `${RTL}${LTR}${sign}${digits}${END}${STAY}${symbolShown(before)}${END}` : `${LTR}${figure}${END}`;
}

/** A currency's sign: the lira's own in each language. */
export function symbolShown(symbol: string): string {
  return symbol !== "L£" ? symbol : { en: "L£", fr: "LL", ar: "ل.ل." }[currentLanguage()];
}

// Built once each: building one per call cost 481 ms a render at 15,000 entries.
const formats = new Map<string, Intl.NumberFormat>();
function format(n: number, options: Intl.NumberFormatOptions): string {
  const key = `${options.currency ?? ""}|${options.minimumFractionDigits ?? ""}|${options.maximumFractionDigits ?? ""}`;
  let f = formats.get(key);
  if (!f) { f = new Intl.NumberFormat("en-US", options); formats.set(key, f); }
  return f.format(n);
}

/** A share: 12%. As it comes, or with exactly `decimals`. */
export const percent = (n: number, decimals?: number) => written(`${decimals === undefined ? n : n.toFixed(decimals)}%`);

/** A figure that says it's a gain: +$1,500. In Arabic the sign stays inside the piece that holds the figure together. */
export const gained = (figure: string) => figure.replace(/^[\u2066\u2067]*/, (marks) => `${marks}+`);
export const lowered = (figure: string) => figure.replace(/^[\u2066\u2067]*/, (marks) => `${marks}−`);

/** An instant on this device, to the second: 12/12/2026, 16:10:00. */
export const dayAndTime = (at: string | number | Date) => written(new Date(at).toLocaleString(currentLanguage() === "fr" ? "fr-FR" : "en-GB"));

/** A number with no currency: 1,500. At most `most` decimals. */
export const number = (n: number, most = 3) => written(format(n, { maximumFractionDigits: most }));

/** A number with no currency and exactly `decimals`. */
export const fixed = (n: number, decimals: number) => written(format(n, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }));

/** An amount in its own sign, which goes after the minus: -$5. A sign of letters (KWD) takes a space. */
export function signed(symbol: string, n: number, most: number, least = 0): string {
  const figure = format(Math.abs(n), { minimumFractionDigits: least, maximumFractionDigits: most });
  return written(`${n < 0 ? "-" : ""}${symbol}${/[A-Za-z]$/.test(symbol) ? " " : ""}${figure}`);
}
/** Dollars and lira as they come, to 3 decimals at most. */
export const dollars = (n: number) => signed("$", n, 3);
export const lira = (n: number) => signed("L£", n, 3);

/** An amount as the browser writes its currency: $1,500, €40.00. Without `most`, with the currency's own decimals. */
export function inCurrency(n: number, code: string, most?: number, least?: number): string {
  return written(format(n, { style: "currency", currency: code, ...(most === undefined ? {} : { maximumFractionDigits: most }), ...(least === undefined ? {} : { minimumFractionDigits: least }) }));
}

/**
 * What an amount box shows once it's left: whole units in groups, and the decimals as they were typed. It has no marks to hold
 * it together, since it's text a person may edit; the box itself reads left to right.
 */
export function inBox(whole: number, decimals: string | undefined): string {
  const units = format(whole, {});
  const [groups, point] = currentLanguage() === "fr" ? [units.replace(/,/g, NARROW), ","] : [units, "."];
  return decimals === undefined ? groups : `${groups}${point}${decimals}`;
}
/** What a box shows, less what `inBox` put between the groups: a place in it is then a place in the bare figure. */
export const withoutGroups = (shown: string) => shown.replace(currentLanguage() === "fr" ? /\u202f/g : /,/g, "");

const SHORT = {
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  fr: ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."],
  ar: ["كانون الثاني", "شباط", "آذار", "نيسان", "أيار", "حزيران", "تموز", "آب", "أيلول", "تشرين الأول", "تشرين الثاني", "كانون الأول"],
} as const;
const LONG = {
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  fr: ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"],
  ar: SHORT.ar, // Arabic has no short names
} as const;

/** A currency's own name, in the language on the screen. */
export function currencyName(code: string): string {
  const { name } = currencyMeta(code);
  if (currentLanguage() === "en") return name;
  const its = new Intl.DisplayNames([currentLanguage()], { type: "currency", fallback: "none" }).of(code);
  return its ? its[0].toUpperCase() + its.slice(1) : name;
}

/** Month 1 to 12, as a range or a chart names it. */
export const monthShort = (month: number): string => SHORT[currentLanguage()][month - 1];
export const monthLong = (month: number): string => LONG[currentLanguage()][month - 1];

/** "Sept 2026", as the browser writes it in English. */
export function monthYear(year: number, month: number): string {
  if (currentLanguage() === "en") return new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
  return `${monthShort(month)} ${year}`;
}
