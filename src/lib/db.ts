import "server-only"; // the build fails if browser code imports this file
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

function createClient() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set. Copy .env.example to .env.");
  }

  const max = Number(process.env.DATABASE_POOL_MAX || 10);
  if (!Number.isInteger(max) || max < 1) {
    throw new Error("DATABASE_POOL_MAX must be a positive whole number.");
  }

  const adapter = new PrismaPg({
    connectionString,
    max, // most connections this app process may open
    connectionTimeoutMillis: 5_000, // wait at most 5s for a free connection
    idleTimeoutMillis: 30_000, // close connections unused for 30s
  });
  return new PrismaClient({ adapter });
}

// Next.js can load a module more than once, and reloads it on every edit in
// development. Keeping the client on globalThis ensures one pool per process.
const globalForDb = globalThis as unknown as {
  db?: ReturnType<typeof createClient>;
};

export const db = (globalForDb.db ??= createClient());
