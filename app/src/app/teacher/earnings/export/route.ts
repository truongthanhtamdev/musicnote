import { NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { payrollDetailXlsx } from "@/lib/payroll-detail";

/** Giáo viên tự xuất bảng chấm công (Excel) của mình: từng học viên, các buổi theo cột ngang. */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session || session.role !== "teacher") return new Response("Forbidden", { status: 403 });
  const { searchParams } = new URL(req.url);
  const from = searchParams.get("from") || "";
  const to = searchParams.get("to") || "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    return new Response("Thiếu khoảng ngày", { status: 400 });
  }
  const buf = await payrollDetailXlsx(from, to, session.userId);
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="cham-cong_${from}_${to}.xlsx"`,
    },
  });
}
