"use server";

import { assertRole } from "@/lib/guard";
import { MANAGE_ROLES } from "@/lib/types";
import { buildWeeklyReport, remindStaff } from "@/lib/weekly-report";
import { logAudit } from "@/lib/audit";

/** Quản lý bấm nhắc một giáo vụ: gửi danh sách khách chưa chốt (web + Telegram). */
export async function remindStaffAction(staffId: number, monday: string): Promise<{ error?: string; sent?: number }> {
  const session = await assertRole(MANAGE_ROLES);
  const s = buildWeeklyReport(monday, staffId).staff[0];
  if (!s) return { error: "Không tìm thấy giáo vụ" };
  remindStaff(s, `🔔 ${session.name} nhắc bạn chăm khách:`);
  logAudit(session, "tai_khoan", `Nhắc ${s.name} chăm ${s.pending.length} khách chưa chốt`);
  return { sent: s.pending.filter((p) => p.status !== "trial_upcoming").length };
}
