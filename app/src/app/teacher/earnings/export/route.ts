import { NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { payrollDetailCsv } from "@/lib/payroll-detail";

/** Giáo viên tự xuất bảng chấm công của mình: từng học viên, các buổi theo cột ngang. */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session || session.role !== "teacher") return new Response("Forbidden", { status: 403 });
  const { searchParams } = new URL(req.url);
  const from = searchParams.get("from") || "";
  const to = searchParams.get("to") || "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    return new Response("Thiếu khoảng ngày", { status: 400 });
  }
  return new Response(payrollDetailCsv(from, to, session.userId), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="cham-cong_${from}_${to}.csv"`,
    },
  });
}
