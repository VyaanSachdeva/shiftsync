/**
 * Data Access Layer for authentication/authorisation.
 *
 * Every page, Server Action and Route Handler calls requireUser() or
 * requireAdmin(). The role is re-read from the database on every request,
 * so a deactivated user or a changed role takes effect immediately even if
 * their JWT has not expired yet.
 */
import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import bcrypt from "bcryptjs";
import { prisma } from "../db";
import { SESSION_COOKIE, sessionHours, signSession, verifySession } from "./jwt";

export type CurrentUser = {
  id: string;
  name: string;
  email: string;
  role: "USER" | "ADMIN";
  teamId: string | null;
  teamName: "VOUCHERS" | "TICKETING" | null;
  teamDisplayName: string | null;
};

/** Current user or null (memoised per request). */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const session = await verifySession(token);
  if (!session) return null;
  const user = await prisma.user.findUnique({ where: { id: session.sub }, include: { team: true } });
  if (!user || !user.active) return null;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    teamId: user.teamId,
    teamName: user.team?.name ?? null,
    teamDisplayName: user.team?.displayName ?? null,
  };
});

export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

export async function requireAdmin(): Promise<CurrentUser> {
  const user = await requireUser();
  if (user.role !== "ADMIN") redirect("/my-shifts");
  return user;
}

/** For Route Handlers: returns the user or null instead of redirecting. */
export async function userForApi(role?: "ADMIN"): Promise<CurrentUser | null> {
  const user = await getCurrentUser();
  if (!user) return null;
  if (role === "ADMIN" && user.role !== "ADMIN") return null;
  return user;
}

// A real hash of a random string, compared against when the email is unknown
// so response time doesn't reveal which emails exist.
let dummyHash: string | null = null;

export async function authenticate(email: string, password: string) {
  const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
  dummyHash ??= await bcrypt.hash("not-a-real-password", 10);
  const ok = await bcrypt.compare(password, user?.passwordHash ?? dummyHash);
  if (!user || !ok || !user.active) return null;
  return user;
}

export async function startSession(user: { id: string; role: "USER" | "ADMIN"; name: string }) {
  const token = await signSession({ sub: user.id, role: user.role, name: user.name });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: sessionHours() * 3600,
  });
}

export async function endSession() {
  (await cookies()).delete(SESSION_COOKIE);
}

export const hashPassword = (password: string) => bcrypt.hash(password, 10);
