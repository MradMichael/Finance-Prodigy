// An amount box in French (docs/plans/arabic.md, part 2): it reads what's typed as it does in English, and shows it as French
// writes it once it's left. Clicking back in gives the bare figure, with the caret at the same digit.
import { it, expect, afterEach } from "vitest";
import { useState } from "react";
import { render, fireEvent, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MoneyInput } from "./Primitives";
import { ThemeProvider } from "../../contexts/ThemeContext";
import { speak } from "../../lib/words";

afterEach(() => speak("en", {}));
let held = "";
function Box({ start = "" }: { start?: string }) {
  const [v, setV] = useState(start);
  held = v;
  return <ThemeProvider><MoneyInput id="n" value={v} onChange={setV} max={1_000_000} /></ThemeProvider>;
}
const box = () => document.getElementById("n") as HTMLInputElement;

it.each([["1500,5", "1500.5", "1\u202f500,5"], ["1,500", "1500", "1\u202f500"], ["12.50", "12.50", "12,50"], ["1 500", "1500", "1\u202f500"]])("%j typed is %s, shown as %j", async (typed, raw, shown) => {
  speak("fr", {});
  render(<Box />);
  await userEvent.type(box(), typed);
  fireEvent.blur(box());
  expect([held, box().value]).toEqual([raw, shown]);
});

it("clicked back into, the caret is at the same digit", async () => {
  speak("fr", {});
  render(<Box start="1500.5" />);
  expect(box().value).toBe("1\u202f500,5");
  await act(async () => { box().focus(); box().setSelectionRange(3, 3); });
  expect([box().value, box().selectionStart]).toEqual(["1500.5", 2]);
});
