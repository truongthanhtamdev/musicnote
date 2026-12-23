import { db } from "./db";
import { todayISO } from "./format";
import { getClass, getPackageProgressBatch, listSiblingClasses, looseUsedCounts } from "./queries";
import { classStage } from "./types";
import { awardConversionForClass, CONVERTED_STAGES, customerClassIds } from "./bonus";

/** Các bước "đang học" mà học vượt gói thì tự chuyển sang chưa đóng / chưa hoàn thành HP. */
const OVER_STAGES = ["studying", "studying_partial", "studying_unpaid"];

/** Hai bước "đang thử" của một khách mới. */
export const TRIAL_STAGES = ["trial", "trial_awaiting_fee"];

/**
 * Các buổi khác trong tuần của cùng khách, cùng môn, đang cùng trạng thái với
 * lớp này — đổi trạng thái thì đổi cả nhóm. Buổi đã bị "Ngừng" riêng (khách
 * bỏ một buổi trong tuần) có trạng thái khác nên không bị kéo theo.
 */
export function stageSiblingIds(classId: number): number[] {
  const cls = getClass(classId);
  if (!cls) return [];
  return listSiblingClasses(cls)
    .filter((s) => s.subject === cls.subject && s.stage === cls.stage)
    .map((s) => s.id);
}

/**
 * Đổi trạng thái lớp (và các buổi cùng khách đang chung trạng thái), cộng
 * thưởng chốt lớp khi khách đi từ học thử sang học chính thức. Phần dùng chung
 * của trang lớp (quản lý), trang "Cập nhật lớp" (giáo viên) và các lần tự đổi.
 */
export function applyStage(classId: number, stage: string, pausedUntil?: string | null) {
  const info = classStage(stage);
  const before = db.prepare("SELECT stage FROM classes WHERE id = ?").get(classId) as
    | { stage: string }
    | undefined;
  const ids = [classId, ...stageSiblingIds(classId)];
  const update = db.prepare("UPDATE classes SET stage = ?, status = ?, paused_until = ? WHERE id = ?");
  for (const id of ids) {
    update.run(info.value, info.status, info.paused ? pausedUntil || null : null, id);
  }
  // "Chốt lớp": khách đang ở bước học thử chuyển sang đi học chính thức. Quy
  // tắc thưởng là chốt lớp HOẶC đóng tiền, nên đổi trạng thái thôi cũng đủ —
  // khách đóng tiền sau thì cùng khoá chống trùng, không ghi lần hai. Chỉ tính
  // khi đi ra từ bước học thử, để việc sửa nhãn cho lớp cũ không sinh thưởng.
  // Cũng tính khi lớp đã có buổi học thử dạy xong, dù bước trước không phải
  // "Học thử" (VD Học thử → Tạm OFF → Đang học): khách vẫn là khách mới chốt.
  if (before && CONVERTED_STAGES.includes(info.value)) {
    const hadTrial =
      TRIAL_STAGES.includes(before.stage) ||
      !!db
        .prepare("SELECT 1 FROM attendance WHERE class_id = ? AND is_trial = 1 AND status = 'completed' LIMIT 1")
        .get(classId);
    if (hadTrial) awardConversionForClass(classId, todayISO());
  }
}

/** Tổng tiền đã thu của khách (mọi buổi trong tuần), từ ngày `from` nếu có. */
function paidSince(classId: number, from?: string): number {
  const ids = [...new Set([classId, ...customerClassIds(classId)])];
  return (
    db
      .prepare(
        `SELECT COALESCE(SUM(amount), 0) AS s FROM payments
          WHERE class_id IN (${ids.map(() => "?").join(",")}) ${from ? "AND paid_at >= ?" : ""}`
      )
      .get(...ids, ...(from ? [from] : [])) as { s: number }
  ).s;
}

/**
 * Tự đổi trạng thái theo tình hình thật của lớp:
 *  - Lớp đang Học thử mà vừa điểm danh một buổi học chính thức (không phải
 *    buổi thử) → "Đang học".
 *  - Lớp đang học mà số tiết đã học vượt gói → "Đang học, chưa đóng HP" nếu
 *    chưa thu đồng nào cho gói này, đã thu một phần thì "Đang học, chưa hoàn
 *    thành HP" (khách học trước, cần thu thêm tiền).
 *  - Lớp chưa đăng ký gói, chưa thu đồng nào mà đã học buổi chính thức (học
 *    thử xong học tiếp) → "Đang học, chưa đóng HP".
 *  - Lớp đang "chưa đóng HP" mà nay đã có gói còn buổi và đã thu tiền gói đó
 *    → về "Đang học".
 * Trả về trạng thái mới nếu có đổi.
 */
export function autoStage(classId: number, opts: { realSessionDone?: boolean } = {}): string | null {
  const cls = getClass(classId);
  if (!cls) return null;
  let stage = cls.stage;
  if (opts.realSessionDone && TRIAL_STAGES.includes(stage)) stage = "studying";
  if (OVER_STAGES.includes(stage) && cls.package_id && !cls.paid_marked_at) {
    const p = getPackageProgressBatch([cls.package_id]).get(cls.package_id);
    if (p && p.total > 0 && p.used > p.total) {
      // Học vượt gói: chưa thu đồng nào cho gói này → "chưa đóng HP"; đã thu
      // một phần → "chưa hoàn thành HP".
      const paid = paidSince(classId, p.startedAt);
      stage = paid > 0 ? "studying_partial" : "studying_unpaid";
    } else if (p && stage === "studying_unpaid" && paidSince(classId, p.startedAt) > 0) {
      stage = "studying";
    }
  } else if (
    stage === "studying" &&
    !cls.package_id &&
    !cls.paid_marked_at &&
    (looseUsedCounts([cls]).get(classId) ?? 0) > 0 &&
    paidSince(classId) === 0
  ) {
    stage = "studying_unpaid";
  }
  if (stage === cls.stage) return null;
  applyStage(classId, stage);
  return stage;
}
