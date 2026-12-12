// LB6 (owner, 2026-12-12): the old analytics warehouse holds copies that
// deleting an account can't reach. The owner chose to keep the copies of
// protected-domain accounts for now, so the tables stay and a one-time
// cleanup removes everyone else's copies. These checks read the migration
// itself, since CI has no Postgres: what it deletes, what it never touches,
// the order (children before parents, so no foreign key blocks it), and that
// the protected rule is exactly the one the test fixtures enforce.
import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { PROTECTED_DOMAINS, PROTECTED_LABELS } from "./support/fakePrisma";

const FILE = join(__dirname, "..", "prisma", "migrations", "20261212180000_lb6_remove_unprotected_warehouse_copies", "migration.sql");
const raw = () => readFileSync(FILE, "utf8");
// SQL without comments, so a word in a comment can't pass or fail a check.
const sql = () => raw().split("\n").map((l) => l.replace(/--.*$/, "")).join("\n");

const PER_USER = [
  "budget_line", "fact_goal_contribution", "fact_debt_payment", "fact_transaction",
  "fact_monthly_snapshot", "budget", "goal", "debt", "dim_account", "dim_user",
];

describe("LB6 cleanup migration", () => {
  it("exists", () => {
    expect(existsSync(FILE)).toBe(true);
  });

  it("runs in one transaction", () => {
    const s = sql().trim();
    expect(s.startsWith("BEGIN;")).toBe(true);
    expect(s.endsWith("COMMIT;")).toBe(true);
  });

  it("deletes rows only, from exactly the per-user warehouse tables", () => {
    const s = sql();
    for (const word of [/\bDROP\s+TABLE\b/i, /\bDROP\s+VIEW\b/i, /\bTRUNCATE\b/i, /\bCASCADE\b/i, /\bALTER\b/i, /\bUPDATE\b/i, /\bINSERT\b/i]) {
      expect(s).not.toMatch(word);
    }
    const targets = [...s.matchAll(/DELETE\s+FROM\s+"([a-z_]+)"/gi)].map((m) => m[1]);
    expect(new Set(targets)).toEqual(new Set(PER_USER));
    expect(targets.length).toBe(PER_USER.length);
  });

  it("never deletes from the backup, the migration log or the shared calendar and categories", () => {
    const s = sql();
    for (const t of ["user_sync", "_prisma_migrations", "dim_date", "dim_category"]) {
      expect(s).not.toMatch(new RegExp(`DELETE\\s+FROM\\s+"${t}"`, "i"));
    }
    expect(s).not.toMatch(/"user_sync"/);
  });

  it("deletes children before their parents", () => {
    const s = sql();
    const at = (t: string) => s.search(new RegExp(`DELETE\\s+FROM\\s+"${t}"`, "i"));
    const before = (a: string, b: string) => expect(at(a), `${a} before ${b}`).toBeLessThan(at(b));
    before("budget_line", "budget");
    before("fact_goal_contribution", "goal");
    before("fact_debt_payment", "debt");
    before("fact_transaction", "dim_account");
    for (const t of PER_USER.filter((x) => x !== "dim_user")) before(t, "dim_user");
  });

  it("keeps every protected-domain account, by the same rule the test fixtures use", () => {
    const s = sql();
    // Domain is everything after the last @, lower-cased, as fakePrisma reads it.
    expect(s).toMatch(/regexp_replace\(lower\("email"\), '\^\.\*@', ''\)/);
    const labels = [...s.matchAll(/LIKE '([a-z]+\.)%'/g)].map((m) => m[1]);
    expect(new Set(labels)).toEqual(new Set(PROTECTED_LABELS));
    // Every protected domain is covered by a label, so the domain list adds nothing the labels miss.
    for (const d of PROTECTED_DOMAINS) expect(PROTECTED_LABELS.some((l) => d.startsWith(l)), d).toBe(true);
    // The rule picks the accounts to remove: NOT protected.
    expect(s).toMatch(/WHERE\s+NOT\s*\(/i);
  });

  it("every delete is limited to the accounts picked for removal", () => {
    const stmts = sql().split(";").filter((x) => /DELETE\s+FROM/i.test(x));
    for (const st of stmts) expect(st, st.trim().slice(0, 60)).toMatch(/lb6_remove/);
  });
});
