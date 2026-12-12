// Plan D (approved by the owner, 2026-12-11): the categories the person marks as planned payments (rent, university
// fees and the like). STUB: red tests first.
import type { LocalFinancials } from "./localData";

export function plannedSet(_data: Pick<LocalFinancials, "plannedCategories">): ReadonlySet<string> {
  throw new Error("not built");
}

export function setPlanned(_data: LocalFinancials, _key: string, _planned: boolean): LocalFinancials {
  throw new Error("not built");
}
