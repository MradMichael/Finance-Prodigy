// Owner-approved (session 9): the other device's one-sided changes to
// transactions inside a cycle this account has closed (a live close, not
// reopened) are named by the merge that takes them: an edit (draft B,
// approved), an add, a delete (the owner's wording).
import { noticeMoney } from "./noticeMoney";
import type { Currency } from "./localData";
import { t } from "./words";

/** One change the other device made inside a closed cycle, as the notice names it. */
export interface ClosedEdit { kind: "changed" | "added" | "deleted"; description: string; amount: number | null; currency: Currency; cycleLabel: string }

export const CLOSED_EDIT_SENTENCE = (e: ClosedEdit): string => {
  const it = { what: t('"{text}"', { text: e.description }), amount: noticeMoney(e.amount, e.currency), cycle: e.cycleLabel };
  return e.kind === "changed" ? t("Your other device changed {what} ({amount}) in {cycle}, a cycle you've closed.", it)
    : e.kind === "added" ? t("Your other device added {what} ({amount}) in {cycle}, a cycle you've closed.", it)
    : t("Your other device deleted {what} ({amount}) in {cycle}, a cycle you've closed.", it);
};
