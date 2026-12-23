// App plan item 4: Home keeps the phone's reminders in step with the data, a moment after it changes.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, act, cleanup } from "@testing-library/react";

const sync = vi.fn(async (_u: string, _l: unknown) => {});
const planned = [{ id: 1001, at: new Date(2026, 11, 20, 9), title: "Rent is due today", body: "Open ESSA to mark it paid." }];
const plan = vi.fn((_o: unknown) => planned);
const nudge = { on: false };
const listen = vi.fn(async () => () => {});
vi.mock("../lib/phoneReminders", () => ({
  planPhoneReminders: (o: unknown) => plan(o),
  syncPhoneReminders: (u: string, l: unknown) => sync(u, l),
  cashNudgeOn: () => nudge.on,
  listenForCashNudgeTaps: () => listen(),
}));

import { usePhoneReminders } from "./usePhoneReminders";
import { DEFAULT_DATA, type LocalFinancials } from "../lib/localData";

const saved = process.env.NEXT_PUBLIC_ESSA_TARGET;
function Home(p: { userId: string | null; data: LocalFinancials | null; backupOn: boolean }) {
  usePhoneReminders(p.userId, p.data, p.backupOn);
  return null;
}
beforeEach(() => { vi.useFakeTimers(); sync.mockClear(); plan.mockClear(); localStorage.clear(); process.env.NEXT_PUBLIC_ESSA_TARGET = "app"; });
afterEach(() => {
  cleanup(); vi.useRealTimers();
  if (saved === undefined) delete process.env.NEXT_PUBLIC_ESSA_TARGET; else process.env.NEXT_PUBLIC_ESSA_TARGET = saved;
});

it("plans from the data and the export times, then schedules, once the data settles", async () => {
  localStorage.setItem("essa_last_export_u1", "2026-12-01T10:00:00.000Z");
  const d1 = { ...DEFAULT_DATA, income: 1 } as LocalFinancials;
  const view = render(<Home userId="u1" data={d1} backupOn={false} />);
  view.rerender(<Home userId="u1" data={{ ...d1, income: 2 }} backupOn={false} />);
  await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
  expect(sync).not.toHaveBeenCalled(); // still settling
  await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
  expect(sync).toHaveBeenCalledTimes(1);
  expect(sync).toHaveBeenCalledWith("u1", planned);
  expect(plan.mock.calls[0][0]).toMatchObject({ backupOff: true, lastExportAt: "2026-12-01T10:00:00.000Z", data: { income: 2 } });
});

it("does nothing without data, without a session, or on the website", async () => {
  render(<Home userId="u1" data={null} backupOn={false} />);
  render(<Home userId={null} data={DEFAULT_DATA as LocalFinancials} backupOn={false} />);
  delete process.env.NEXT_PUBLIC_ESSA_TARGET;
  render(<Home userId="u1" data={DEFAULT_DATA as LocalFinancials} backupOn={false} />);
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
  expect(sync).not.toHaveBeenCalled();
});

it("quick cash: plans the evening nudge when its switch is on, and listens for a tap on it", async () => {
  nudge.on = true;
  render(<Home userId="u1" data={DEFAULT_DATA as LocalFinancials} backupOn={false} />);
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
  expect(plan.mock.calls[0][0]).toMatchObject({ cashNudge: true });
  expect(listen).toHaveBeenCalled();
  nudge.on = false;
});
