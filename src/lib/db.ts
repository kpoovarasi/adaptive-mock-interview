import "server-only"; // the build fails if browser code imports this file
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { PrismaClient } from "@/generated/prisma/client";
import { positiveInt } from "@/lib/env";
import { metrics } from "@/lib/metrics";

function createDatabase() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set. Copy .env.example to .env.");
  }

  const pool = new Pool({
    connectionString,
    max: positiveInt("DATABASE_POOL_MAX", 10), // most connections this app process may open
    connectionTimeoutMillis: 5_000, // wait at most 5s for a free connection
    idleTimeoutMillis: 30_000, // close connections unused for 30s
  });
  // Without this, losing an idle connection would stop the whole app.
  pool.on("error", (error: Error & { code?: string }) => {
    console.warn(
      JSON.stringify({ time: new Date().toISOString(), event: "db_connection_lost", code: error.code }),
    );
  });

  const client = new PrismaClient({
    adapter: new PrismaPg(pool, { disposeExternalPool: true }),
    // Wait at most 5s to begin a transaction, and stop one that runs for 10s.
    transactionOptions: { maxWait: 5_000, timeout: 10_000 },
    log: [{ emit: "event", level: "query" }],
  });
  client.$on("query", (event) => metrics.query(event.duration));
  return { client, pool };
}

// Next.js can load a module more than once, and reloads it on every edit in
// development. Keeping the client on globalThis ensures one pool per process.
const globalForDb = globalThis as unknown as {
  database?: ReturnType<typeof createDatabase>;
};
const database = (globalForDb.database ??= createDatabase());

export const db = database.client;

/** `waiting` above zero means requests are queueing for a connection. */
export const poolStats = () => ({
  max: database.pool.options.max,
  open: database.pool.totalCount,
  idle: database.pool.idleCount,
  waiting: database.pool.waitingCount,
});
