/**
 * Local PostgreSQL for development — no Docker or Postgres install needed.
 *
 * Uses the `embedded-postgres` package (real Postgres 17 binaries shipped via
 * npm). Data persists in ./.pgdata between runs. Keep this terminal open while
 * developing; press Ctrl+C to stop the database cleanly.
 *
 * Usage:  npm run db:local
 * URL:    postgresql://postgres:postgres@localhost:5433/shiftsync
 *
 * In production use a managed Postgres (Neon / Supabase) instead.
 */
import EmbeddedPostgres from "embedded-postgres";
import { existsSync } from "node:fs";

const PORT = Number(process.env.LOCAL_DB_PORT ?? 5433);
const DB_NAME = "shiftsync";
const dataDir = "./.pgdata";
const firstRun = !existsSync(dataDir);

const pg = new EmbeddedPostgres({
  databaseDir: dataDir,
  user: "postgres",
  password: "postgres",
  port: PORT,
  persistent: true,
  autoRehydrateSymlinks: true,
  // Force UTF-8: on Windows initdb otherwise defaults to the WIN1252 code page.
  initdbFlags: ["--encoding=UTF8", "--no-locale"],
  onLog: () => {}, // silence routine Postgres logs
});

async function main() {
  if (firstRun) await pg.initialise();
  await pg.start();
  if (firstRun) await pg.createDatabase(DB_NAME);
  console.log(`\n✔ Postgres running: postgresql://postgres:postgres@localhost:${PORT}/${DB_NAME}`);
  console.log("  Press Ctrl+C to stop.\n");
}

async function shutdown() {
  console.log("\nStopping Postgres…");
  await pg.stop();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

main().catch(async (err) => {
  console.error(err);
  try { await pg.stop(); } catch {}
  process.exit(1);
});
