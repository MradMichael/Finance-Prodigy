// For the tests that read whole screens in French and Arabic (docs/plans/arabic.md, part 3): the same account's words in each
// language, and the ones that stayed in English. The account's own names are numbers and signs, so any word is ESSA's.
import { FR } from "./words/fr";
import { DEFAULT_DATA, type LocalFinancials, type StoredTransaction } from "./localData";

/** Words that are the same in every language: names, codes and units, and the languages in the choice, each in its own. */
const SAME = /\b(ESSA|USD|LBP|EUR|GBP|XQQ|PDF|JSON|HTTPS|WhatsApp|Netflix|Visa|Mastercard|Amex|Neo by Bank Audi|NEO USD|Spinneys|Uber|Google Play|Test|Natural Earth|world-atlas|GeoNames|geonames\.org|Creative Commons Attribution 4\.0|Next\.js|Tailwind|Recharts|Postgres|Neon)\b|\S+@\S+|X{4}|L£|✓|^(English|Français)$/g;
const LATIN = /[A-Za-z]{2,}/;
/** The ones French spells as English does ("Total", "Projections"), as its own words say. */
const SAME_IN_FRENCH = [...Object.keys(FR).filter((w) => FR[w] === w && /^[A-Za-z ]+$/.test(w)), "Euro"].sort((a, b) => b.length - a.length);
const withoutThem = (s: string) => SAME_IN_FRENCH.reduce((left, w) => left.replace(new RegExp(`\\b${w}\\b`, "g"), ""), s);

/** What's still in English: in Arabic anything with Latin letters, in French anything the English screen says too. */
export function leftInEnglish(language: "fr" | "ar", shown: readonly string[], english: readonly string[]): string[] {
  const inEnglish = new Set(english.map((s) => s.trim()));
  return [...new Set(shown.map((s) => s.trim()).filter((s) => {
    const bare = s.replace(SAME, "");
    return LATIN.test(bare) && (language === "ar" || (inEnglish.has(s) && LATIN.test(withoutThem(bare))));
  }))];
}

/** A place left unfilled, `{amount}`, or a wrong one: undefined, NaN. */
export const leftUnfilled = (shown: readonly string[]) => shown.filter((s) => /\{\w+\}|undefined|NaN|\[object/.test(s));

export const AT = new Date("2026-10-20T12:00:00");
let made = 0;
const entry = (bucket: StoredTransaction["bucket"], amount: number, date: string, more: Partial<StoredTransaction> = {}): StoredTransaction =>
  ({ id: `t${++made}`, amount, currency: "USD", bucket, description: `#${made}`, date, paymentMethod: "cash", ...more });
const bill = (id: string, startDate: string, more: object = {}) => ({
  id, name: `*${id}`, emoji: "•", amount: 40, currency: "USD", frequency: "monthly", bucket: "NEEDS", startDate, endDate: null, totalAmount: null, createdAt: "2026-08-01T09:00:00.000Z", ...more,
});

const full = {
  ...DEFAULT_DATA, userName: "77", income: 2000, emergencyFundBalance: 900, emergencyFundOpeningBalance: 900,
  incomeHistory: [], lbpRateHistory: [],
  transactions: [
    entry("NEEDS", 1300, "2026-10-03"), entry("WANTS", 500, "2026-10-05"), entry("SAVINGS", 150, "2026-10-06"), entry("WANTS", 90_000, "2026-10-07", { currency: "LBP" }),
    entry("NEEDS", 700, "2026-09-08"), entry("SAVINGS", 400, "2026-09-09"), entry("NEEDS", 600, "2026-08-08"), entry("SAVINGS", 450, "2026-08-09"),
    entry("NEEDS", null as never, "2026-10-09"),
  ],
  recurring: [bill("1", "2026-08-10"), bill("2", "2026-10-20"), bill("3", "2026-10-21"), bill("4", "2026-10-25"), bill("5", "2026-10-23", { bucket: "WANTS", amount: 200 })],
  debts: [
    { id: "d1", name: "*9", balance: 3000, apr: 22, minPayment: 90, currency: "USD", createdAt: "2026-08-01T09:00:00.000Z", openingBalance: 3000 },
    { id: "d2", name: "*8", balance: 500, apr: 5, minPayment: 25, currency: "USD", createdAt: "2026-08-01T09:00:00.000Z", openingBalance: 500 },
  ],
  goals: [
    { id: "g1", name: "*7", emoji: "•", targetAmount: 1000, currentAmount: 200, openingAmount: 200, currency: "USD", targetDate: "2027-06-01", createdAt: "2026-08-01T09:00:00.000Z" },
    { id: "g2", name: "*6", emoji: "•", targetAmount: 100, currentAmount: 100, openingAmount: 100, currency: "USD", targetDate: "2027-06-01", createdAt: "2026-08-01T09:00:00.000Z" },
    { id: "g3", name: "*5", emoji: "•", targetAmount: 900, currentAmount: 10, openingAmount: 10, currency: "USD", targetDate: "2026-12-01", createdAt: "2026-08-01T09:00:00.000Z", pausedAt: "2026-09-01T09:00:00.000Z" },
    { id: "g4", name: "*4", emoji: "•", targetAmount: null, currentAmount: 10, openingAmount: 10, currency: "USD", targetDate: "2026-12-01", createdAt: "2026-08-01T09:00:00.000Z" },
  ],
  assets: [{ id: "a1", name: "*3", amount: 400, currency: "USD", createdAt: "2026-08-01T09:00:00.000Z" }],
  cards: [{ id: "c1", type: "Visa", last4: "4821", label: "Visa •••• 4821" }],
  trips: [{ id: "p1", name: "*1", startDate: "2026-10-01", endDate: "2026-10-09", createdAt: "2026-08-01T09:00:00.000Z" }],
  trackedBalances: [{ id: "b1", name: "*2", paymentMethod: "cash", startingBalance: 100, startingDate: "2026-09-01", currency: "USD", actualBalance: 40, actualBalanceDate: "2026-10-18" }],
} as unknown as LocalFinancials;

/** Accounts that between them show most of what the daily screens can say. */
export const ACCOUNTS: [string, LocalFinancials][] = [
  ["an empty account", { ...DEFAULT_DATA, userName: "77" }],
  ["an account with everything in it", full],
  ["a pay cycle from the 15th, just changed", { ...full, cycleStartDay: 15, cycleStartDayChangedAt: "2026-10-16T09:00:00.000Z" } as LocalFinancials],
  ["a quiet month, with nothing owed", { ...full, debts: [], recurring: [], goals: [], emergencyFundBalance: 30_000, emergencyFundOpeningBalance: 30_000, transactions: [entry("NEEDS", 300, "2026-10-03"), entry("SAVINGS", 900, "2026-10-04")] } as LocalFinancials],
  ["debts that grow", { ...full, income: 900, emergencyFundBalance: 0, emergencyFundOpeningBalance: 0, debts: [{ ...full.debts[0], balance: 90_000, openingBalance: 90_000, minPayment: 20 }] } as LocalFinancials],
];
