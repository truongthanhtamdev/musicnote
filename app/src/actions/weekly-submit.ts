"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { assertSession } from "@/lib/guard";
import { notifyUser } from "@/lib/queries";
import { buildWeeklyReport, weekStart, type SubmissionItem } from "@/lib/weekly-report";

export type SubmitState = { error?: string; success?: boolean };

/**
 * Giáo vụ nộp báo cáo tuần: tình hình từng khách chưa chốt (ghi chú + ngày hẹn
 * liên hệ lại) và kết quả / khó khăn / kế hoạch. Nộp xong báo ngay cho quản lý.
 */
export async function submitWeeklyReportAction(_prev: SubmitState, formData: FormData): Promise<SubmitState> {
  const session = await assertSession();
  const monday = weekStart(String(formData.get("week") || ""));
  const clip = (k: string, n = 2000) => String(formData.get(k) || "").trim().slice(0, n) || null;
  const summary = clip("summary");
  const problems = clip("problems");
  const plan = clip("plan");

  // Chỉ nhận ghi chú cho khách của chính người nộp.
  const mine = new Map(
    (buildWeeklyReport(monday, session.userId).staff[0]?.pending ?? []).map((p) => [p.classId, p.name])
  );
  const items: SubmissionItem[] = [];
  for (const [key, value] of formData.entries()) {
    const m = /^note_(\d+)$/.exec(key);
    if (!m) continue;
    const classId = Number(m[1]);
    if (!mine.has(classId)) continue;
    const note = String(value).trim().slice(0, 500);
    const next = String(formData.get(`next_${classId}`) || "").trim();
    if (!note && !next) continue;
    items.push({ classId, name: mine.get(classId)!, note, next: /^\d{4}-\d{2}-\d{2}$/.test(next) ? next : null });
  }
  if (!summary && !problems && !plan && !items.length) return { error: "Điền ít nhất một mục trước khi nộp nhé" };

  db.prepare(
    `INSERT INTO weekly_submissions (staff_id, week_start, summary, problems, plan, items, submitted_at)
     VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(staff_id, week_start) DO UPDATE SET summary = excluded.summary, problems = excluded.problems,
       plan = excluded.plan, items = excluded.items, submitted_at = excluded.submitted_at`
  ).run(session.userId, monday, summary, problems, plan, JSON.stringify(items));

  const label = `${monday.slice(8, 10)}/${monday.slice(5, 7)}`;
  const managers = db
    .prepare("SELECT id FROM users WHERE active = 1 AND role IN ('admin', 'manager') AND id != ?")
    .all(session.userId) as { id: number }[];
  const text = [
    `📝 ${session.name} đã nộp báo cáo tuần ${label}.`,
    summary && `• Kết quả: ${summary}`,
    problems && `• Khó khăn: ${problems}`,
    plan && `• Kế hoạch: ${plan}`,
    items.length ? `• Ghi chú ${items.length} khách chưa chốt.` : "",
    "Xem ở Báo cáo tuần.",
  ]
    .filter(Boolean)
    .join("\n");
  for (const m of managers) notifyUser(m.id, text);
  revalidatePath("/admin/bao-cao-tuan");
  return { success: true };
}
