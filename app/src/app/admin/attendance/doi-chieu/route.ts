import { NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { ADMIN_AREA_ROLES, MANAGE_ROLES } from "@/lib/types";
import { buildReconcileCsv } from "@/lib/doi-chieu";
import { firstDayOfMonth, lastDayOfMonth } from "@/lib/format";

/**
 * File đối chiếu điểm danh: mọi giáo viên hoặc một giáo viên. Giáo vụ tải được
 * để soát buổi với giáo viên và nhóm Messenger, nhưng không có cột tiền công.
 */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session || !ADMIN_AREA_ROLES.includes(session.role)) return new Response("Forbidden", { status: 403 });
  const withMoney = MANAGE_ROLES.includes(session.role);
  const sp = new URL(req.url).searchParams;
  const from = sp.get("from") || firstDayOfMonth();
  const to = sp.get("to") || lastDayOfMonth();
  const teacherId = Number(sp.get("teacherId")) || undefined;
  return new Response(buildReconcileCsv(from, to, teacherId, withMoney), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="doi_chieu_diem_danh_${from}_${to}.csv"`,
    },
  });
}
