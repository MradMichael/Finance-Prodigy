// TODO 139 / AUDIT 2.4.186 (owner, session 69's follow-ups): the one rule behind "Money borrowed for", on the entry form and in
// Edit entry: what the list shows is what is saved. A select whose value isn't in its list shows its first option, while
// the code that saves reads the value; both forms now ask this for the value they show, describe and save.
// The sentences are the owner's (S23-S26), and live here because both forms say them.
import { debtsNotYetReceived, hasLoanReceipt, type StoredDebt, type StoredTransaction } from "./localData";
import { t } from "./words";

export const BORROWED_TEXT = {
  received: (debt: string) => t("The money for {debt} is already recorded on another entry. This one won't be linked.", { debt }),
  get deleted() { return t("That debt was deleted. This entry won't be linked."); },
  get deletedDebt() { return t("A deleted debt"); },
  alsoRecorded: (debt: string) => t("Another entry is also recorded as the money for {debt}.", { debt }),
};

/** "A new debt", on the entry form only. */
export const NEW_DEBT = "new";

export interface BorrowedFor {
  /** The debts the list offers, in the account's order. The entry's own debt is always one of them while it exists. */
  offered: StoredDebt[];
  /** True when the entry's own debt is gone: the list offers BORROWED_TEXT.deletedDebt for it. */
  ownDeleted: boolean;
  /** What the list shows and what is saved: "" (Not a loan), NEW_DEBT, or a debt's id. */
  value: string;
  /** Why the pick isn't `value` (it left the list while the form was open), or that another entry names the same debt. */
  line: string | null;
}

/** `own`: the entry being edited, and the debt it was linked to when the sheet opened. */
export function borrowedForPick(
  pick: string, debts: readonly StoredDebt[], transactions: readonly StoredTransaction[], own?: { txId: string; debtId: string },
): BorrowedFor {
  const free = new Set(debtsNotYetReceived(debts, transactions, own?.txId).map((d) => d.id));
  const offered = debts.filter((d) => free.has(d.id) || d.id === own?.debtId);
  const ownDeleted = !!own?.debtId && !debts.some((d) => d.id === own.debtId);
  const listed = pick === "" || pick === NEW_DEBT || offered.some((d) => d.id === pick) || (ownDeleted && pick === own!.debtId);
  const named = debts.find((d) => d.id === pick);
  if (!listed) return { offered, ownDeleted, value: "", line: named ? BORROWED_TEXT.received(named.name) : BORROWED_TEXT.deleted };
  const also = own && named && hasLoanReceipt(named.id, transactions.filter((t) => t.id !== own.txId));
  return { offered, ownDeleted, value: pick, line: also ? BORROWED_TEXT.alsoRecorded(named.name) : null };
}
