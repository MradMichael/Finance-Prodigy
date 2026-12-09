// TODO 151, PR 2 (owner, 2026-12-09): "a field counts as touched as soon as I start typing in it, including a half-typed
// date". The date field reports a whole date only (onChange), so it now also says when the person types in a box (onTyping),
// before the boxes make a date: a key, Backspace into the box before, a paste. A value changed from outside (a merge) isn't
// typing.
import { it, expect, vi, afterEach } from "vitest";
import { render, fireEvent, cleanup } from "@testing-library/react";
import { DateFieldDMY } from "./Primitives";
import { ThemeProvider } from "../../contexts/ThemeContext";

afterEach(cleanup);

function field(value = "2026-11-20") {
  const onChange = vi.fn<(iso: string) => void>(), onTyping = vi.fn<() => void>();
  const ui = (v: string) => <ThemeProvider><DateFieldDMY id="d" value={v} onChange={onChange} onTyping={onTyping} /></ThemeProvider>;
  const r = render(ui(value));
  const [day, month, year] = [...document.querySelectorAll<HTMLInputElement>('input[type="text"]')];
  return { onChange, onTyping, day, month, year, rerender: (v: string) => r.rerender(ui(v)) };
}

it("a key in a box: typing, before any whole date", () => {
  const f = field();
  fireEvent.change(f.day, { target: { value: "1" } });
  expect(f.onTyping).toHaveBeenCalledTimes(1);
  expect(f.onChange).not.toHaveBeenCalled();
  expect(f.day.value).toBe("1");
});

it("Backspace from an empty box into the one before: typing", () => {
  const f = field();
  fireEvent.change(f.month, { target: { value: "" } });
  f.onTyping.mockClear();
  fireEvent.keyDown(f.month, { key: "Backspace" });
  expect(f.onTyping).toHaveBeenCalledTimes(1);
  expect(f.day.value).toBe("2");
});

it("a pasted date: typing, and the date", () => {
  const f = field();
  fireEvent.paste(f.day, { clipboardData: { getData: () => "01122026" } });
  expect(f.onTyping).toHaveBeenCalled();
  expect(f.onChange).toHaveBeenCalledWith("2026-12-01");
});

it("a value changed from outside isn't typing, and fills the boxes", () => {
  const f = field();
  f.rerender("2026-12-01");
  expect(f.onTyping).not.toHaveBeenCalled();
  expect([f.day.value, f.month.value, f.year.value]).toEqual(["01", "12", "2026"]);
});

// Owner, 2026-12-09 (before #55's merge): while a date is half-typed, Save is off, with "Finish the date to save." under the
// date. The field says when its boxes don't make a whole date (onUnfinished), and then shows the line itself, under the boxes;
// a field without onUnfinished shows nothing new.
function unfinishedField(value = "2026-11-20") {
  const onUnfinished = vi.fn<(u: boolean) => void>();
  const ui = (show: boolean) => <ThemeProvider>{show && <DateFieldDMY id="d" value={value} onChange={() => {}} onUnfinished={onUnfinished} />}</ThemeProvider>;
  const r = render(ui(true));
  const [day] = [...document.querySelectorAll<HTMLInputElement>('input[type="text"]')];
  const line = () => [...document.querySelectorAll('[aria-live="polite"]')].map((e) => e.textContent).filter(Boolean);
  return { onUnfinished, day, line, unmount: () => r.rerender(ui(false)) };
}

it("half-typed: says so, and shows the line under the date, the day box described by it", () => {
  const f = unfinishedField();
  fireEvent.change(f.day, { target: { value: "1" } });
  expect(f.onUnfinished).toHaveBeenLastCalledWith(true);
  expect(f.line()).toEqual(["Finish the date to save."]);
  const ids = (f.day.getAttribute("aria-describedby") ?? "").split(" ");
  expect(ids.map((i) => document.getElementById(i)?.textContent)).toContain("Finish the date to save.");
});

it("whole again: says so, and the line empties (it stays on the page)", () => {
  const f = unfinishedField();
  fireEvent.change(f.day, { target: { value: "1" } });
  fireEvent.change(f.day, { target: { value: "15" } });
  expect(f.onUnfinished).toHaveBeenLastCalledWith(false);
  expect(f.line()).toEqual([]);
  expect(document.querySelector('[aria-live="polite"]')).not.toBeNull();
});

it("gone from the screen while half-typed: says it's no longer unfinished", () => {
  const f = unfinishedField();
  fireEvent.change(f.day, { target: { value: "1" } });
  f.unmount();
  expect(f.onUnfinished).toHaveBeenLastCalledWith(false);
});

it("a field without onUnfinished shows no line", () => {
  const f = field();
  fireEvent.change(f.day, { target: { value: "1" } });
  expect(document.querySelector('[aria-live="polite"]')).toBeNull();
});
