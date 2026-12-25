import { Nav } from "@/components/nav";
import { Toaster } from "@/components/toaster";
import { logoutAction } from "@/app/actions/auth";
import { requireUser } from "@/server/auth/dal";
import { prisma } from "@/server/db";

/** Authenticated shell: every page below requires a signed-in user. */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const unread = await prisma.notification.count({ where: { userId: user.id, readAt: null } });
  return (
    <div className="min-h-screen">
      <Nav role={user.role} name={user.name} team={user.teamDisplayName} unread={unread} logout={logoutAction} />
      <div className="lg:pl-60">
        <main className="mx-auto max-w-7xl px-4 pb-24 pt-6 lg:px-8 lg:pb-10">{children}</main>
      </div>
      <Toaster />
    </div>
  );
}
