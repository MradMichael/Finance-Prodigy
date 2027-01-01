// Arabic digits in the date boxes, the lira rate and a card's last 4 digits (owner, 1 Jan 2027: "Build the fix"; plan
// docs/plans/arabic.md, part 1). The boxes dropped them, so nothing could be typed.
import { it, expect, vi, afterEach } from "vitest";
import { useState } from "react";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DateFieldDMY } from "./Primitives";
import CurrencyScreen from "../screens/CurrencyScreen";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { DEFAULT_DATA, migrateFinancials, type LocalFinancials } from "../../lib/localData";

afterEach(cleanup);
const boxes = () => ["DD", "MM", "YYYY"].map((p) => screen.getByPlaceholderText(p)) as HTMLInputElement[];
function Dated({ initial = "", onChange }: { initial?: string; onChange: (iso: string) => void }) {
  const [v, setV] = useState(initial);
  return <ThemeProvider><DateFieldDMY id="d" value={v} onChange={(iso) => { setV(iso); onChange(iso); }} /></ThemeProvider>;
}

it("a date typed in Arabic digits, box by box", async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  render(<Dated onChange={onChange} />);
  await user.click(boxes()[0]);
  for (const part of ["٠٣", "٠٩", "٢٠٢٧"]) await user.keyboard(part);
  expect(boxes().map((b) => b.value)).toEqual(["03", "09", "2027"]);
  expect(onChange).toHaveBeenLastCalledWith("2027-09-03");
});

it("typed over a date already there", async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  render(<Dated initial="2026-10-12" onChange={onChange} />);
  await user.click(boxes()[0]);
  await user.keyboard("٠٣");
  expect(onChange).toHaveBeenLastCalledWith("2026-10-03");
});

it("a pasted date", () => {
  const onChange = vi.fn();
  render(<Dated onChange={onChange} />);
  fireEvent.paste(boxes()[0], { clipboardData: { getData: () => "٠٣/٠٩/٢٠٢٧" } });
  expect(onChange).toHaveBeenLastCalledWith("2027-09-03");
});

it("the lira rate", async () => {
  const onChange = vi.fn();
  const data = migrateFinancials({ ...JSON.parse(JSON.stringify(DEFAULT_DATA)), income: 3000, lbpRate: 95_000 });
  render(<CurrencyScreen financials={data} onChange={onChange} />);
  const rate = document.getElementById("currency-lbp-rate") as HTMLInputElement;
  await userEvent.clear(rate);
  await userEvent.type(rate, "٨٩٥٠٠");
  fireEvent.blur(rate);
  expect((onChange.mock.calls.at(-1)![0] as LocalFinancials).lbpRate).toBe(89_500);
});
