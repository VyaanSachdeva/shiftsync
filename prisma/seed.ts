/**
 * Seed data for development and demos.
 *
 *  - 2 teams, 4 shift templates (times are ASSUMPTIONS until the client confirms)
 *  - 2 admins, 10 Vouchers agents, 20 Ticketing agents (fake people)
 *  - The previous 4 weeks + the current week generated and published with the
 *    real generator, and demo (MOCK) attendance up to now
 *  - Next week: empty draft with some preferences, so the admin can demo
 *    "Generate → Review → Publish"
 *  - A few pending leave requests and a swap waiting for admin approval
 *
 * Run: npm run db:seed   (WARNING: wipes all existing data)
 */
import "dotenv/config";
import bcrypt from "bcryptjs";
import { prisma } from "../src/server/db";
import { addDays, dbDateToISO, isoToDbDate, todayIST, weekStartOf } from "../src/lib/domain/time";
import { ensureWeek, generateDraft, publishWeek } from "../src/server/services/roster";
import { syncAttendance } from "../src/server/services/attendance";
import { decideLeave, requestLeave } from "../src/server/services/leave";
import { createSwap, respondSwap } from "../src/server/services/swaps";

process.env.SHIFTSYNC_SILENT_EMAIL = "1"; // don't log hundreds of demo emails

const DOMAIN = "bigw.example"; // reserved example domain — no real mailboxes
const AGENT_PASSWORD = "Agent@123";
const ADMIN_PASSWORD = "Admin@123";

const VOUCHERS = ["Aarav Sharma", "Diya Patel", "Vivaan Gupta", "Ananya Singh", "Aditya Verma", "Ishita Rao", "Kabir Mehta", "Saanvi Joshi", "Arjun Nair", "Myra Kapoor"];
const TICKETING = [
  "Riya Malhotra", "Rohan Iyer", "Kavya Reddy", "Dhruv Bhatia", "Meera Pillai", "Aryan Chopra", "Tara Menon", "Kunal Saxena",
  "Nisha Agarwal", "Yash Thakur", "Pooja Desai", "Rahul Khanna", "Sneha Kulkarni", "Vikram Sethi", "Aisha Khan", "Siddharth Jain",
  "Priya Bose", "Karan Arora", "Neha Mishra", "Manav Dutta",
];

const email = (name: string) => `${name.toLowerCase().replace(/[^a-z]+/g, ".")}@${DOMAIN}`;
const joinDate = (i: number) => isoToDbDate(`${2017 + (i % 8)}-${String((i % 12) + 1).padStart(2, "0")}-${String((i % 27) + 1).padStart(2, "0")}`);

async function wipe() {
  // Order matters because of foreign keys.
  await prisma.notification.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.attendanceLog.deleteMany();
  await prisma.swapRequest.deleteMany();
  await prisma.leaveRequest.deleteMany();
  await prisma.preference.deleteMany();
  await prisma.assignment.deleteMany();
  await prisma.weeklyTiming.deleteMany();
  await prisma.week.deleteMany();
  await prisma.weekendRotation.deleteMany();
  await prisma.user.deleteMany();
  await prisma.shiftTemplate.deleteMany();
  await prisma.team.deleteMany();
  await prisma.settings.deleteMany();
}

async function main() {
  console.log("Seeding ShiftSync…");
  await wipe();

  await prisma.settings.create({ data: { id: "global" } });

  const vouchers = await prisma.team.create({
    data: { name: "VOUCHERS", displayName: "Vouchers", allowedPatterns: ["MORNING"], allowNight: false },
  });
  const ticketing = await prisma.team.create({
    data: { name: "TICKETING", displayName: "Ticketing", allowedPatterns: ["UK_IST", "SPANISH_IST"], allowNight: false },
  });

  // [ASSUMPTION] shift times — to be confirmed with the client.
  await prisma.shiftTemplate.createMany({
    data: [
      { name: "Morning", pattern: "MORNING", startTimeIST: "07:00", endTimeIST: "16:00", breakMinutes: 60 },
      { name: "Spanish + IST", pattern: "SPANISH_IST", startTimeIST: "11:30", endTimeIST: "20:30", breakMinutes: 60 },
      { name: "UK + IST", pattern: "UK_IST", startTimeIST: "12:30", endTimeIST: "21:30", breakMinutes: 60 },
      // Exists so the "Ticketing never on nights" rule can be demonstrated.
      { name: "UK Night", pattern: "UK_IST", startTimeIST: "22:00", endTimeIST: "07:00", breakMinutes: 60, isNight: true },
    ],
  });

  const [adminHash, agentHash] = await Promise.all([bcrypt.hash(ADMIN_PASSWORD, 10), bcrypt.hash(AGENT_PASSWORD, 10)]);
  const admin = await prisma.user.create({
    data: { name: "Neha Verma", email: `admin@${DOMAIN}`, passwordHash: adminHash, role: "ADMIN", joinDate: isoToDbDate("2015-04-01") },
  });
  await prisma.user.create({
    data: { name: "Rajesh Kumar", email: `ops@${DOMAIN}`, passwordHash: adminHash, role: "ADMIN", joinDate: isoToDbDate("2016-06-15") },
  });
  const agents = await prisma.$transaction([
    ...VOUCHERS.map((name, i) => prisma.user.create({ data: { name, email: email(name), zoomEmail: email(name), passwordHash: agentHash, teamId: vouchers.id, joinDate: joinDate(i) } })),
    ...TICKETING.map((name, i) => prisma.user.create({ data: { name, email: email(name), zoomEmail: email(name), passwordHash: agentHash, teamId: ticketing.id, joinDate: joinDate(i + 3) } })),
  ]);
  const byName = new Map(agents.map((a) => [a.name, a]));
  console.log(`  ${agents.length} agents, 2 admins`);

  // ---- History: previous 4 weeks + current week, published ----
  const today = todayIST();
  const thisWeek = weekStartOf(today);
  const firstWeek = addDays(thisWeek, -28);

  // An approved leave in the past (requested & approved before that roster was generated).
  const pastLeaveUser = byName.get("Kavya Reddy")!;
  await prisma.leaveRequest.create({
    data: {
      userId: pastLeaveUser.id, startDate: isoToDbDate(addDays(firstWeek, 8)), endDate: isoToDbDate(addDays(firstWeek, 9)),
      type: "SICK", reason: "Fever", status: "APPROVED", decidedById: admin.id, decidedAt: new Date(),
    },
  });

  for (let ws = firstWeek; ws <= thisWeek; ws = addDays(ws, 7)) {
    // A few preferences each week so the allocator has something to honour.
    const week = await ensureWeek(ws);
    const prefers = TICKETING.slice(0, 6).map((n) => byName.get(n)!);
    await prisma.preference.createMany({
      data: prefers.map((u, i) => ({ weekId: week.id, userId: u.id, preferredPattern: i % 2 === 0 ? "UK_IST" : "SPANISH_IST" })),
    });
    const gen = await generateDraft(ws, admin.id);
    const pub = await publishWeek(ws, admin.id);
    console.log(`  week ${ws}: ${gen.message} | ${pub.ok ? "published" : pub.message}`);
  }

  const sync = await syncAttendance({ from: firstWeek, to: today, source: "MOCK", actorId: null });
  console.log(`  demo attendance: ${sync.updated} shifts`, sync.counts);

  // ---- Next week: draft with preferences (12 want UK, more than capacity) ----
  const nextWeek = addDays(thisWeek, 7);
  const next = await ensureWeek(nextWeek);
  await prisma.preference.createMany({
    data: TICKETING.slice(0, 12).map((n, i) => ({
      weekId: next.id, userId: byName.get(n)!.id, preferredPattern: "UK_IST" as const,
      createdAt: new Date(Date.now() - (12 - i) * 3600_000),
    })),
  });

  // ---- Pending leave requests ----
  await requestLeave({ userId: byName.get("Diya Patel")!.id, startDate: addDays(nextWeek, 2), endDate: addDays(nextWeek, 3), type: "CASUAL", reason: "Family function" });
  await requestLeave({ userId: byName.get("Rohan Iyer")!.id, startDate: addDays(nextWeek, 4), endDate: addDays(nextWeek, 4), type: "EARNED", reason: "Personal work" });
  // A decided one for history
  await requestLeave({ userId: byName.get("Tara Menon")!.id, startDate: addDays(nextWeek, 0), endDate: addDays(nextWeek, 0), type: "CASUAL", reason: "Doctor appointment" });
  const tara = await prisma.leaveRequest.findFirstOrThrow({ where: { userId: byName.get("Tara Menon")!.id, status: "PENDING" } });
  await decideLeave({ id: tara.id, actorId: admin.id, approve: true, note: "Approved", acceptWarnings: true });

  // ---- A swap waiting for admin approval (weekend cover, same team & timing) ----
  try {
    const now = new Date();
    const weekendShift = await prisma.assignment.findFirst({
      where: { week: { weekStart: isoToDbDate(thisWeek) }, isWeekend: true, startUtc: { gt: now }, user: { teamId: ticketing.id } },
      orderBy: { startUtc: "asc" },
    });
    if (weekendShift) {
      const weekendUsers = await prisma.assignment.findMany({ where: { weekId: weekendShift.weekId, isWeekend: true }, select: { userId: true } });
      const busy = new Set(weekendUsers.map((w) => w.userId));
      const sameTiming = await prisma.weeklyTiming.findFirst({
        where: { weekId: weekendShift.weekId, templateId: weekendShift.templateId, userId: { notIn: [...busy] } },
      });
      if (sameTiming) {
        const r = await createSwap({ actorId: weekendShift.userId, type: "DAY", fromAssignmentId: weekendShift.id, toUserId: sameTiming.userId, reason: "Family visiting this weekend" });
        const swap = await prisma.swapRequest.findFirst({ where: { fromAssignmentId: weekendShift.id } });
        if (swap) await respondSwap(swap.id, sameTiming.userId, true);
        console.log(`  swap: ${r.message}`);
      }
    }
  } catch (err) {
    console.warn("  (skipped demo swap)", (err as Error).message);
  }

  // Clear the demo notifications generated by history so inboxes start clean,
  // but keep the ones for the pending items above.
  await prisma.notification.deleteMany({ where: { title: { startsWith: "Roster published" }, createdAt: { lt: new Date(Date.now() - 1000) } } });
  const latest = await prisma.week.findUniqueOrThrow({ where: { weekStart: isoToDbDate(thisWeek) } });
  await prisma.notification.createMany({
    data: agents.map((a) => ({ userId: a.id, title: `Roster published for week of ${dbDateToISO(latest.weekStart)}`, body: "Your shifts for this week are available.", link: "/my-shifts" })),
  });

  console.log("\nDone. Log in with:");
  console.log(`  Admin: admin@${DOMAIN} / ${ADMIN_PASSWORD}`);
  console.log(`  Agent: ${email("Riya Malhotra")} / ${AGENT_PASSWORD}  (Ticketing)`);
  console.log(`  Agent: ${email("Aarav Sharma")} / ${AGENT_PASSWORD}  (Vouchers)`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
