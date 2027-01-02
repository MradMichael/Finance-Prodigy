// Session 68's plan, step E (owner approved, session 69, D6: the word lists as listed): which Income descriptions
// get the gentle question. Whole words, any case. It asks for (a) a loan word, (b) one of the account's debts' names
// (3 letters or more), (c) a paid-back phrase, or (d) a family word together with a spending word (a category name
// but Other, a category rule's word, or the fixed list). A gift word stops (d) alone. The approved test lists are all
// here; "Birthday dinner from dad" and "Talent show prize" are added so the two perturbations have a test that bites
// (session 69: with the approved lists, "Gift from mom" matches no spending word and no listed word is inside
// "Cashback", so neither can change under those perturbations).
import { afterEach, describe, it, expect } from "vitest";
import { looksBorrowedOrPaidBack, LOAN_WORDS, PAID_BACK_PHRASES, FAMILY_WORDS, SPENDING_WORDS, GIFT_WORDS } from "./notIncome";
import { DEFAULT_DATA, type LocalFinancials, type StoredDebt } from "./localData";
import { speak } from "./words";
import { FR } from "./words/fr";
import { AR } from "./words/ar";

const debt = (id: string, name: string) => ({ id, name, balance: 100, openingBalance: 100, apr: 0, minPayment: 0, currency: "USD", createdAt: "2026-01-01T00:00:00.000Z" }) as StoredDebt;
const ACCOUNT = { ...DEFAULT_DATA, debts: [debt("d1", "Visa"), debt("d2", "Al")], categoryRules: [{ id: "r1", keyword: "Spinneys", category: "groceries" }], customCategories: [{ value: "kids", label: "Kids stuff", icon: "🧸" }] } as LocalFinancials;
const asks = (d: string, data: LocalFinancials = ACCOUNT) => looksBorrowedOrPaidBack(d, data).asks;

describe("the approved lists", () => {
  it("are the lists as approved", () => {
    expect(LOAN_WORDS).toEqual(["loan", "loans", "lent", "lend", "lending", "borrow", "borrowed", "borrowing", "debt", "owe", "owed", "owes"]);
    expect(PAID_BACK_PHRASES).toEqual(["paid back", "pay back", "paying back", "paid me back", "pay me back", "pays me back", "gave back", "back for", "repaid", "repay", "repayment", "refund", "refunded", "reimburse", "reimbursed", "reimbursement", "payout"]);
    expect(FAMILY_WORDS).toEqual(["dad", "father", "mom", "mum", "mother", "mama", "baba", "brother", "bro", "sister", "sis", "uncle", "aunt", "auntie", "grandma", "grandpa", "teta", "jeddo", "cousin", "wife", "husband"]);
    expect(SPENDING_WORDS).toEqual(["fuel", "gas", "petrol", "benzine", "haircut", "barber", "taxi", "groceries", "dinner", "lunch", "pharmacy", "medicine", "doctor"]);
    expect(GIFT_WORDS).toEqual(["gift", "gifts", "present", "birthday", "eid", "christmas", "wedding"]);
  });
});

describe("asks for", () => {
  it.each(["Loan from Dad", "DAD for Fuel", "DAD fuel", "Insurance payout", "Mom paid back haircut", "Sami paid me back", "Refund", "Visa refund"])("%s", (d) => {
    expect(asks(d)).toBe(true);
  });
  it("a debt's name alone (Visa), and the debt is named back", () => {
    expect(looksBorrowedOrPaidBack("Visa", ACCOUNT)).toEqual({ asks: true, debtId: "d1" });
    expect(asks("Visa", { ...ACCOUNT, debts: [] })).toBe(false);
  });
  it("a family word with a category name or a category rule's word", () => {
    expect(asks("Mom for groceries")).toBe(true);
    expect(asks("Dad insurance")).toBe(true);
    expect(asks("Uncle kids stuff")).toBe(true);
    expect(asks("Dad Spinneys")).toBe(true);
  });
});

describe("never asks for", () => {
  it.each(["Salary", "Bonus", "Freelance gig", "Gift from mom", "Birthday money from dad", "Back pay", "Cashback", "Sold old phone", "Interest", "", "   ", "Birthday dinner from dad", "Talent show prize"])("%j", (d) => {
    expect(asks(d)).toBe(false);
  });
  it("a debt name under 3 letters (Al), nor Other as a category name", () => {
    expect(asks("Al")).toBe(false);
    expect(asks("Dad other")).toBe(false);
  });
  it("a gift word with only a family and a spending word; a loan or paid-back word still asks", () => {
    expect(asks("Eid lunch from uncle")).toBe(false);
    expect(asks("Birthday loan from dad")).toBe(true);
    expect(asks("Christmas refund")).toBe(true);
  });
});

describe("in the language on the screen (docs/plans/arabic.md, part 3)", () => {
  afterEach(() => speak("en", {}));
  const FRENCH = ["Prêt de Sami", "Remboursement", "Papa essence", "Maman courses"], NOT_FRENCH = ["Cadeau de maman", "Mission freelance", "Prime"];
  const ARABIC = ["قرض من سامي", "أعاد سامي المبلغ", "بابا بنزين", "ماما بقالة"], NOT_ARABIC = ["هدية من ماما", "مكافأة", "عمل حر"];
  it("French", () => {
    speak("fr", FR);
    expect(FRENCH.filter((d) => !asks(d))).toEqual([]);
    expect([...NOT_FRENCH, ...ARABIC].filter((d) => asks(d))).toEqual([]);
    expect(asks("Dad fuel")).toBe(true); // English words still count: entries are typed in any language
  });
  it("Arabic", () => {
    speak("ar", AR);
    expect(ARABIC.filter((d) => !asks(d))).toEqual([]);
    expect([...NOT_ARABIC, ...FRENCH].filter((d) => asks(d))).toEqual([]);
  });
  it("English asks as it did", () => {
    expect([...FRENCH, ...ARABIC].filter((d) => asks(d))).toEqual([]);
  });
});
