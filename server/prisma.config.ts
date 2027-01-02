import "dotenv/config";
import { defineConfig } from "prisma/config";

// Migrate needs Neon's direct (non-pooled) URL. `prisma generate` reads this
// file too but never connects, so an unset URL is allowed here; Migrate
// itself refuses to run without one.
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "ts-node prisma/seed.ts",
  },
  datasource: {
    url: process.env.DIRECT_URL ?? "",
  },
});
