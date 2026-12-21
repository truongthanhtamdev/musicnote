import { NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { listTeachers } from "@/lib/queries";
import { MANAGE_ROLES } from "@/lib/types";
import { todayISO, foldVietnamese } from "@/lib/format";
import { teacherClassesXlsx } from "@/lib/class-excel";

/** Tải Excel lớp của một giáo viên (?id=) hoặc mọi giáo viên đang dạy (mỗi người một sheet). */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session || !MANAGE_ROLES.includes(session.role)) return new Response("Forbidden", { status: 403 });
  const id = Number(new URL(req.url).searchParams.get("id") || 0);
  const teachers = listTeachers(false);
  const ids = id ? teachers.filter((t) => t.id === id).map((t) => t.id) : teachers.map((t) => t.id);
  if (!ids.length) return new Response("Không tìm thấy giáo viên", { status: 404 });
  const name = id
    ? foldVietnamese(teachers.find((t) => t.id === id)!.name).replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "")
    : "tat-ca-giao-vien";
  return new Response(new Uint8Array(await teacherClassesXlsx(ids)), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="lop-${name}-${todayISO()}.xlsx"`,
    },
  });
}
