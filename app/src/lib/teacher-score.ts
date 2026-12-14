import { db } from "./db";
import { ratingsByTeacher } from "./queries";
import type { UserRow } from "./types";

export interface TeacherScore {
  id: number;
  /** Điểm quản lý chấm 1–5; null là chưa chấm (tính như 3 khi xếp hạng). */
  score: number | null;
  note: string | null;
  /** Điểm khách chấm trung bình (1–5) và số lượt chấm. */
  rating: number | null;
  ratingCount: number;
  /** Số khách đang dạy. */
  active: number;
  /** % khách còn học (đang học / tạm nghỉ / học xong) trên số khách đã học chính thức. */
  keepRate: number | null;
}

/**
 * Điểm từng giáo viên để gợi ý xếp lớp. Thứ tự ưu tiên dễ giải thích:
 * điểm quản lý chấm → điểm khách chấm → tỉ lệ giữ chân khách → ít lớp hơn.
 */
export function teacherScores(teachers: Pick<UserRow, "id" | "teacher_score" | "score_note">[]): Map<number, TeacherScore> {
  const ratings = ratingsByTeacher();
  const counts = new Map(
    (
      db
        .prepare(
          `SELECT teacher_id,
                  COUNT(DISTINCT CASE WHEN status = 'active' THEN COALESCE('p' || package_id, 'n' || student_name) END) AS active,
                  COUNT(DISTINCT CASE WHEN stage IN ('dropped', 'not_studying') THEN COALESCE('p' || package_id, 'n' || student_name) END) AS lost,
                  COUNT(DISTINCT CASE WHEN stage NOT IN ('trial', 'trial_awaiting_fee') THEN COALESCE('p' || package_id, 'n' || student_name) END) AS studied
             FROM classes WHERE teacher_id IS NOT NULL AND deleted_at IS NULL GROUP BY teacher_id`
        )
        .all() as { teacher_id: number; active: number; lost: number; studied: number }[]
    ).map((r) => [r.teacher_id, r])
  );
  const out = new Map<number, TeacherScore>();
  for (const t of teachers) {
    const r = ratings.get(t.id);
    const c = counts.get(t.id);
    out.set(t.id, {
      id: t.id,
      score: t.teacher_score ?? null,
      note: t.score_note ?? null,
      rating: r && r.count > 0 ? Math.round(r.average * 10) / 10 : null,
      ratingCount: r?.count ?? 0,
      active: c?.active ?? 0,
      keepRate: c && c.studied >= 3 ? Math.round(((c.studied - c.lost) / c.studied) * 100) : null,
    });
  }
  return out;
}

/** So sánh để xếp giáo viên được ưu tiên lên trước. */
export function comparePriority(a: TeacherScore | undefined, b: TeacherScore | undefined): number {
  const s = (x?: TeacherScore) => x?.score ?? 3;
  return (
    s(b) - s(a) ||
    (b?.rating ?? 4) - (a?.rating ?? 4) ||
    (b?.keepRate ?? 70) - (a?.keepRate ?? 70) ||
    (a?.active ?? 0) - (b?.active ?? 0)
  );
}

export const stars = (n: number | null | undefined) => (n ? "★".repeat(n) + "☆".repeat(5 - n) : "Chưa chấm");
