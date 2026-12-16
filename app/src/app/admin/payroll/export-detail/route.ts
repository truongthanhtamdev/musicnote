import { NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { MANAGE_ROLES } from "@/lib/types";
import { payrollDetailCsv } from "@/lib/payroll-detail";

/** Bảng chấm công chi tiết: theo giáo viên → từng học viên → các buổi theo cột ngang. */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session || !MANAGE_ROLES.includes(session.role)) {
    return new Response("Forbidden", { status: 403 });
  }
  const { searchParams } = new URL(req.url);
  const from = searchParams.get("from") || "";
  const to = searchParams.get("to") || "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    return new Response("Thiếu khoảng ngày", { status: 400 });
  }
  return new Response(payrollDetailCsv(from, to), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="cham-cong-chi-tiet_${from}_${to}.csv"`,
    },
  });
}
