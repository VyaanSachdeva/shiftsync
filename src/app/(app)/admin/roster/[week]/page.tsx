import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { RosterFiltersForm, RosterGrid } from "@/components/roster-grid";
import { Badge, btn, Card, input, label, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/server/auth/dal";
import { str, weekRoster } from "@/server/queries";
import { loadWeekContext } from "@/server/services/core";
import { prisma } from "@/server/db";
import { editAssignmentAction, generateRosterAction, publishRosterAction, unpublishRosterAction } from "@/app/actions/admin";
import { validateWeek } from "@/lib/rules/engine";
import { addDays, formatDateLabel, formatDateTime, isoToDbDate, isValidISODate, weekDates, weekStartOf } from "@/lib/domain/time";
import { PATTERN_LABEL } from "@/lib/domain/types";

export const metadata: Metadata = { title: "Roster review" };

export default async function RosterWeekPage({ params, searchParams }: PageProps<"/admin/roster/[week]">) {
  await requireAdmin();
  const { week: ws } = await params;
  if (!isValidISODate(ws) || weekStartOf(ws) !== ws) notFound();
  const sp = await searchParams;
  const day = str(sp.day);
  const filters = { team: str(sp.team), day: weekDates(ws).includes(day) ? day : "", shift: str(sp.shift) };

  const [roster, ctx, prefs] = await Promise.all([
    weekRoster(ws, true),
    loadWeekContext(ws),
    prisma.preference.findMany({ where: { week: { weekStart: isoToDbDate(ws) } }, include: { user: true }, orderBy: { createdAt: "asc" } }),
  ]);
  const week = roster.week;
  const violations = week ? validateWeek(ctx) : [];
  const errors = violations.filter((v) => v.severity === "error");
  const warnings = violations.filter((v) => v.severity === "warning");
  const published = week?.status === "PUBLISHED";
  const generated = roster.assignments.length > 0;

  return (
    <>
      <PageHeader
        title={`Week of ${formatDateLabel(ws)}`}
        subtitle={<>{published ? <Badge tone="green">Published</Badge> : generated ? <Badge tone="amber">Draft</Badge> : <Badge>Not generated</Badge>}{week?.publishedAt && <span className="ml-2">on {formatDateTime(week.publishedAt)}</span>}</>}
        actions={
          <>
            <Link className={btn.secondary} href={`/admin/roster/${addDays(ws, -7)}`}>← Prev</Link>
            <Link className={btn.secondary} href={`/admin/roster/${addDays(ws, 7)}`}>Next →</Link>
            {!published && (
              <ActionForm action={generateRosterAction} submitLabel={generated ? "Regenerate draft" : "Generate draft"} submitClass={btn.secondary} inline>
                <input type="hidden" name="weekStart" value={ws} />
              </ActionForm>
            )}
            {!published && generated && (
              <ActionForm action={publishRosterAction} submitLabel="Publish & notify" submitClass={btn.primary} inline>
                <input type="hidden" name="weekStart" value={ws} />
              </ActionForm>
            )}
          </>
        }
      />

      {generated && (
        <div className="mb-6 grid gap-4 lg:grid-cols-2">
          <Card title="Rule check" actions={errors.length ? <Badge tone="red">{errors.length} error(s)</Badge> : <Badge tone="green">No errors</Badge>}>
            {violations.length === 0 ? <p className="text-sm text-emerald-700">✔ All client rules are satisfied.{!published && " Ready to publish."}</p> : (
              <ul className="max-h-56 space-y-1 overflow-y-auto text-sm">
                {errors.map((v, i) => <li key={`e${i}`} className="text-rose-700">✖ {v.message}</li>)}
                {warnings.map((v, i) => <li key={`w${i}`} className="text-amber-700">⚠ {v.message}</li>)}
              </ul>
            )}
            {errors.length > 0 && <p className="mt-2 text-xs text-slate-500">Errors block publishing. Warnings (e.g. coverage) are allowed.</p>}
          </Card>
          <Card title="Generator notes & preferences">
            {week?.notes.length ? (
              <ul className="mb-3 max-h-32 space-y-1 overflow-y-auto text-sm text-slate-600">{week.notes.map((n, i) => <li key={i}>• {n}</li>)}</ul>
            ) : <p className="mb-3 text-sm text-slate-500">No notes from the generator.</p>}
            <p className="text-sm text-slate-600">
              {prefs.length} preference(s):{" "}
              {Object.entries(prefs.reduce<Record<string, number>>((a, p) => ({ ...a, [p.preferredPattern]: (a[p.preferredPattern] ?? 0) + 1 }), {}))
                .map(([p, n]) => `${n} × ${PATTERN_LABEL[p as keyof typeof PATTERN_LABEL]}`).join(", ") || "none"}
            </p>
          </Card>
        </div>
      )}

      {!generated && !published && (
        <Card className="mb-6"><p className="text-sm text-slate-600">No roster yet. Click <strong>Generate draft</strong>: Vouchers get Morning, Ticketing is split between UK + IST and Spanish + IST (preferences honoured by the priority rule), everyone works every weekday, and weekend duty goes to whoever has worked the fewest recent weekends.</p></Card>
      )}

      {generated && (
        <Card title="Edit a shift" className="mb-6">
          <ActionForm action={editAssignmentAction} submitLabel="Save change" inline>
            <input type="hidden" name="weekStart" value={ws} />
            <div className="min-w-[12rem] flex-1"><label className={label} htmlFor="userId">Agent</label>
              <select id="userId" name="userId" className={input} required defaultValue="">
                <option value="" disabled>Choose…</option>
                {roster.teams.map((t) => (
                  <optgroup key={t.id} label={t.displayName}>
                    {roster.agents.filter((a) => a.teamId === t.id).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </optgroup>
                ))}
              </select>
            </div>
            <div><label className={label} htmlFor="date">Day</label>
              <select id="date" name="date" className={input}>
                {weekDates(ws).map((d) => <option key={d} value={d}>{formatDateLabel(d)}</option>)}
                <option value="WEEK">Whole week (change timing)</option>
              </select>
            </div>
            <div><label className={label} htmlFor="templateId">Shift</label>
              <select id="templateId" name="templateId" className={input}>
                {roster.templates.filter((t) => t.active).map((t) => <option key={t.id} value={t.id}>{t.name} ({t.startTimeIST}–{t.endTimeIST})</option>)}
                <option value="">No shift (remove)</option>
              </select>
            </div>
            <div className="min-w-[12rem] flex-1"><label className={label} htmlFor="reason">Reason (audit log)</label><input id="reason" name="reason" className={input} required maxLength={300} /></div>
            <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" name="acceptWarnings" /> accept warnings</label>
          </ActionForm>
          <p className="mt-2 text-xs text-slate-500">Every change is checked by the rule engine (team shifts, fixed weekly timing, weekdays, 40h, leave, coverage) and recorded in the audit log.{published && " Published weeks: the agent is notified."}</p>
        </Card>
      )}

      {generated && (
        <>
          <RosterFiltersForm path={`/admin/roster/${ws}`} weekStart={ws} filters={filters} roster={roster} weekInPath />
          <RosterGrid roster={roster} weekStart={ws} filters={filters} isAdmin currentUserId="" />
        </>
      )}

      {published && (
        <Card title="Unpublish" className="mt-6">
          <ActionForm action={unpublishRosterAction} submitLabel="Unpublish week" submitClass={btn.danger} inline>
            <input type="hidden" name="weekStart" value={ws} />
            <div className="min-w-[16rem] flex-1"><label className={label} htmlFor="ureason">Reason</label><input id="ureason" name="reason" className={input} required /></div>
          </ActionForm>
          <p className="mt-2 text-xs text-slate-500">Hides the week from agents so it can be regenerated. Prefer small edits above for published weeks.</p>
        </Card>
      )}
    </>
  );
}
