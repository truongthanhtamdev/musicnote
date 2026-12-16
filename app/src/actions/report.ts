"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ADMIN_AREA_ROLES } from "@/lib/types";
import { ensureReportToken, getReport, saveReportSummary } from "@/lib/report";

/** Giáo viên của lớp hoặc người trong khu quản trị mới lấy / sửa được link nhận xét. */
async function canUseClass(classId: number): Promise<{ userId: number } | null> {
  const s = await getSession();
  if (!s) return null;
  if (ADMIN_AREA_ROLES.includes(s.role)) return { userId: s.userId };
  if (s.role !== "teacher") return null;
  const own = db
    .prepare(
      `SELECT 1 FROM classes WHERE id = ? AND (teacher_id = ? OR EXISTS
         (SELECT 1 FROM attendance a WHERE a.class_id = classes.id AND a.teacher_id = ?))`
    )
    .get(classId, s.userId, s.userId);
  return own ? { userId: s.userId } : null;
}

/** Trả về đường dẫn (không gồm tên miền) trang nhận xét của khách chứa lớp này. */
export async function getReportLinkAction(classId: number): Promise<{ path?: string; error?: string }> {
  if (!(await canUseClass(classId))) return { error: "Bạn không phụ trách lớp này" };
  const token = ensureReportToken(classId);
  return token ? { path: `/nhan-xet/${token}` } : { error: "Không tìm thấy lớp" };
}

/** Giáo viên viết / sửa nhận xét tổng kết tháng (hiện ở cuối trang phụ huynh xem). */
export async function saveReportSummaryAction(
  token: string,
  month: string,
  text: string
): Promise<{ ok?: boolean; error?: string }> {
  if (!/^\d{4}-\d{2}$/.test(month)) return { error: "Tháng không hợp lệ" };
  const r = getReport(token, month);
  if (!r) return { error: "Không tìm thấy" };
  const who = await canUseClass(r.classIds[0]);
  const s = await getSession();
  const allowed = who && (s?.role !== "teacher" || r.teacherIds.includes(who.userId));
  if (!allowed) return { error: "Bạn không có quyền sửa nhận xét này" };
  saveReportSummary(token, month, text, who!.userId);
  revalidatePath(`/nhan-xet/${token}`);
  return { ok: true };
}
