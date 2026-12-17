import { NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { MANAGE_ROLES } from "@/lib/types";
import { payrollDetailXlsx } from "@/lib/payroll-detail";

/** Bảng chấm công Excel: sheet Tổng hợp + mỗi giáo viên một sheet, tô màu buổi điểm danh sai quy định. */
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
  // Trang Điểm danh lọc theo một giáo viên thì chỉ xuất sheet của giáo viên đó.
  const teacherId = Number(searchParams.get("teacherId")) || undefined;
  const buf = await payrollDetailXlsx(from, to, teacherId);
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="cham-cong_${from}_${to}.xlsx"`,
    },
  });
}
