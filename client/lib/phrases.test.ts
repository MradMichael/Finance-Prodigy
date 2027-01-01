// Phrases that go inside other sentences (phrases.ts): the English ones read as they always did, and each language joins a
// list its own way.
import { it, expect, afterEach } from "vitest";
import { bucketName, dayOfMonth, listed, listedWithMore, nextPeriod, PastPeriods, pastPeriods, periodBefore, thePeriod, thisPeriod } from "./phrases";
import { periodNoun } from "./period";
import { speak } from "./words";
import { FR } from "./words/fr";
import { AR } from "./words/ar";

afterEach(() => speak("en", {}));
const seen = (s: string) => s.replace(/[\u2066-\u2069]/g, "");

it("the budget's period, by its noun", () => {
  for (const noun of [periodNoun(1 as never), periodNoun(26 as never)]) {
    expect([thisPeriod(noun), thePeriod(noun), nextPeriod(noun), pastPeriods(noun), PastPeriods(noun)])
      .toEqual([`this ${noun}`, `the ${noun}`, `next ${noun}`, `past ${noun}s`, `Past ${noun}s`]);
  }
});

it("a list of names", () => {
  const lists = () => [listed([]), listed(["A"]), listed(["A", "B"]), listed(["A", "B", "C"]), listedWithMore(["A", "B"], 0), listedWithMore(["A", "B"], 3)].map(seen);
  expect(lists()).toEqual(["", "A", "A and B", "A, B and C", "A, B", "A, B and 3 more"]);
  speak("fr", FR);
  expect(lists().slice(0, 5)).toEqual(["", "A", "A et B", "A, B et C", "A, B"]);
  speak("ar", AR);
  expect(lists().slice(0, 5)).toEqual(["", "A", "A وB", "A، B وC", "A، B"]);
});

it("Needs, Wants and Savings", () => {
  const all = () => (["NEEDS", "WANTS", "SAVINGS"] as const).map(bucketName);
  expect(all()).toEqual(["Needs", "Wants", "Savings"]);
  speak("fr", FR);
  expect(all()).toEqual(["Besoins", "Envies", "Épargne"]);
});

it("a day of the month, and the period before", () => {
  const days = () => [1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 28].map(dayOfMonth).join(" ");
  expect(days()).toBe("1st 2nd 3rd 4th 11th 12th 13th 21st 22nd 23rd 28th");
  expect([periodBefore("month"), periodBefore("cycle")]).toEqual(["the month before", "the cycle before"]);
  speak("fr", FR);
  expect(days()).toBe("1er 2 3 4 11 12 13 21 22 23 28");
  speak("ar", AR);
  expect(days()).toBe("1 2 3 4 11 12 13 21 22 23 28");
});
