import { createServer, type AddressInfo } from "node:net";
import { PrismaPg } from "@prisma/adapter-pg";
import { describe, expect, it } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import { toApiError } from "@/lib/api/errors";

describe("toApiError", () => {
  it("hides the details of unexpected errors", () => {
    const error = toApiError(new Error("password=hunter2"));
    expect(error.status).toBe(500);
    expect(error.message).not.toContain("hunter2");
  });

  it("maps a real unreachable database to 503", async () => {
    // Nothing listens on port 1, so the connection is refused.
    const adapter = new PrismaPg({ connectionString: "postgresql://x@127.0.0.1:1/x" });
    const client = new PrismaClient({ adapter });
    const error = await client.student.count().catch((e: unknown) => e);
    expect(toApiError(error).status).toBe(503);
  });

  it("maps a database that accepts connections but never answers to 503", async () => {
    const silent = createServer(() => {}).listen(0, "127.0.0.1");
    await new Promise((resolve) => silent.once("listening", resolve));
    const { port } = silent.address() as AddressInfo;
    const adapter = new PrismaPg({
      connectionString: `postgresql://x@127.0.0.1:${port}/x`,
      connectionTimeoutMillis: 200,
    });
    const client = new PrismaClient({ adapter });
    const error = await client.student.count().catch((e: unknown) => e);
    expect((error as Error).message).toContain("connection timeout");
    expect(toApiError(error).status).toBe(503);
    silent.close();
  });

  it("maps a real exhausted connection pool to 503", async () => {
    const adapter = new PrismaPg({
      connectionString: process.env.DATABASE_URL,
      max: 1,
      connectionTimeoutMillis: 1_000,
    });
    const client = new PrismaClient({ adapter });
    await client.$queryRaw`SELECT 1`; // open the only connection before occupying it
    const slow = client.$queryRaw`SELECT 1 FROM pg_sleep(2.5)`.then(() => "done");
    const error = await client.student.count().catch((e: unknown) => e);
    expect(toApiError(error).status).toBe(503);
    expect(await slow).toBe("done");
    await client.$disconnect();
  });
});
