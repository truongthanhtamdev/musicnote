"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { assertSession, canEditClass } from "@/lib/guard";
import { getClass } from "@/lib/queries";
import { CARE_KIND_LABEL, CARE_RESULTS, type CareKind } from "@/lib/care";

export type CareState = { error?: string; success?: boolean };

/**
 * Người đặt hẹn ghi lại một lần chăm khách (hỏi thăm / nhắc gia hạn). Chỉ
 * khách do chính mình đặt hẹn, hoặc người được sửa lớp đó.
 */
export async function logCareAction(_prev: CareState, formData: FormData): Promise<CareState> {
  const session = await assertSession();
  const classId = Number(formData.get("class_id"));
  const kind = String(formData.get("kind") || "") as CareKind;
  const result = String(formData.get("result") || "").trim();
  const note = String(formData.get("note") || "").trim().slice(0, 500);
  // Số buổi khách đã học lúc ghi — trang tự điền, chỉ dùng để tính lần hỏi thăm tới.
  const sessionNo = Math.max(0, Math.min(1000, Math.floor(Number(formData.get("session_no")) || 0)));

  if (!classId || !(kind in CARE_KIND_LABEL)) return { error: "Dữ liệu không hợp lệ" };
  if (!result && !note) return { error: "Chọn kết quả hoặc ghi vài chữ khách nói gì nhé" };
  if (result && !CARE_RESULTS[kind].includes(result)) return { error: "Kết quả không hợp lệ" };

  const cls = getClass(classId);
  if (!cls) return { error: "Không tìm thấy lớp" };
  if (cls.coordinator_id !== session.userId && !canEditClass(session, classId)) {
    return { error: "Bạn chỉ ghi chăm sóc cho khách do chính mình đặt hẹn" };
  }

  db.prepare(
    "INSERT INTO care_logs (class_id, staff_id, kind, result, note, session_no) VALUES (?, ?, ?, ?, ?, ?)"
  ).run(classId, session.userId, kind, result || null, note || null, sessionNo);

  revalidatePath("/admin/lop-cua-toi");
  revalidatePath("/admin/thi-dua");
  return { success: true };
}
