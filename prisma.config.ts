import "dotenv/config"; // loads .env for Prisma commands
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  // Empty fallback lets "prisma generate" run before .env exists.
  datasource: { url: process.env.DATABASE_URL ?? "" },
});
