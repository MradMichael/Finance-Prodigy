// Plan D (approved by the owner, 2026-12-11): the categories the person marks as planned payments (rent, university
// fees and the like), which the daily spend page keeps apart from day-to-day spending. Stored as its own list,
// `plannedCategories`, by category key: a built-in category is fixed in code and can't carry a flag. Unmarking the
// last one leaves an empty list, not none, so a merge can tell an undo from never having chosen (syncMerge).
import type { LocalFinancials } from "./localData";

export function plannedSet(data: Pick<LocalFinancials, "plannedCategories">): ReadonlySet<string> {
  return new Set(data.plannedCategories ?? []);
}

/** A new copy with `key` marked (or unmarked) as a planned payment; the list kept sorted, each key once. */
export function setPlanned(data: LocalFinancials, key: string, planned: boolean): LocalFinancials {
  const now = new Set(data.plannedCategories ?? []);
  if (planned) now.add(key); else now.delete(key);
  return { ...data, plannedCategories: [...now].sort() };
}
