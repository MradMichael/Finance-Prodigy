// TODO 150 (AUDIT 2.4.201; owner, 2026-12-01): the one way an amount box is read. A lone "." read as not-a-number, and a
// figure of 309 digits as infinity; both were saved, and JSON keeps both as nothing.

/** What an amount box holds, or null when it isn't a number: empty, a lone "." or "-", or too many digits to be one. */
export function parseAmount(text: string): number | null {
  const n = read(text);
  return Number.isFinite(n) ? n : null;
}

/** What an amount box is left with once it's left: nothing if it isn't a number, the ceiling if it's past it. */
export function settleAmount(text: string, max: number, allowNegative = false): string {
  const n = read(text);
  if (Number.isNaN(n)) return "";
  if (n > max) return String(max);
  if (allowNegative && n < -max) return String(-max);
  return text;
}

const read = (text: string) => parseFloat(text.replace(/,/g, ""));
