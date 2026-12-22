import { NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { MANAGE_ROLES } from "@/lib/types";
import { attendanceXlsx } from "@/lib/attendance-excel";
import { sessionPoolClassIds } from "@/lib/queries";

const text = (body: string, status: number) =>
  new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });

/** Tải Excel sổ điểm danh (cùng bộ lọc như trang Điểm danh) để sửa rồi tải lên lại. */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session || !MANAGE_ROLES.includes(session.role)) return text("Không có quyền", 403);
  const sp = new URL(req.url).searchParams;
  const date = (v: string | null) => (/^\d{4}-\d{2}-\d{2}$/.test(v ?? "") ? v! : "");
  const from = date(sp.get("from"));
  const to = date(sp.get("to"));
  const teacherId = Number(sp.get("teacherId") || 0) || undefined;
  try {
    const classId = Number(sp.get("classId") || 0);
    const classIds = classId ? sessionPoolClassIds(classId) : undefined;
    const buf = await attendanceXlsx({ from, to, teacherId, status: sp.get("status"), classIds });
    return new Response(new Uint8Array(buf), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="diem-danh-${from || "dau"}-${to || "nay"}.xlsx"`,
        "Content-Length": String(buf.length),
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    console.error("[excel điểm danh]", e);
    return text(`Chưa tạo được file Excel: ${e instanceof Error ? e.message : String(e)}`, 500);
  }
}
