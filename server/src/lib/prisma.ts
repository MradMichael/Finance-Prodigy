import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";

// Neon's compute sleeps when idle and takes a few seconds to wake; without a
// timeout, pg would wait on a stuck connection forever.
const CONNECT_TIMEOUT_MS = 10_000;
// A small pool: one Render instance, and Neon's pooler fans out behind it.
const POOL_MAX = 5;

export function createPrisma(databaseUrl: string | undefined): PrismaClient {
  if (!databaseUrl) throw new Error("DATABASE_URL is not set: the server can't reach the database.");
  const adapter = new PrismaPg({
    connectionString: databaseUrl,
    max: POOL_MAX,
    connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
  });
  return new PrismaClient({ adapter });
}

// Single shared instance, so the whole process uses one connection pool.
export const prisma = createPrisma(process.env.DATABASE_URL);
