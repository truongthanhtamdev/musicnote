import { db } from "./db";
import { isTeacherAvailable, listPlannedSessions, teacherSpeaksLanguage, teacherTeachesSubject } from "./queries";
import { addDays, nextOccurrence, toISODate, todayISO } from "./format";
import { formatClassSchedule, personKey, type ClassRow, type UserRow } from "./types";
import { comparePriority, type TeacherScore } from "./teacher-score";

export interface WaitingCustomer {
  ids: number[];
  name: string;
  guardian: string | null;
  subject: string;
  language: string;
  schedule: string[];
  firstDate: string | null;
  slots: Pick<ClassRow, "id" | "day_of_week" | "start_time" | "duration_minutes" | "schedule_type">[];
}

/**
 * Khách đang chờ xếp giáo viên (lớp đang học / học thử chưa có giáo viên hoặc
 * giáo viên đã nghỉ), gộp các buổi trong tuần của cùng khách. `coordinatorId`
 * để giáo vụ chỉ thấy lớp do chính mình tạo.
 */
export function waitingCustomers(coordinatorId?: number): WaitingCustomer[] {
  const rows = db
    .prepare(
      `SELECT c.* FROM classes c LEFT JOIN users u ON u.id = c.teacher_id
        WHERE c.status = 'active' AND c.deleted_at IS NULL
          AND (c.teacher_id IS NULL OR u.id IS NULL OR u.active = 0 OR u.role <> 'teacher')
          ${coordinatorId ? "AND c.coordinator_id = ?" : ""}
        ORDER BY c.created_at`
    )
    .all(...(coordinatorId ? [coordinatorId] : [])) as ClassRow[];
  const today = todayISO();
  const until = toISODate(addDays(new Date(`${today}T00:00:00`), 60));
  const groups = new Map<string, WaitingCustomer>();
  for (const c of rows) {
    const key = c.package_id ? `p${c.package_id}` : `${personKey(c)}|${c.subject}`;
    const first =
      c.schedule_type === "flexible"
        ? (listPlannedSessions(c.id, today, until)[0]?.session_date ?? null)
        : c.start_date && c.start_date > today
          ? c.start_date
          : toISODate(nextOccurrence(c.day_of_week));
    const g =
      groups.get(key) ??
      ({
        ids: [],
        name: c.student_name,
        guardian: c.guardian_name,
        subject: c.subject,
        language: c.language,
        schedule: [],
        firstDate: null,
        slots: [],
      } as WaitingCustomer);
    g.ids.push(c.id);
    g.schedule.push(c.schedule_type === "flexible" ? "Lịch linh động" : formatClassSchedule({ ...c, start_date: null }));
    g.slots.push(c);
    if (first && (!g.firstDate || first < g.firstDate)) g.firstDate = first;
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) =>
    a.firstDate && b.firstDate ? a.firstDate.localeCompare(b.firstDate) : a.firstDate ? -1 : 1
  );
}

export interface RankedTeacher {
  id: number;
  name: string;
  phone: string | null;
  zalo: string | null;
  available: boolean;
  teachesSubject: boolean;
  speaksLanguage: boolean;
  fits: boolean;
}

/** Giáo viên cho một khách, đề xuất từ trên xuống: hợp lớp trước, rồi theo điểm ưu tiên. */
export function rankTeachersFor(
  w: WaitingCustomer,
  teachers: UserRow[],
  scores: Map<number, TeacherScore>
): RankedTeacher[] {
  return teachers
    .map((t) => {
      const available = w.slots.every(
        (s) =>
          s.schedule_type === "flexible" ||
          isTeacherAvailable(t.id, s.day_of_week, s.start_time, s.duration_minutes, s.id)
      );
      const teachesSubject = teacherTeachesSubject(t, w.subject);
      const speaksLanguage = teacherSpeaksLanguage(t, w.language);
      return {
        id: t.id,
        name: t.name,
        phone: t.phone,
        zalo: t.zalo_group_url ?? null,
        available,
        teachesSubject,
        speaksLanguage,
        fits: available && teachesSubject && speaksLanguage,
      };
    })
    .sort(
      (a, b) =>
        Number(b.fits) - Number(a.fits) ||
        Number(b.teachesSubject && b.speaksLanguage) - Number(a.teachesSubject && a.speaksLanguage) ||
        comparePriority(scores.get(a.id), scores.get(b.id)) ||
        Number(b.available) - Number(a.available)
    );
}
