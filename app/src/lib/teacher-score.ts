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
  /** Số khách giáo viên dạy học thử / trong đó bao nhiêu chốt học chính thức. */
  trials: number;
  converted: number;
  /** % chốt lớp mới (cần ít nhất 3 khách học thử). */
  convRate: number | null;
  /**
   * Điểm hệ thống tự chấm 1–5 từ tỉ lệ chốt lớp mới và giữ lớp cũ (50/50).
   * Hiện để tham khảo — gợi ý xếp lớp vẫn theo điểm quản lý chấm.
   */
  autoScore: number | null;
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
  // Chốt lớp mới: khách giáo viên dạy học thử, sau đó có đóng tiền hoặc chuyển
  // sang học chính thức (không còn ở bước học thử / rớt / không học).
  const trialRows = db
    .prepare(
      `SELECT a.teacher_id, c.id AS class_id, c.package_id, c.student_name, c.stage,
              EXISTS (SELECT 1 FROM payments p JOIN classes c2 ON c2.id = p.class_id
                       WHERE c2.student_name = c.student_name AND c2.subject = c.subject AND p.amount > 0) AS paid
         FROM attendance a JOIN classes c ON c.id = a.class_id
        WHERE a.is_trial = 1 AND a.status = 'completed'`
    )
    .all() as { teacher_id: number; class_id: number; package_id: number | null; student_name: string; stage: string; paid: number }[];
  const conv = new Map<number, Map<string, boolean>>();
  for (const r of trialRows) {
    const key = r.package_id ? `p${r.package_id}` : `n${r.student_name}`;
    const won = !!r.paid || !["trial", "trial_awaiting_fee", "dropped", "not_studying"].includes(r.stage);
    const m = conv.get(r.teacher_id) ?? new Map<string, boolean>();
    m.set(key, (m.get(key) ?? false) || won);
    conv.set(r.teacher_id, m);
  }

  const out = new Map<number, TeacherScore>();
  for (const t of teachers) {
    const r = ratings.get(t.id);
    const c = counts.get(t.id);
    const m = conv.get(t.id);
    const trials = m?.size ?? 0;
    const converted = m ? [...m.values()].filter(Boolean).length : 0;
    const convRate = trials >= 3 ? Math.round((converted / trials) * 100) : null;
    const keepRate = c && c.studied >= 3 ? Math.round(((c.studied - c.lost) / c.studied) * 100) : null;
    const parts = [convRate, keepRate].filter((x): x is number => x != null);
    const autoScore = parts.length
      ? Math.min(5, Math.max(1, Math.round(1 + (4 * parts.reduce((a, b) => a + b, 0)) / parts.length / 100)))
      : null;
    out.set(t.id, {
      id: t.id,
      trials,
      converted,
      convRate,
      autoScore,
      score: t.teacher_score ?? null,
      note: t.score_note ?? null,
      rating: r && r.count > 0 ? Math.round(r.average * 10) / 10 : null,
      ratingCount: r?.count ?? 0,
      active: c?.active ?? 0,
      keepRate,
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
