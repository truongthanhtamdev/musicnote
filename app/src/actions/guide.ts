"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { assertRole } from "@/lib/guard";
import { MANAGE_ROLES } from "@/lib/types";
import { notifyUser, setSetting } from "@/lib/queries";
import { DEFAULT_GUIDE, GUIDE_BY_KEY, GUIDE_KEY } from "@/lib/guide";
import { logAudit } from "@/lib/audit";

/** Quản lý lưu Hướng dẫn & quy định; tuỳ chọn báo cho mọi giáo viên đang dạy (web + Telegram). */
export async function saveGuideAction(
  content: string,
  notify: boolean,
  changeNote: string
): Promise<{ error?: string; notified?: number }> {
  const session = await assertRole(MANAGE_ROLES);
  const text = content.replace(/\r/g, "").slice(0, 50_000);
  if (!text.trim()) return { error: "Nội dung đang trống" };
  // Trùng bản gốc thì xoá bản lưu để sau này bản gốc trong code cập nhật vẫn áp dụng.
  setSetting(GUIDE_KEY, text.trim() === DEFAULT_GUIDE.trim() ? "" : text);
  setSetting(GUIDE_BY_KEY, session.name);
  let notified = 0;
  if (notify) {
    const note = changeNote.trim().slice(0, 200);
    const teachers = db.prepare("SELECT id FROM users WHERE role = 'teacher' AND active = 1 AND archived_at IS NULL").all() as {
      id: number;
    }[];
    for (const t of teachers) {
      notifyUser(t.id, `📘 Hướng dẫn & quy định vừa được cập nhật${note ? `: ${note}` : ""}. Thầy cô vào mục "Hướng dẫn điểm danh & quy định" (menu ☰) để đọc lại nhé.`);
      notified++;
    }
  }
  logAudit(session, "he_thong", `Cập nhật Hướng dẫn & quy định giáo viên${notify ? ` (báo ${notified} GV)` : ""}`);
  revalidatePath("/admin/huong-dan");
  revalidatePath("/teacher/huong-dan");
  return { notified };
}
