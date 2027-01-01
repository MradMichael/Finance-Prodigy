/**
 * What a changed line must hold before it can go to everyone (docs/plans/arabic.md, part 3b): the same rules the Languages page
 * and every device go by (client/lib/ownWords.ts; test/words-publish.test.ts compares them), since the server takes nobody's
 * word for it. The server doesn't know ESSA's own lines, so whether a line still stands for one is the device's to check.
 */
const placesIn = (text: string) => [...new Set([...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))];

export type Line = string | Record<string, string>;
const FORMS = ["zero", "one", "two", "few", "many", "other"];

function textIsRight(english: string, form: string, text: string): boolean {
  if (text.trim() === "" || /[{}]/.test(text.replace(/\{\w+\}/g, ""))) return false;
  const wanted = placesIn(english), has = placesIn(text);
  // "One entry" and "two entries" can be words alone; every other form says the number.
  return has.every((p) => wanted.includes(p)) && wanted.every((p) => has.includes(p) || (p === "n" && ["zero", "one", "two"].includes(form)));
}

export function lineIsRight(english: string, line: Line): boolean {
  if (typeof line === "string") return textIsRight(english, "", line);
  const forms = Object.entries(line);
  return "other" in line && forms.every(([form, text]) => FORMS.includes(form) && textIsRight(english, form, text));
}
