import type { Metadata } from "next";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, PageHeader } from "@/components/ui";
import { requireUser } from "@/server/auth/dal";
import { prisma } from "@/server/db";
import { getSettings } from "@/server/services/core";
import { setPreferenceAction } from "@/app/actions/agent";
import { addDays, formatDateLabel, isoToDbDate, todayIST, weekStartOf } from "@/lib/domain/time";
import { PATTERN_LABEL } from "@/lib/domain/types";

export const metadata: Metadata = { title: "Preferences" };

const RULE_TEXT = {
  SENIORITY: "longest-serving agents first",
  ROTATION: "agents who didn't get their preference last week go first",
  FIRST_COME: "earliest requests first",
};

/** FR5: optional weekly timing preference for the next weeks. */
export default async function PreferencesPage() {
  const user = await requireUser();
  const team = user.teamId ? await prisma.team.findUnique({ where: { id: user.teamId } }) : null;
  const settings = await getSettings();
  const next = addDays(weekStartOf(todayIST()), 7);
  const weeks = [next, addDays(next, 7), addDays(next, 14)];
  const rows = await prisma.week.findMany({ where: { weekStart: { in: weeks.map(isoToDbDate) } }, include: { preferences: { where: { userId: user.id } } } });
  const choosable = team?.allowedPatterns.filter((p) => p !== "MORNING") ?? [];

  return (
    <>
      <PageHeader title="Shift preferences" subtitle="Tell the scheduler which timing you'd like for an upcoming week." />
      {!team || choosable.length < 2 ? (
        <Card><p className="text-sm text-slate-600">{team ? `${team.displayName} agents always work ${team.allowedPatterns.map((p) => PATTERN_LABEL[p]).join(" / ")} shifts, so there is nothing to choose.` : "You are not in a team."}</p></Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-3">
          {weeks.map((ws) => {
            const row = rows.find((r) => r.weekStart.toISOString().slice(0, 10) === ws);
            const current = row?.preferences[0]?.preferredPattern;
            const locked = row?.status === "PUBLISHED";
            return (
              <Card key={ws} title={`Week of ${formatDateLabel(ws)}`} actions={locked ? <Badge tone="green">Published</Badge> : current ? <Badge tone="indigo">{PATTERN_LABEL[current]}</Badge> : <Badge>No preference</Badge>}>
                {locked ? <p className="text-sm text-slate-500">The roster for this week is published.</p> : (
                  <ActionForm action={setPreferenceAction} submitLabel="Save">
                    <input type="hidden" name="weekStart" value={ws} />
                    <div className="space-y-2 text-sm">
                      {choosable.map((p) => (
                        <label key={p} className="flex items-center gap-2"><input type="radio" name="pattern" value={p} defaultChecked={current === p} required /> {PATTERN_LABEL[p]}</label>
                      ))}
                      <label className="flex items-center gap-2"><input type="radio" name="pattern" value="NONE" defaultChecked={!current} /> No preference</label>
                    </div>
                  </ActionForm>
                )}
              </Card>
            );
          })}
        </div>
      )}
      <p className="mt-4 text-sm text-slate-500">
        Preferences are honoured when possible. Each timing needs enough people, so when too many ask for the same one, the priority rule decides: <strong>{RULE_TEXT[settings.priorityRule]}</strong>.
        Your timing stays fixed for the whole week.
      </p>
    </>
  );
}
