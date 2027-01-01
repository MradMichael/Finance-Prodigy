// Arabic digits in the number boxes (plan docs/plans/arabic.md, part 1). A phone set to Arabic can send ٠ to ٩ (or ۰ to ۹)
// with its own decimal mark ٫, thousands mark ٬ and comma ،. The boxes knew only 0 to 9, "." and ",", and dropped the rest.

/** Arabic digits as 0 to 9; everything else as it is. */
export const plainDigits = (text: string): string =>
  text.replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (c) => String(c.charCodeAt(0) & 0xf));

/** An amount's text with plain digits, "." for ٫ and "," for ٬ and ،, and without the invisible marks that set a text's direction. */
export const plainNumber = (text: string): string =>
  plainDigits(text)
    .replace(/\u066B/g, ".")
    .replace(/[\u066C\u060C]/g, ",")
    .replace(/[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, "");

/**
 * What a box holds, read by `plain`, with the box itself changed to match and the caret kept beside the same digit. Left to
 * the next render, a changed value puts the caret at the end, so digits typed inside a figure would land in the wrong place.
 */
export function typedPlain(input: HTMLInputElement, plain: (text: string) => string): string {
  const shown = input.value;
  const text = plain(shown);
  if (text === shown) return text;
  const caret = input.selectionStart;
  input.value = text;
  if (caret !== null) {
    const at = plain(shown.slice(0, caret)).length;
    input.setSelectionRange(at, at);
  }
  return text;
}
