/**
 * One-time production setup (no demo data):
 *   - default settings, the two teams and the shift templates
 *   - the first admin account
 *
 * Usage:
 *   npx tsx scripts/setup-production.ts --email ops@company.com --name "Ops Admin" --password "S3cure-pass!"
 *
 * Safe to re-run: existing teams/templates/users are left unchanged.
 */
import "dotenv/config";
import bcrypt from "bcryptjs";
import { prisma } from "../src/server/db";

function arg(name: string): string {
  const i = process.argv.indexOf(`--${name}`);
  const v = i >= 0 ? process.argv[i + 1] : undefined;
  if (!v) {
    console.error(`Missing --${name}`);
    process.exit(1);
  }
  return v;
}

async function main() {
  const email = arg("email").toLowerCase();
  const name = arg("name");
  const password = arg("password");
  if (password.length < 10) throw new Error("Use a password of at least 10 characters.");

  await prisma.settings.upsert({ where: { id: "global" }, create: { id: "global" }, update: {} });
  await prisma.team.upsert({ where: { name: "VOUCHERS" }, create: { name: "VOUCHERS", displayName: "Vouchers", allowedPatterns: ["MORNING"] }, update: {} });
  await prisma.team.upsert({ where: { name: "TICKETING" }, create: { name: "TICKETING", displayName: "Ticketing", allowedPatterns: ["UK_IST", "SPANISH_IST"] }, update: {} });
  // [ASSUMPTION] times — confirm with the client, then edit in Admin → Teams & shifts.
  const templates = [
    { name: "Morning", pattern: "MORNING" as const, startTimeIST: "07:00", endTimeIST: "16:00" },
    { name: "Spanish + IST", pattern: "SPANISH_IST" as const, startTimeIST: "11:30", endTimeIST: "20:30" },
    { name: "UK + IST", pattern: "UK_IST" as const, startTimeIST: "12:30", endTimeIST: "21:30" },
  ];
  for (const t of templates) {
    await prisma.shiftTemplate.upsert({ where: { name: t.name }, create: { ...t, breakMinutes: 60 }, update: {} });
  }
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    console.log(`User ${email} already exists — not changed.`);
  } else {
    await prisma.user.create({
      data: { email, name, role: "ADMIN", passwordHash: await bcrypt.hash(password, 10), joinDate: new Date(new Date().toISOString().slice(0, 10)) },
    });
    console.log(`Admin ${email} created.`);
  }
  console.log("Done. Add agents in Admin → Users.");
}

main()
  .catch((e) => {
    console.error(e.message ?? e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
