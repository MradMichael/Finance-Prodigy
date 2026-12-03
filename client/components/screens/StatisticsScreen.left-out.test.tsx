// TODO 152, PR B3a (M1): each of Statistics' figures names the entries left out of its own range: the cash-flow trend its six
// periods, the comparison this period and the one before, the usual month this period and the three before it. An entry
// from four periods back is named under the trend only.
import { it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { ThemeProvider } from "../../contexts/ThemeContext";
import StatisticsScreen from "./StatisticsScreen";
import { computeDashboard } from "../../lib/computeDashboard";
import { DEFAULT_DATA, type LocalFinancials } from "../../lib/localData";

beforeEach(() => { vi.useFakeTimers({ now: new Date("2026-12-04T10:00:00"), toFake: ["Date"] }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const AT = "2026-11-20T09:00:00.000Z";
const tx = (o: object) => ({ currency: "USD", bucket: "NEEDS", paymentMethod: "card", createdAt: AT, updatedAt: AT, ...o });

it("an August entry is named under the trend, not under the comparison nor the usual month; a December one under all three", () => {
  const d = { ...DEFAULT_DATA, income: 3000, transactions: [
    tx({ id: "x1", amount: null, description: "Fig", date: "2026-08-10" }),
    tx({ id: "x2", amount: null, description: "Snack", date: "2026-12-02" }),
    tx({ id: "x3", amount: 40, description: "Tea", date: "2026-12-01" }),
  ] } as unknown as LocalFinancials;
  render(<ThemeProvider><StatisticsScreen financials={d} dashData={computeDashboard(d)} /></ThemeProvider>);
  const lines = [...document.querySelectorAll("p")].map((p) => p.textContent ?? "").filter((t) => t.startsWith("Not counted"));
  expect(lines).toEqual([
    "Not counted, amount missing: Fig (10/08/2026) and Snack (02/12/2026).",
    "Not counted, amount missing: Snack (02/12/2026).",
    "Not counted, amount missing: Snack (02/12/2026).",
  ]);
});
