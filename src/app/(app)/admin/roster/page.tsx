import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { Badge, btn, Card, PageHeader, Table, td, th } from "@/components/ui";
import { requireAdmin } from "@/server/auth/dal";
import { prisma } from "@/server/db";
import { generateRosterAction } from "@/app/actions/admin";
import { addDays, dbDateToISO, formatDateLabel, isoToDbDate, todayIST, weekStartOf } from "@/lib/domain/time";

export const metadata: Metadata = { title: "Rosters" };

/** FR3/FR4: weekly cycle — generate a draft, review, publish on Monday morning. */
export default async function RostersPage() {
  await requireAdmin();
  const current = weekStartOf(todayIST());
  const list = [-3, -2, -1, 0, 1, 2].map((n) => addDays(current, n * 7));
  const weeks = await prisma.week.findMany({
    where: { weekStart: { in: list.map(isoToDbDate) } },
    include: { _count: { select: { assignments: true, preferences: true } } },
  });
  const byStart = new Map(weeks.map((w) => [dbDateToISO(w.weekStart), w]));
  return (
    <>
      <PageHeader title="Weekly rosters" subtitle="Generate a draft with the rule-driven allocator, review and adjust it, then publish (agents are notified)." />
      <Card>
        <Table>
          <thead><tr><th className={th}>Week</th><th className={th}>Status</th><th className={th}>Shifts</th><th className={th}>Preferences</th><th className={th}></th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {list.map((ws) => {
              const w = byStart.get(ws);
              return (
                <tr key={ws}>
                  <td className={td}>
                    <Link className="font-medium text-indigo-700 hover:underline" href={`/admin/roster/${ws}`}>{formatDateLabel(ws)} – {formatDateLabel(addDays(ws, 6))}</Link>
                    {ws === current && <span className="ml-2"><Badge tone="indigo">This week</Badge></span>}
                  </td>
                  <td className={td}>{!w || w._count.assignments === 0 ? <Badge>Not generated</Badge> : w.status === "PUBLISHED" ? <Badge tone="green">Published</Badge> : <Badge tone="amber">Draft</Badge>}</td>
                  <td className={td}>{w?._count.assignments ?? 0}</td>
                  <td className={td}>{w?._count.preferences ?? 0}</td>
                  <td className={td}>
                    <div className="flex flex-wrap gap-2">
                      <Link href={`/admin/roster/${ws}`} className={`${btn.secondary} ${btn.small}`}>Open</Link>
                      {w?.status !== "PUBLISHED" && (
                        <ActionForm action={generateRosterAction} submitLabel={w && w._count.assignments ? "Regenerate" : "Generate"} submitClass={`${btn.primary} ${btn.small}`} inline>
                          <input type="hidden" name="weekStart" value={ws} />
                        </ActionForm>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      </Card>
    </>
  );
}
