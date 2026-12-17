import { NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { ADMIN_AREA_ROLES } from "@/lib/types";
import { sessionPoolClassIds } from "@/lib/queries";
import { studentSessionsXlsx } from "@/lib/student-sessions-export";
import { firstDayOfMonth, todayISO } from "@/lib/format";

/** Excel "Buổi học theo học viên" — theo bộ lọc của trang Điểm danh (giáo viên / học viên / khoảng ngày). */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session || !ADMIN_AREA_ROLES.includes(session.role)) return new Response("Forbidden", { status: 403 });
  const sp = new URL(req.url).searchParams;
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  const from = iso.test(sp.get("from") || "") ? sp.get("from")! : firstDayOfMonth();
  const to = iso.test(sp.get("to") || "") ? sp.get("to")! : todayISO();
  const teacherId = Number(sp.get("teacherId")) || undefined;
  const classId = Number(sp.get("classId")) || undefined;
  const classIds = classId ? sessionPoolClassIds(classId) : undefined;
  const buf = await studentSessionsXlsx({ from, to, teacherId, classIds });
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="buoi-hoc-hoc-vien_${from}_${to}.xlsx"`,
    },
  });
}
