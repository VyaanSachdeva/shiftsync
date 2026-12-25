import { execSync } from "node:child_process";

/** Reset the database to the known seed before the E2E run. */
export default function globalSetup() {
  execSync("npx tsx prisma/seed.ts", { stdio: "inherit" });
}
