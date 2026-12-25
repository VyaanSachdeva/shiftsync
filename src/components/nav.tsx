"use client";
/**
 * App navigation: sidebar on desktop, bottom tab bar + menu on phones.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { cx } from "./ui";

type Item = { href: string; label: string; icon: string };

const USER_ITEMS: Item[] = [
  { href: "/my-shifts", label: "My shifts", icon: "🗓️" },
  { href: "/roster", label: "Team roster", icon: "👥" },
  { href: "/swaps", label: "Swaps", icon: "🔁" },
  { href: "/leave", label: "Leave", icon: "🌴" },
  { href: "/attendance", label: "My attendance", icon: "⏱️" },
  { href: "/preferences", label: "Preferences", icon: "⭐" },
];

const ADMIN_ITEMS: Item[] = [
  { href: "/admin", label: "Dashboard", icon: "📊" },
  { href: "/admin/roster", label: "Rosters", icon: "🗓️" },
  { href: "/roster", label: "Team roster", icon: "👥" },
  { href: "/admin/swaps", label: "Swaps", icon: "🔁" },
  { href: "/admin/leave", label: "Leave", icon: "🌴" },
  { href: "/admin/attendance", label: "Attendance", icon: "⏱️" },
  { href: "/admin/reports", label: "Reports", icon: "📄" },
  { href: "/admin/users", label: "Users", icon: "🧑‍💼" },
  { href: "/admin/teams", label: "Teams & shifts", icon: "🧩" },
  { href: "/admin/audit", label: "Audit log", icon: "📝" },
  { href: "/admin/settings", label: "Settings", icon: "⚙️" },
];

function isActive(pathname: string, href: string) {
  if (href === "/admin") return pathname === "/admin";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function Nav({
  role,
  name,
  team,
  unread,
  logout,
}: {
  role: "USER" | "ADMIN";
  name: string;
  team: string | null;
  unread: number;
  logout: () => Promise<void>;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const items = role === "ADMIN" ? ADMIN_ITEMS : USER_ITEMS;
  const mobileTabs = role === "ADMIN" ? items.slice(0, 4) : items.slice(0, 4);

  const links = (onClick?: () => void) =>
    items.map((i) => (
      <Link
        key={i.href}
        href={i.href}
        onClick={onClick}
        className={cx(
          "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium",
          isActive(pathname, i.href) ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
        )}
      >
        <span aria-hidden>{i.icon}</span>
        {i.label}
      </Link>
    ));

  const bell = (
    <Link href="/notifications" className="relative rounded-lg p-2 text-slate-600 hover:bg-slate-100" aria-label={`Notifications (${unread} unread)`}>
      <span aria-hidden>🔔</span>
      {unread > 0 && (
        <span className="absolute -right-0.5 -top-0.5 min-w-[1.1rem] rounded-full bg-rose-600 px-1 text-center text-[10px] font-semibold leading-[1.1rem] text-white">
          {unread > 99 ? "99+" : unread}
        </span>
      )}
    </Link>
  );

  const profile = (
    <div className="border-t border-slate-200 pt-3">
      <div className="px-3 text-sm font-medium text-slate-800">{name}</div>
      <div className="px-3 text-xs text-slate-500">{role === "ADMIN" ? "Admin" : team ?? "Agent"}</div>
      <form action={logout} className="mt-2 px-3">
        <button className="text-sm font-medium text-rose-600 hover:underline" type="submit">Sign out</button>
      </form>
    </div>
  );

  return (
    <>
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-slate-200 bg-white px-3 py-4 lg:flex">
        <div className="mb-4 flex items-center justify-between px-3">
          <Link href="/" className="text-lg font-bold text-indigo-700">ShiftSync</Link>
          {bell}
        </div>
        <nav className="flex-1 space-y-0.5 overflow-y-auto">{links()}</nav>
        {profile}
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 bg-white/95 px-4 py-2 backdrop-blur lg:hidden">
        <Link href="/" className="text-lg font-bold text-indigo-700">ShiftSync</Link>
        <div className="flex items-center gap-1">
          {bell}
          <button className="rounded-lg p-2 text-slate-600 hover:bg-slate-100" onClick={() => setOpen(true)} aria-label="Open menu">☰</button>
        </div>
      </header>

      {/* Mobile drawer */}
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 right-0 flex w-72 flex-col bg-white p-4 shadow-xl">
            <button className="mb-3 self-end rounded-lg p-2 text-slate-500 hover:bg-slate-100" onClick={() => setOpen(false)} aria-label="Close menu">✕</button>
            <nav className="flex-1 space-y-0.5 overflow-y-auto">{links(() => setOpen(false))}</nav>
            {profile}
          </div>
        </div>
      )}

      {/* Mobile bottom tabs */}
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-slate-200 bg-white lg:hidden" aria-label="Quick navigation">
        {mobileTabs.map((i) => (
          <Link key={i.href} href={i.href} className={cx("flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium", isActive(pathname, i.href) ? "text-indigo-700" : "text-slate-500")}>
            <span aria-hidden className="text-lg leading-none">{i.icon}</span>
            {i.label}
          </Link>
        ))}
      </nav>
    </>
  );
}
