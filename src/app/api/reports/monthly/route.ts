/** FR11: monthly payroll export as .xlsx (admins only). */
import { userForApi } from "@/server/auth/dal";
import { audit } from "@/server/services/core";
import { monthlyWorkbook } from "@/server/services/reports";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const admin = await userForApi("ADMIN");
  if (!admin) return Response.json({ error: "Forbidden" }, { status: 403 });
  const month = new URL(req.url).searchParams.get("month") ?? "";
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return Response.json({ error: "Use ?month=YYYY-MM" }, { status: 400 });
  const buf = await monthlyWorkbook(month);
  await audit({ actorId: admin.id, action: "REPORT_EXPORT", entity: "Report", entityId: month, change: { month, bytes: buf.length } });
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="shiftsync-${month}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
