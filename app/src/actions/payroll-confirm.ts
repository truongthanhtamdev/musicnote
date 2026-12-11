"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { assertRole } from "@/lib/guard";
import { notifyUser } from "@/lib/queries";

export type ConfirmState = { error?: string; success?: boolean };

/**
 * Giáo viên đối chiếu công tháng: "Công đúng" hoặc "Báo sai" kèm ghi chú
 * (buổi nào thiếu / thừa). Quản lý và giáo vụ nhận thông báo để soát lại.
 */
export async function confirmPayrollAction(_prev: ConfirmState, formData: FormData): Promise<ConfirmState> {
  const session = await assertRole(["teacher"]);
  const period = String(formData.get("period") || "");
  const status = String(formData.get("status") || "");
  const note = String(formData.get("note") || "").trim().slice(0, 1000);
  if (!/^\d{4}-\d{2}$/.test(period) || !["ok", "issue"].includes(status)) return { error: "Dữ liệu không hợp lệ" };
  if (status === "issue" && !note) return { error: "Ghi rõ buổi nào bị thiếu / thừa / sai để giáo vụ soát lại" };

  db.prepare("INSERT INTO payroll_confirmations (teacher_id, period, status, note) VALUES (?, ?, ?, ?)").run(
    session.userId,
    period,
    status,
    note || null
  );
  const label = `${period.slice(5, 7)}/${period.slice(0, 4)}`;
  const staff = db
    .prepare("SELECT id FROM users WHERE active = 1 AND role IN ('admin', 'manager', 'coordinator')")
    .all() as { id: number }[];
  for (const u of staff) {
    notifyUser(
      u.id,
      status === "ok"
        ? `${session.name} đã xác nhận công tháng ${label} đúng.`
        : `${session.name} báo sai công tháng ${label}: ${note}`
    );
  }
  revalidatePath("/teacher/earnings");
  revalidatePath("/admin/doi-chieu");
  return { success: true };
}
