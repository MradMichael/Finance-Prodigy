// Which database errors a sync transaction retries. Connection blips are
// retried; a genuine write conflict (P2034) and other request errors are not.
import { describe, it, expect } from "vitest";
import { Prisma } from "../src/generated/prisma/client";
import { isRetryableTransactionError } from "../src/routes/sync";

const known = (code: string) =>
  new Prisma.PrismaClientKnownRequestError("x", { code, clientVersion: "t" });

describe("isRetryableTransactionError", () => {
  it.each(["P1001", "P1002", "P1017", "P2028"])("retries connection error %s", (code) => {
    expect(isRetryableTransactionError(known(code))).toBe(true);
  });
  it("retries an initialization error", () => {
    expect(isRetryableTransactionError(new Prisma.PrismaClientInitializationError("x", "t"))).toBe(true);
  });
  it.each(["P2034", "P2002", "P2025"])("does not retry %s", (code) => {
    expect(isRetryableTransactionError(known(code))).toBe(false);
  });
  it("does not retry an unrelated error", () => {
    expect(isRetryableTransactionError(new Error("x"))).toBe(false);
  });
});
