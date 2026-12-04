/**
 * TODO 152, PR B3b (owner, 2026-12-03, additions 2 and 5): a month's mark (`leftOut`, the entries its stored net worth left
 * out) through the real server and two devices of one account, with the client's own sync code (support/twoDevices.ts):
 *   - signing in on another device takes it from the server's copy (the server keeps the client's JSON as it was sent);
 *   - a device on an older build rewrites the month without the key and uploads it; the updated device, opening, keeps the
 *     mark on the newer figure and puts it back on the server.
 */
import { it, expect, beforeAll, afterAll } from "vitest";
import { startServer, Device } from "./support/twoDevices";
import type { LocalFinancials } from "../../client/lib/localData";

const PASSWORD = "Harbor-Vex-2026!";
const T0 = "2026-12-02T09:00:00.000Z";
const T1 = "2026-12-03T09:00:00.000Z";
const MARK = ["Top-up (02/12/2026)"];
let server: { stop: () => Promise<void> };
beforeAll(async () => { server = await startServer(); });
afterAll(async () => { await server.stop(); });
const december = (d: LocalFinancials) => d.netWorthHistory.find((m) => m.ym === "2026-12");

it("the mark rides the server to another device, and survives an older build's rewrite of the month", async () => {
  const A = new Device("A", "mark-a@example.invalid");
  const B = new Device("B", "mark-a@example.invalid");
  await A.signUpAndBackUp(PASSWORD, (d) => ({ ...d, netWorthHistory: [{ ym: "2026-12", value: 1500, at: T0, leftOut: MARK }] } as LocalFinancials));
  await B.signInElsewhere(PASSWORD);
  await B.open();
  expect(december(await B.data())).toEqual({ ym: "2026-12", value: 1500, at: T0, leftOut: MARK });
  await A.open(); // A's record of the server's copy, as after any sync
  // B, on a build from before B3b, rewrites December as it always has: { ym, value, at }.
  await B.edit((d) => ({ ...d, netWorthHistory: [{ ym: "2026-12", value: 1520, at: T1 }] }));
  await B.sync();
  expect(december(await B.serverCopy())).toEqual({ ym: "2026-12", value: 1520, at: T1 });
  await A.open();
  expect(december(await A.data())).toEqual({ ym: "2026-12", value: 1520, at: T1, leftOut: MARK });
  expect(december(await A.serverCopy())).toEqual({ ym: "2026-12", value: 1520, at: T1, leftOut: MARK });
});
