// Plan D (approved by the owner, 2026-12-11): the daily spend page. STUB: red tests first.
import type { LocalFinancials } from "./localData";
import type { CycleKey } from "./period";

export interface PlannedItem { iso: string; label: string; category: string; amount: number }
export interface DayRow {
  iso: string;
  dayToDay: number;
  planned: number;
  total: number;
  average7: number | null;
  cumulative: number | null;
  pace: number | null;
  future: boolean;
  plannedItems: PlannedItem[];
}
export interface LeftOutRow { description: string; currency: string; iso: string }
export interface DailySpend {
  key: CycleKey;
  label: string;
  noun: string;
  current: boolean;
  days: DayRow[];
  dayToDay: number;
  planned: number;
  total: number;
  budget: number | null;
  plannedItems: PlannedItem[];
  leftOut: LeftOutRow[];
  notCounted: number;
}

export const DAILY_TEXT = {} as Record<string, never>;

export function dailySpend(_data: LocalFinancials, _key: CycleKey, _now: Date, _opts: { includePlanned?: boolean } = {}): DailySpend {
  throw new Error("not built");
}
