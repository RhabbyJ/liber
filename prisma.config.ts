import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "packages/db/prisma/schema.prisma",
  migrations: {
    path: "packages/db/prisma/migrations",
  },
  // Making the client and checking the schema need no address. A command that does says so itself.
  datasource: {
    url: process.env.DIRECT_URL || process.env.DATABASE_URL,
  },
});
