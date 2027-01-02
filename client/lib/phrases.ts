// Phrases that go inside other sentences, in the language on the screen (docs/plans/arabic.md, part 3).
import { apart, currentLanguage, t } from "./words";

/**
 * The budget's period inside a sentence: a calendar month, or a pay cycle once a payday is set (periodNoun in lib/period.ts).
 * Whole phrases, not the noun alone: a month and a cycle take different words around them in Arabic.
 */
export const thisPeriod = (noun: string) => (noun === "month" ? t("this month") : t("this cycle"));
export const thePeriod = (noun: string) => (noun === "month" ? t("the month") : t("the cycle"));
export const nextPeriod = (noun: string) => (noun === "month" ? t("next month") : t("next cycle"));
export const pastPeriods = (noun: string) => (noun === "month" ? t("past months") : t("past cycles"));
/** As `pastPeriods`, opening a sentence. */
export const PastPeriods = (noun: string) => (noun === "month" ? t("Past months") : t("Past cycles"));

const series = (names: readonly string[]) => names.map(apart).join(currentLanguage() === "ar" ? "، " : ", ");

/** Names as a sentence lists them: "A", "A and B", "A, B and C". */
export function listed(names: readonly string[]): string {
  return names.length < 2 ? names.join("") : t("{names} and {last}", { names: series(names.slice(0, -1)), last: names[names.length - 1] });
}

/** Some of the names, and how many more there are: "A, B and 3 more". */
export const listedWithMore = (names: readonly string[], more: number) =>
  more > 0 ? t("{names} and {n} more", { names: series(names), n: more }) : series(names);

/** Needs, Wants or Savings. */
export const bucketName = (bucket: "NEEDS" | "WANTS" | "SAVINGS") => (bucket === "NEEDS" ? t("Needs") : bucket === "WANTS" ? t("Wants") : t("Savings"));
