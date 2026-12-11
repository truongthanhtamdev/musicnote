import { NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { buildReconcileCsv } from "@/lib/doi-chieu";
import { firstDayOfMonth, lastDayOfMonth } from "@/lib/format";

/** File đối chiếu điểm danh của chính giáo viên đang đăng nhập. */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session || session.role !== "teacher") return new Response("Forbidden", { status: 403 });
  const sp = new URL(req.url).searchParams;
  const from = sp.get("from") || firstDayOfMonth();
  const to = sp.get("to") || lastDayOfMonth();
  return new Response(buildReconcileCsv(from, to, session.userId), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="doi_chieu_cong_${from}_${to}.csv"`,
    },
  });
}
