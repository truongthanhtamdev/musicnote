import { db } from "@/lib/db";
import { listClasses, listTeachers } from "@/lib/queries";
import { buildCustomerInfo, type CustomerInfo } from "@/lib/customer-info";
import { foldVietnamese, localFromSqlUtc, todayISO } from "@/lib/format";
import { DAY_LABELS, type ClassRow } from "@/lib/types";

export type SyncSP = { gv?: string; tt?: string; q?: string };

export type SyncRow = CustomerInfo & { classes: ClassRow[]; teacherName: string; lastChange: string | null };

/** Khách đang theo học (chưa kết thúc, chưa xoá) — mỗi khách một dòng như file trung tâm. */
export function listSyncRows(): SyncRow[] {
  const classes = listClasses().filter((c) => c.status !== "ended" && !c.deleted_at);
  const names = new Map(classes.map((c) => [c.teacher_id, c.teacher_name ?? ""]));
  // Lần giáo viên ghi gần nhất cho từng khách (nhật ký ghi "GV cập nhật thông tin <tên> (<môn>)…").
  const logs = db
    .prepare(
      `SELECT summary, created_at FROM audit_log
        WHERE role = 'teacher' AND area = 'lop_hoc' AND summary LIKE 'GV cập nhật thông tin %'
          AND created_at >= datetime('now', '-120 days')
        ORDER BY id DESC`
    )
    .all() as { summary: string; created_at: string }[];
  return buildCustomerInfo(classes).map((r) => {
    const name = (r.classes.find((c) => c.id === r.mainId) ?? r.classes[0]).student_name;
    const prefix = `GV cập nhật thông tin ${name} (${r.subject})`;
    const log = logs.find((l) => l.summary.startsWith(prefix));
    return {
      ...r,
      teacherName: names.get(r.teacherId) || "Chưa xếp GV",
      lastChange: log ? log.summary.slice(prefix.length).replace(/^:\s*/, "").replace(/^ — /, "") : null,
    };
  });
}

export function filterSyncRows(rows: SyncRow[], sp: SyncSP): SyncRow[] {
  const q = foldVietnamese((sp.q || "").toLowerCase().trim());
  const today = todayISO();
  return rows
    .filter((r) => !sp.gv || String(r.teacherId ?? "") === sp.gv)
    .filter((r) =>
      sp.tt === "done"
        ? !!r.checkedAt
        : sp.tt === "todo"
          ? !r.checkedAt
          : sp.tt === "lich"
            ? !!r.scheduleFixedAt
            : sp.tt === "today"
              ? r.checkedAt?.slice(0, 10) === today
              : true
    )
    .filter(
      (r) =>
        !q ||
        foldVietnamese(`${r.code ?? ""} ${r.customer} ${r.child ?? ""} ${r.teacherName}`.toLowerCase()).includes(q)
    )
    .sort(
      (a, b) =>
        (b.checkedAt ?? "").localeCompare(a.checkedAt ?? "") ||
        a.teacherName.localeCompare(b.teacherName, "vi") ||
        a.customer.localeCompare(b.customer, "vi")
    );
}

/** Tóm tắt theo giáo viên: rà được bao nhiêu khách, sửa lịch bao nhiêu, lần rà gần nhất. */
export function teacherProgress(rows: SyncRow[]) {
  const active = new Map(listTeachers(false).map((t) => [t.id, t.name]));
  const map = new Map<number, { id: number; name: string; total: number; done: number; lich: number; last: string | null }>();
  for (const r of rows) {
    if (r.teacherId == null || !active.has(r.teacherId)) continue;
    const t = map.get(r.teacherId) ?? { id: r.teacherId, name: active.get(r.teacherId)!, total: 0, done: 0, lich: 0, last: null };
    t.total++;
    if (r.checkedAt) t.done++;
    if (r.scheduleFixedAt) t.lich++;
    if (r.checkedAt && (!t.last || r.checkedAt > t.last)) t.last = r.checkedAt;
    map.set(r.teacherId, t);
  }
  return [...map.values()].sort((a, b) => a.done / a.total - b.done / b.total || a.name.localeCompare(b.name, "vi"));
}

/** Các việc giáo viên làm với khách gần đây: cập nhật, gộp lớp, đổi trạng thái, xoá / khôi phục khách. */
export function recentTeacherActions(limit = 40) {
  return (
    db
      .prepare(
        `SELECT user_name, summary, created_at FROM audit_log
          WHERE role = 'teacher' AND area = 'lop_hoc'
          ORDER BY id DESC LIMIT ?`
      )
      .all(limit) as { user_name: string; summary: string; created_at: string }[]
  ).map((a) => ({ ...a, at: localFromSqlUtc(a.created_at) }));
}

/** "18:30" → "18H30", "08:00" → "8H" — đúng kiểu ô GIO HOC trong file trung tâm. */
export function sheetTime(t: string): string {
  const [h, m] = t.split(":");
  return `${Number(h)}H${m === "00" ? "" : m}`;
}

export const scheduleText = (r: CustomerInfo) =>
  r.flexible ? "Linh động" : r.slots.map((s) => `${DAY_LABELS[s.day]} ${s.time}`).join(", ") || "Chưa có lịch";
