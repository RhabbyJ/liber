import { defineConfig } from "prisma/config";
import settings from "./prisma.config";
import { writeBaseline } from "./scripts/generate-current-baseline.mjs";

/** For a brand-new database: one file that stands for the older migrations, then the newer ones. */
export default defineConfig({ ...settings, migrations: { path: writeBaseline() } });
