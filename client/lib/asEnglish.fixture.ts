/** A screen's source with its words as they read in English: `aria-label={t("Edit debt")}` as `aria-label="Edit debt"`, and a line between tags as itself, for the tests that find a control by its name there. */
export const asEnglish = (source: string) => source.replace(/\bt\(("(?:[^"\\]|\\.)*")\)/g, "$1").replace(/=\{("[^"]*")\}/g, "=$1").replace(/>\{"([^"]*)"\}</g, ">$1<");
