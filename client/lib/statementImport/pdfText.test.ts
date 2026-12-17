// FB-1c (SEC-03): the content policy has no 'unsafe-eval'. pdf.js 6 never
// uses eval, so it is opened with no eval option, its worker comes from
// ESSA's own site, and the loading task frees the document when done.
import { describe, it, expect, vi } from "vitest";

const getDocument = vi.fn();
vi.mock("pdfjs-dist", () => ({ GlobalWorkerOptions: {}, getDocument: (...a: unknown[]) => getDocument(...a) }));

import { extractPositionedText } from "./pdfText";

describe("opening a statement PDF", () => {
  it("opens the PDF with its worker from ESSA's own site and frees it after", async () => {
    const pdf = { numPages: 1, getPage: async () => ({ getTextContent: async () => ({ items: [{ str: "Balance", transform: [1, 0, 0, 1, 10, 20] }] }) }) };
    const destroy = vi.fn(async () => {});
    getDocument.mockReturnValue({ promise: Promise.resolve(pdf), destroy });
    const pdfjs = await import("pdfjs-dist");

    const file = new File([new Uint8Array([37, 80, 68, 70])], "s.pdf", { type: "application/pdf" });
    const items = await extractPositionedText(file);

    expect(getDocument).toHaveBeenCalledTimes(1);
    expect(getDocument.mock.calls[0][0]).not.toHaveProperty("isEvalSupported");
    expect(destroy).toHaveBeenCalledTimes(1);
    expect((pdfjs.GlobalWorkerOptions as { workerSrc?: string }).workerSrc).toBe("/pdf.worker.min.mjs");
    expect(items).toEqual([{ text: "Balance", x: 10, y: 20, page: 1 }]);
  });
});
