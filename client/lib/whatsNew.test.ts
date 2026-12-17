// What's new (owner's ask, 17 Dec 2026: "whenever a new version is out you should tell the user what was updated";
// plan docs/plans/whats-new.md). The notes file's shape, and which notes a device shows.
import { it, expect } from "vitest";
import { RELEASES, MAX_LINE, MAX_SHOWN, notesToShow, type Release } from "./whatsNew";

it("the notes: ids are dates, unique and newest first, with one to five short lines each", () => {
  expect(RELEASES.length).toBeGreaterThan(0);
  const ids = RELEASES.map((r) => r.id);
  for (const id of ids) expect(id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(new Set(ids).size).toBe(ids.length);
  expect([...ids].sort().reverse()).toEqual(ids);
  for (const r of RELEASES) {
    expect(r.lines.length).toBeGreaterThanOrEqual(1);
    expect(r.lines.length).toBeLessThanOrEqual(5);
    for (const line of r.lines) {
      expect(line.trim()).toBe(line);
      expect(line.length).toBeGreaterThan(0);
      expect(line.length).toBeLessThanOrEqual(MAX_LINE);
    }
  }
});

const rel = (id: string, ...lines: string[]): Release => ({ id, lines });
const LIST = [rel("2027-03-01", "C1"), rel("2027-02-01", "B1", "B2"), rel("2027-01-01", "A1")];

it("notes newer than the one last shown show, newest first, and Got it stores the newest id", () => {
  expect(notesToShow(LIST, "2027-01-01", true)).toEqual({ show: [LIST[0], LIST[1]], seen: "2027-03-01", markNow: false });
});

it("nothing newer than the one last shown: nothing shows", () => {
  expect(notesToShow(LIST, "2027-03-01", true).show).toEqual([]);
});

it("a newer release later shows only its own lines", () => {
  expect(notesToShow(LIST, "2027-02-01", true).show).toEqual([LIST[0]]);
});

it("a new account shows nothing and marks the newest note seen at once", () => {
  expect(notesToShow(LIST, null, false)).toEqual({ show: [], seen: "2027-03-01", markNow: true });
});

it("an account with entries and no key yet sees only the newest release, once", () => {
  expect(notesToShow(LIST, null, true)).toEqual({ show: [LIST[0]], seen: "2027-03-01", markNow: false });
});

it("a release with no lines shows nothing", () => {
  const list = [rel("2027-04-01"), ...LIST];
  expect(notesToShow(list, "2027-03-01", true)).toEqual({ show: [], seen: "2027-04-01", markNow: true });
  expect(notesToShow(list, "2027-02-01", true).show).toEqual([LIST[0]]);
});

it("more than three unseen releases: only the last three", () => {
  const list = [rel("2027-06-01", "F"), rel("2027-05-01", "E"), rel("2027-04-01", "D"), ...LIST];
  expect(MAX_SHOWN).toBe(3);
  expect(notesToShow(list, "2027-01-01", true).show.map((r) => r.id)).toEqual(["2027-06-01", "2027-05-01", "2027-04-01"]);
});

it("no notes at all: nothing shows and nothing is stored", () => {
  expect(notesToShow([], null, true)).toEqual({ show: [], seen: null, markNow: false });
});
