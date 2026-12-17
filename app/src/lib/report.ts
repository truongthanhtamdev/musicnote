import crypto from "node:crypto";
import { db } from "./db";
import { getPackageProgressForClasses, sessionNumberMap } from "./queries";
import { personKey, type ClassRow } from "./types";

/**
 * "Nhận xét các buổi học" — lịch sử điểm danh của một khách, xem theo tháng,
 * gửi link cho phụ huynh (không cần đăng nhập). Mỗi khách (cùng người, cùng
 * môn — gộp các buổi trong tuần) có một mã riêng `classes.report_token`.
 */

/** Các dòng lớp của cùng khách, cùng môn với lớp `cls` (kể cả buổi khác trong tuần). */
function groupOf(cls: ClassRow): ClassRow[] {
  const key = personKey(cls);
  return (db.prepare("SELECT * FROM classes WHERE subject = ?").all(cls.subject) as ClassRow[]).filter(
    (c) => personKey(c) === key
  );
}

/** Lấy (hoặc tạo) mã link của khách chứa lớp này; mọi dòng lớp của khách dùng chung một mã. */
export function ensureReportToken(classId: number): string | null {
  const cls = db.prepare("SELECT * FROM classes WHERE id = ?").get(classId) as ClassRow | undefined;
  if (!cls) return null;
  const group = groupOf(cls);
  const existing = group.map((c) => (c as ClassRow & { report_token?: string | null }).report_token).find(Boolean);
  const token = existing || crypto.randomBytes(12).toString("base64url");
  const set = db.prepare("UPDATE classes SET report_token = ? WHERE id = ? AND (report_token IS NULL OR report_token = '')");
  for (const c of group) set.run(token, c.id);
  return token;
}

export interface ReportRow {
  id: number;
  date: string;
  /** "Buổi 5", "Học thử" hoặc null khi buổi không tính (OFF có báo). */
  session: string | null;
  lesson: string | null;
  comment: string | null;
  /** Bài tập về nhà. */
  homework: string | null;
  /** Ghi chú tự sinh từ trạng thái điểm danh. */
  tag: string | null;
  tone: "ok" | "trial" | "off" | "warn";
  teacher: string | null;
}

export interface Report {
  token: string;
  studentName: string;
  guardianName: string | null;
  subject: string;
  teachers: string[];
  month: string;
  months: string[];
  rows: ReportRow[];
  taught: number;
  offs: number;
  pkg: { used: number; total: number; remaining: number } | null;
  summary: string | null;
  /** Lớp chính (để kiểm tra quyền sửa tổng kết). */
  classIds: number[];
  teacherIds: number[];
  /** Link chấm sao của buổi đã dạy gần nhất trong tháng. */
  ratingToken: string | null;
  /** Toàn bộ lịch sử (mọi tháng), cũ trước — để xuất Google Sheets / Excel. */
  history: ReportRow[];
}

const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

export function getReport(token: string, monthParam?: string): Report | null {
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(token)) return null;
  const classes = db.prepare("SELECT * FROM classes WHERE report_token = ?").all(token) as ClassRow[];
  if (!classes.length) return null;
  const ids = classes.map((c) => c.id);
  const ph = ids.map(() => "?").join(",");

  const all = db
    .prepare(
      `SELECT a.id, a.class_id, a.session_date, a.status, a.is_trial, a.counts_as_used, a.lesson_content,
              a.student_comment, a.homework, a.rescheduled_to_date, a.rating_token, a.teacher_id, u.name AS teacher_name
         FROM attendance a LEFT JOIN users u ON u.id = a.teacher_id
        WHERE a.class_id IN (${ph}) ORDER BY a.session_date ASC, a.id ASC`
    )
    .all(...ids) as {
    id: number;
    class_id: number;
    session_date: string;
    status: string;
    is_trial: number;
    counts_as_used: number;
    lesson_content: string | null;
    student_comment: string | null;
    homework: string | null;
    rescheduled_to_date: string | null;
    rating_token: string | null;
    teacher_id: number;
    teacher_name: string | null;
  }[];

  const months = [...new Set(all.map((a) => a.session_date.slice(0, 7)))].sort().reverse();
  const month =
    monthParam && /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : (months[0] ?? new Date().toISOString().slice(0, 7));
  const numbers = sessionNumberMap(ids);
  const inMonth = all.filter((a) => a.session_date.startsWith(month));

  const toRow = (a: (typeof all)[number]): ReportRow => {
    const n = numbers.get(a.id);
    let tag: string | null = null;
    let tone: ReportRow["tone"] = "ok";
    let session: string | null = n ? `Buổi ${n}` : null;
    if (a.is_trial && a.status === "completed") {
      session = "Học thử";
      tag = "Học thử";
      tone = "trial";
    } else if (a.status === "student_absent") {
      tag = a.counts_as_used ? "Lớp OFF (không báo trước — tính buổi)" : "Lớp OFF (có báo)";
      tone = "off";
    } else if (a.status === "teacher_absent") {
      tag = "Giáo viên nghỉ — học bù sau";
      tone = "warn";
    } else if (a.status === "rescheduled") {
      tag = a.rescheduled_to_date ? `Dời lịch → ${dmy(a.rescheduled_to_date)}` : "Dời lịch";
      tone = "warn";
    }
    if (a.status !== "completed" && a.rescheduled_to_date && a.status !== "rescheduled") {
      tag = `${tag} · học bù ${dmy(a.rescheduled_to_date)}`;
    }
    return {
      id: a.id,
      date: a.session_date,
      session,
      lesson: a.lesson_content,
      comment: a.student_comment,
      homework: a.homework,
      tag,
      tone,
      teacher: a.teacher_name,
    };
  };
  const rows: ReportRow[] = inMonth.map(toRow);

  const pkgMap = getPackageProgressForClasses(classes);
  const live = classes.filter((c) => c.status !== "ended");
  const pkgId = (live.find((c) => c.package_id) ?? classes.find((c) => c.package_id))?.package_id ?? null;
  const p = pkgId ? pkgMap.get(pkgId) : undefined;

  const summary = (
    db.prepare("SELECT summary FROM report_summaries WHERE token = ? AND month = ?").get(token, month) as
      | { summary: string }
      | undefined
  )?.summary;

  const main = live[0] ?? classes[0];
  const teacherNames = [...new Set(inMonth.map((a) => a.teacher_name).filter((x): x is string => !!x))];
  if (!teacherNames.length && main.teacher_id) {
    const t = db.prepare("SELECT name FROM users WHERE id = ?").get(main.teacher_id) as { name: string } | undefined;
    if (t) teacherNames.push(t.name);
  }
  const lastTaught = [...inMonth].reverse().find((a) => a.status === "completed" && a.rating_token);

  return {
    token,
    studentName: main.student_name,
    guardianName: main.guardian_name && main.guardian_name !== main.student_name ? main.guardian_name : null,
    subject: main.subject,
    teachers: teacherNames,
    month,
    months: months.includes(month) ? months : [month, ...months],
    rows,
    taught: inMonth.filter((a) => a.status === "completed").length,
    offs: inMonth.filter((a) => a.status === "student_absent").length,
    pkg: p ? { used: p.used, total: p.total, remaining: p.remaining } : null,
    summary: summary ?? null,
    classIds: ids,
    teacherIds: [...new Set([...classes.map((c) => c.teacher_id), ...all.map((a) => a.teacher_id)].filter((x): x is number => !!x))],
    ratingToken: lastTaught?.rating_token ?? null,
    history: all.map(toRow),
  };
}

export function saveReportSummary(token: string, month: string, text: string, userId: number) {
  const v = text.trim().slice(0, 3000);
  if (!v) {
    db.prepare("DELETE FROM report_summaries WHERE token = ? AND month = ?").run(token, month);
    return;
  }
  db.prepare(
    `INSERT INTO report_summaries (token, month, summary, updated_by, updated_at) VALUES (?, ?, ?, ?, datetime('now'))
     ON CONFLICT(token, month) DO UPDATE SET summary = excluded.summary, updated_by = excluded.updated_by, updated_at = excluded.updated_at`
  ).run(token, month, v, userId);
}
