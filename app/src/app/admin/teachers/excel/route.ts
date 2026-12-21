import { NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { listTeachers } from "@/lib/queries";
import { MANAGE_ROLES } from "@/lib/types";
import { todayISO, foldVietnamese } from "@/lib/format";
import { teacherClassesXlsx } from "@/lib/class-excel";

const text = (body: string, status: number) =>
  new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });

/** Tải Excel lớp của một giáo viên (?id=), vài giáo viên (?ids=1,2) hoặc mọi giáo viên đang dạy (mỗi người một sheet). */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session || !MANAGE_ROLES.includes(session.role)) return text("Không có quyền", 403);
  const sp = new URL(req.url).searchParams;
  const id = Number(sp.get("id") || 0);
  // ?ids=1,2,3 — các giáo viên quản lý tick chọn ở trang Giáo viên.
  const picked = new Set((sp.get("ids") || "").split(",").map(Number).filter(Boolean));
  // Mở từ trang riêng của giáo viên thì xuất được cả giáo viên đã tạm nghỉ.
  const teachers = id || picked.size ? listTeachers(true) : listTeachers(false);
  const ids = id
    ? teachers.filter((t) => t.id === id).map((t) => t.id)
    : picked.size
      ? teachers.filter((t) => picked.has(t.id)).map((t) => t.id)
      : teachers.map((t) => t.id);
  if (!ids.length) return text("Không tìm thấy giáo viên", 404);
  const name = id
    ? foldVietnamese(teachers.find((t) => t.id === id)!.name).replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "giao-vien"
    : picked.size
      ? `${ids.length}-giao-vien`
      : "tat-ca-giao-vien";
  try {
    const buf = await teacherClassesXlsx(ids);
    return new Response(new Uint8Array(buf), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="lop-${name}-${todayISO()}.xlsx"`,
        "Content-Length": String(buf.length),
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    // Hiện rõ lỗi trên màn hình để chụp gửi lại, thay vì trang trắng.
    console.error("[excel lớp giáo viên]", e);
    return text(`Chưa tạo được file Excel: ${e instanceof Error ? `${e.message}\n${e.stack ?? ""}` : String(e)}`, 500);
  }
}
