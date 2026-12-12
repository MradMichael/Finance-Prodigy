// LB6: the old analytics warehouse is removed, not left behind.
//
// The server stopped writing it in 2.4.132 step 1; its only remaining use
// was account deletion's cleanup, which could not reach accounts without a
// backup row. This pins the removal: no code or schema for it, and one
// migration that drops every one of its tables and views and nothing else.
import { describe, it, expect } from "vitest";
import { existsSync, readdirSync, readFileSync } from "fs";
import { join } from "path";

const SERVER = join(__dirname, "..");
const read = (p: string) => readFileSync(join(SERVER, p), "utf8");

const TABLES = [
  "dim_user", "dim_date", "dim_category", "dim_account",
  "fact_transaction", "fact_debt_payment", "fact_goal_contribution", "fact_monthly_snapshot",
  "budget", "budget_line", "goal", "debt",
];
const VIEWS = ["vw_fact_ledger", "vw_monthly_bucket", "vw_category_variance"];
const MIGRATION = "prisma/migrations/20261212180000_drop_analytics_warehouse/migration.sql";

function srcFiles(dir: string): string[] {
  return readdirSync(join(SERVER, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? srcFiles(join(dir, e.name)) : e.name.endsWith(".ts") ? [join(dir, e.name)] : []);
}
const sql = () => read(MIGRATION).replace(/--.*$/gm, "");

describe("no code or schema for the warehouse is left", () => {
  it("the Prisma schema declares only the backup table", () => {
    const models = [...read("prisma/schema.prisma").matchAll(/^model\s+(\w+)/gm)].map((m) => m[1]);
    expect(models).toEqual(["UserSync"]);
  });

  it("no server source file mentions the warehouse code", () => {
    for (const f of srcFiles("src")) {
      expect(read(f), f).not.toMatch(/normalizeSync|deleteAllDataForEmail|normalizeToTables|dimAccount|factTransaction/);
    }
  });

  it("the warehouse's seed, its guard and its views file are gone", () => {
    for (const f of ["src/lib/normalizeSync.ts", "prisma/seed.ts", "prisma/seedGuard.ts", "prisma/analytics_views.sql"]) {
      expect(existsSync(join(SERVER, f)), f).toBe(false);
    }
    expect(JSON.parse(read("package.json")).prisma?.seed).toBeUndefined();
  });
});

describe("one migration drops the warehouse and nothing else", () => {
  it("drops every warehouse table and view", () => {
    const text = sql();
    for (const t of TABLES) expect(text, t).toMatch(new RegExp(`DROP TABLE "${t}";`));
    for (const v of VIEWS) expect(text, v).toMatch(new RegExp(`DROP VIEW IF EXISTS "${v}";`));
  });

  it("drops nothing that isn't the warehouse, and never cascades into other objects", () => {
    const text = sql();
    const dropped = [...text.matchAll(/DROP (?:TABLE|VIEW)(?: IF EXISTS)? "(\w+)"/g)].map((m) => m[1]);
    expect(dropped.sort()).toEqual([...TABLES, ...VIEWS].sort());
    expect(text).not.toMatch(/CASCADE|TRUNCATE|DELETE\s+FROM|user_sync|_prisma_migrations/i);
  });

  it("drops the views before the tables, children before parents, in one transaction", () => {
    const text = sql();
    const at = (name: string) => text.indexOf(`"${name}"`);
    expect(text.trim().startsWith("BEGIN;")).toBe(true);
    expect(text.trim().endsWith("COMMIT;")).toBe(true);
    for (const v of VIEWS) for (const t of TABLES) expect(at(v)).toBeLessThan(at(t));
    const before: [string, string][] = [
      ["fact_transaction", "dim_account"], ["fact_debt_payment", "debt"], ["fact_goal_contribution", "goal"],
      ["budget_line", "budget"], ["budget_line", "dim_category"], ["fact_transaction", "dim_date"],
      ["dim_account", "dim_user"], ["goal", "dim_user"], ["debt", "dim_user"], ["budget", "dim_user"],
      ["fact_monthly_snapshot", "dim_user"],
    ];
    for (const [child, parent] of before) expect(at(child), `${child} before ${parent}`).toBeLessThan(at(parent));
  });
});
