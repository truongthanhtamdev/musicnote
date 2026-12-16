import { db } from "./db";
import { localFromSqlUtc } from "./format";
import type { LateVerdict } from "./late-label";
export { lateLabel, type LateVerdict } from "./late-label";

/**
 * Quy định điểm danh bù (quên điểm danh trong ngày):
 *  - Mỗi giáo viên, mỗi THÁNG được quên tối đa `quota` tiết (mặc định 4).
 *  - Phải điểm danh bổ sung trong 48 giờ sau ngày học (tính từ 24h00 ngày học).
 *  - Trong 48h và trong hạn mức → không bị trừ.
 *  - Quá 48h → không tính công. Trong 48h nhưng từ tiết thứ quota+1 → không tính công.
 * Chỉ xét buổi được tính công (đã dạy / HS vắng không báo), không tính buổi học thử.
 */
export const LATE_GRACE_HOURS = 48;

export function lateHours(sessionDate: string, createdAtUtc: string): number {
  const local = localFromSqlUtc(createdAtUtc);
  const made = new Date(`${local.replace(" ", "T")}:00`);
  const deadline = new Date(`${sessionDate}T00:00:00`);
  deadline.setDate(deadline.getDate() + 1);
  return Math.max(0, (made.getTime() - deadline.getTime()) / 3_600_000);
}

interface LateRow {
  id: number;
  teacher_id: number;
  session_date: string;
  created_at: string;
}

/**
 * Phán quyết cho mọi buổi điểm danh bù của các (giáo viên, tháng) có trong `rows`.
 * Đọc đủ cả tháng từ DB để đếm hạn mức đúng dù trang chỉ hiện vài buổi.
 */
export function lateVerdictsFor(
  rows: { teacher_id: number; session_date: string; late_checkin?: number }[],
  quota: number
): Map<number, LateVerdict> {
  const out = new Map<number, LateVerdict>();
  const keys = new Set(rows.filter((r) => r.late_checkin !== 0).map((r) => `${r.teacher_id}|${r.session_date.slice(0, 7)}`));
  const stmt = db.prepare(
    `SELECT id, teacher_id, session_date, created_at FROM attendance
      WHERE teacher_id = ? AND session_date LIKE ? AND late_checkin = 1 AND is_trial = 0
        AND (status = 'completed' OR (status = 'student_absent' AND counts_as_used = 1))
      ORDER BY created_at, id`
  );
  for (const k of keys) {
    const [tid, month] = k.split("|");
    const list = stmt.all(Number(tid), `${month}-%`) as LateRow[];
    let n = 0;
    for (const r of list) {
      const hours = lateHours(r.session_date, r.created_at);
      if (hours > LATE_GRACE_HOURS) {
        out.set(r.id, { hours, verdict: "over48", nth: 0, quota });
        continue;
      }
      n++;
      out.set(r.id, { hours, verdict: n > quota ? "overQuota" : "free", nth: n, quota });
    }
  }
  return out;
}

