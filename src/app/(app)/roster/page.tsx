import type { Metadata } from "next";
import { RosterFiltersForm, RosterGrid } from "@/components/roster-grid";
import { PageHeader } from "@/components/ui";
import { requireUser } from "@/server/auth/dal";
import { str, weekParam, weekRoster } from "@/server/queries";
import { isValidISODate, weekDates } from "@/lib/domain/time";

export const metadata: Metadata = { title: "Team roster" };

/** FR2: full weekly roster, visible to every user; only admins edit (on the Rosters page). */
export default async function RosterPage({ searchParams }: PageProps<"/roster">) {
  const user = await requireUser();
  const sp = await searchParams;
  const weekStart = weekParam(sp.week);
  const day = str(sp.day);
  const filters = { team: str(sp.team), day: isValidISODate(day) && weekDates(weekStart).includes(day) ? day : "", shift: str(sp.shift) };
  const roster = await weekRoster(weekStart, user.role === "ADMIN");
  return (
    <>
      <PageHeader
        title="Team roster"
        subtitle={roster.week?.status === "DRAFT" ? "Draft — only admins can see this week until it is published." : "Shift times are fixed in IST. Tap a day to see UK and Spanish equivalents."}
      />
      <RosterFiltersForm path="/roster" weekStart={weekStart} filters={filters} roster={roster} />
      <RosterGrid roster={roster} weekStart={weekStart} filters={filters} isAdmin={user.role === "ADMIN"} currentUserId={user.id} />
    </>
  );
}
