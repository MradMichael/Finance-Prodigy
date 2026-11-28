// Session 68's plan, step E (owner approved, session 69, D6: the word lists as listed): money in that isn't income.
// When an Income entry's description looks like money borrowed or paid back, the entry form asks (gently, once)
// whether to record it as a loan or as paid back. This decides when it asks. Whole words, any case:
//   (a) a loan word;
//   (b) one of the account's debts' names, 3 letters or more;
//   (c) a paid-back phrase;
//   (d) a family word together with a spending word: one of the account's category names (not "Other"; a name like
//       "Rent / Mortgage" counts as each of its parts), one of its category rules' words, or the fixed list.
// A gift word stops (d) on its own: it asks for a gift only when (a), (b) or (c) also matches. False alarms are what
// the tests guard; a description that asks wrongly joins their never-ask list.
import { CATEGORIES, type LocalFinancials } from "./localData";

export const LOAN_WORDS = ["loan", "loans", "lent", "lend", "lending", "borrow", "borrowed", "borrowing", "debt", "owe", "owed", "owes"] as const;
export const PAID_BACK_PHRASES = ["paid back", "pay back", "paying back", "paid me back", "pay me back", "pays me back", "gave back", "back for", "repaid", "repay", "repayment", "refund", "refunded", "reimburse", "reimbursed", "reimbursement", "payout"] as const;
export const FAMILY_WORDS = ["dad", "father", "mom", "mum", "mother", "mama", "baba", "brother", "bro", "sister", "sis", "uncle", "aunt", "auntie", "grandma", "grandpa", "teta", "jeddo", "cousin", "wife", "husband"] as const;
export const SPENDING_WORDS = ["fuel", "gas", "petrol", "benzine", "haircut", "barber", "taxi", "groceries", "dinner", "lunch", "pharmacy", "medicine", "doctor"] as const;
export const GIFT_WORDS = ["gift", "gifts", "present", "birthday", "eid", "christmas", "wedding"] as const;

/** A text's words, lower case, letters and digits only ("DAD's fuel!" -> dad s fuel). */
const words = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
/** A phrase as whole words, ready to look for in a padded text; "" when it has none. */
const phrase = (s: string): string => { const w = words(s); return w.length ? ` ${w.join(" ")} ` : ""; };

/**
 * Whether the gentle question asks for this Income description, and the debt it names when exactly one does (for
 * "Record as a loan").
 */
export function looksBorrowedOrPaidBack(
  description: string,
  data: Pick<LocalFinancials, "debts" | "categoryRules" | "customCategories">,
): { asks: boolean; debtId?: string } {
  const text = phrase(description);
  if (!text) return { asks: false };
  const has = (p: string) => { const q = phrase(p); return q !== "" && text.includes(q); };
  const named = (data.debts ?? []).filter((d) => words(d.name).join("").replace(/\p{N}/gu, "").length >= 3 && has(d.name));
  const debtId = named.length === 1 ? named[0].id : undefined;
  const loan = LOAN_WORDS.some(has) || named.length > 0 || PAID_BACK_PHRASES.some(has);
  if (loan) return debtId ? { asks: true, debtId } : { asks: true };
  if (!FAMILY_WORDS.some(has) || GIFT_WORDS.some(has)) return { asks: false };
  const categoryNames = [...CATEGORIES.map((c) => c.label), ...(data.customCategories ?? []).map((c) => c.label)]
    .flatMap((label) => label.split(/[/&,]/)).map((p) => p.trim()).filter((p) => p && p.toLowerCase() !== "other");
  const spending = [...SPENDING_WORDS, ...categoryNames, ...(data.categoryRules ?? []).map((r) => r.keyword)];
  return { asks: spending.some(has) };
}
