"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { authenticate, endSession, startSession } from "@/server/auth/dal";
import { fail, type ActionResult } from "@/server/services/core";
import { parseForm } from "./util";

const LoginSchema = z.object({
  email: z.string().trim().min(3, "Enter your email").max(200),
  password: z.string().min(1, "Enter your password").max(200),
  next: z.string().optional(),
});

export async function loginAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const parsed = parseForm(LoginSchema, formData);
  if ("error" in parsed) return parsed.error;
  const user = await authenticate(parsed.data.email, parsed.data.password);
  if (!user) return fail("Incorrect email or password.");
  await startSession(user);
  // Only allow same-site relative redirects.
  const next = parsed.data.next && parsed.data.next.startsWith("/") && !parsed.data.next.startsWith("//") ? parsed.data.next : null;
  redirect(next ?? (user.role === "ADMIN" ? "/admin" : "/my-shifts"));
}

export async function logoutAction() {
  await endSession();
  redirect("/login");
}
