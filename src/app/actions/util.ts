/**
 * Helpers for Server Actions: form parsing with zod, result shaping and
 * cache revalidation. (Not a "use server" file: plain utilities.)
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { fail, type ActionResult } from "@/server/services/core";

export function parseForm<T extends z.ZodType>(schema: T, formData: FormData): { data: z.infer<T> } | { error: ActionResult } {
  const raw: Record<string, unknown> = {};
  for (const [k, v] of formData.entries()) {
    if (typeof v === "string") raw[k] = v;
  }
  const res = schema.safeParse(raw);
  if (!res.success) {
    const first = res.error.issues[0];
    const field = first?.path.join(".");
    return { error: fail(field ? `${field}: ${first.message}` : first?.message ?? "Invalid input.") };
  }
  return { data: res.data };
}

/** Re-render every page after a mutation (all pages are dynamic). */
export function refreshAll() {
  revalidatePath("/", "layout");
}

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date");
export const checkbox = z.string().optional().transform((v) => v === "on" || v === "true");
