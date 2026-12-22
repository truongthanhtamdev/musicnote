"use server";

import crypto from "crypto";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { foldVietnamese, inNightGrace, nowHHMM, teacherCanEditAttendance, todayISO, vnDate } from "@/lib/format";
import { assertRole } from "@/lib/guard";
import {
  baselineForStatedNumber,
  findTwinCheckin,
  getAttendance,
  getClass,
  sessionNumberMap,
  sessionPoolClassIds,
  teacherAttendanceLock,
} from "@/lib/queries";
import {
  ATTENDANCE_STATUS_LABELS,
  type AttendanceRow,
  hasRescheduleInfo,
  type AttendanceStatus,
  MANAGE_ROLES,
  MISSED_CHECKIN_DAYS,
} from "@/lib/types";
import { logAudit } from "@/lib/audit";
import { awardTrialBonus } from "@/lib/bonus";
import type { FormState } from "./teachers";
import { autoStage } from "@/lib/class-stage";
import {
  parseSheetDate,
  parseSheetStatus,
  parseSheetTime,
  readAttendanceXlsx,
  type AttendanceExcelReport,
  type AttXlsxRow,
} from "@/lib/attendance-excel";

const VALID_STATUS: AttendanceStatus[] = [
  "completed",
  "teacher_absent",
  "student_absent",
  "rescheduled",
];

/**
 * Reads the "Buổi thứ mấy" box. Blank means "leave the counting alone";
 * a number (0 for a trial) is the teacher stating where this session sits.
 */
/**
 * Ô tick "Đây là buổi học thử": "1"/"0" khi form có ô này, null khi không có
 * (form cũ) — lúc đó vẫn theo quy ước cũ "buổi thứ 0 là học thử".
 */
function readStatedTrial(formData: FormData): boolean | null {
  const raw = formData.get("is_trial");
  return raw === null ? null : raw === "1";
}

/** Gộp ô tick học thử với ô "buổi thứ mấy" thành một con số mốc (0 = học thử). */
function effectiveSessionNumber(formData: FormData): number | null {
  const trial = readStatedTrial(formData);
  if (trial === true) return 0;
  const n = readStatedSessionNumber(formData);
  // Bỏ tick học thử mà vẫn để số 0 thì coi như chưa nói số buổi.
  return trial === false && n === 0 ? null : n;
}

function readStatedSessionNumber(formData: FormData): number | null {
  const raw = String(formData.get("session_number") ?? "").trim();
  if (raw === "") return null;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

/**
 * Giáo viên/giáo vụ điền "buổi thứ mấy" cho một buổi điểm danh: ghi mốc đếm
 * sao cho đúng buổi đó mang số này, các buổi sau tự nhảy tiếp từ đây.
 */
function applyStatedSessionNumber(attendanceId: number, stated: number) {
  // Buổi học thử (0) không phải mốc đếm gói: đặt mốc 0 là đếm lại cả khoá từ đầu.
  if (stated === 0) return;
  const target = baselineForStatedNumber(attendanceId, stated);
  if (!target) return;
  if (target.packageId) {
    db.prepare(
      "UPDATE packages SET used_override = ?, used_override_set_at = datetime('now') WHERE id = ?"
    ).run(target.value, target.packageId);
  } else {
    // Lớp không theo gói: ghi mốc ngay trên lớp, để buổi sau ô "Buổi thứ mấy"
    // tự nhảy tiếp từ số giáo viên vừa điền.
    db.prepare(
      "UPDATE classes SET used_override = ?, used_override_set_at = datetime('now') WHERE id = ?"
    ).run(target.value, target.classId);
  }
}

export async function markAttendanceAction(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  // Giáo viên tự điểm danh; quản trị / giáo vụ điểm danh hộ — buổi vẫn ghi cho
  // giáo viên đang dạy lớp (tính công cho giáo viên đó), đánh dấu ai bấm lưu.
  const session = await assertRole(["teacher", ...MANAGE_ROLES]);
  const proxy = session.role !== "teacher";

  const classId = Number(formData.get("class_id"));
  const sessionDate = String(formData.get("session_date") || "");
  const status = String(formData.get("status") || "completed") as AttendanceStatus;
  const fbConfirmed = formData.get("fb_checkin_confirmed") ? 1 : 0;
  const lessonContent = String(formData.get("lesson_content") || "").trim();
  const note = String(formData.get("note") || "").trim();
  const rescheduledToDate =
    hasRescheduleInfo(status) ? String(formData.get("rescheduled_to_date") || "").trim() : "";
  const rescheduledToTime =
    hasRescheduleInfo(status) ? String(formData.get("rescheduled_to_time") || "").trim() : "";
  // "Buổi thứ mấy": prefilled with what the system counts, editable. 0 is how
  // the teacher says "this one is the trial". Left blank = keep counting
  // automatically and leave the trial flag alone.
  const statedSessionNumber = effectiveSessionNumber(formData);
  const statedTrial = readStatedTrial(formData);
  // "Khách không báo trước" — chỉ hỏi khi học viên vắng, vì đó là lúc duy nhất
  // buổi vừa không dạy được vừa có thể tính tiết. Trạng thái khác luôn về 0 để
  // sửa từ "HS vắng" sang trạng thái khác là hết tính.
  // Học viên vắng: bắt buộc chọn tính buổi ("1") hay không ("0"); "on" là form cũ dạng ô tick.
  const absentChoice = String(formData.get("counts_as_used") ?? "");
  if (status === "student_absent" && !["1", "0", "on"].includes(absentChoice)) {
    return { error: "Học viên vắng: chọn “Tính buổi” hoặc “Không tính buổi”" };
  }
  const countsAsUsed = status === "student_absent" && absentChoice !== "0" ? 1 : 0;

  if (!classId || !sessionDate || !VALID_STATUS.includes(status)) {
    return { error: "Dữ liệu điểm danh không hợp lệ" };
  }

  // Buổi đã học: bắt buộc số buổi (trừ học thử) và nội dung bài học.
  // Nhận xét, BTVN, mục tiêu tiếp theo không bắt buộc.
  if (status === "completed") {
    if (formData.has("is_trial") && formData.get("is_trial") !== "1" && !String(formData.get("session_number") || "").trim()) {
      return { error: "Điền “Buổi thứ mấy” cho buổi đã học" };
    }
    if (!lessonContent) {
      return { error: "Điền nội dung bài học hôm nay" };
    }
  }

  const owned = db
    .prepare(
      `SELECT teacher_id, student_name, trial_pending, package_id, schedule_type, start_time, duration_minutes FROM classes
        WHERE id = ? AND deleted_at IS NULL ${proxy ? "" : "AND teacher_id = ?"}`
    )
    .get(...(proxy ? [classId] : [classId, session.userId])) as
    | {
        teacher_id: number | null;
        student_name: string;
        trial_pending: number;
        package_id: number | null;
        schedule_type: string;
        start_time: string;
        duration_minutes: number;
      }
    | undefined;
  if (!owned) {
    return { error: proxy ? "Không tìm thấy lớp này" : "Bạn không phụ trách lớp này" };
  }
  if (!owned.teacher_id) {
    return { error: "Lớp chưa có giáo viên — giao lớp trước rồi mới điểm danh hộ" };
  }
  const teacherId = owned.teacher_id;

  const existing = getAttendance(classId, sessionDate);
  const nowStr = nowHHMM();

  // Trong ngày học giáo viên sửa thoải mái (lib/format.ts). Qua ngày vẫn tự
  // sửa được tới khi chốt công tháng đó, nhưng buổi bị đánh dấu "GV sửa lại"
  // và ghi nhật ký để quản lý soát.
  // Quản trị sửa hộ thì không khoá theo chốt công và không tính là "GV sửa lại".
  const lateEdit = !proxy && !!existing && !teacherCanEditAttendance(existing.session_date, existing.created_at, owned);
  if (existing && lateEdit) {
    const lock = teacherAttendanceLock(session.userId, existing.session_date);
    if (lock) return { error: lock };
  }

  if (existing) {
    // is_trial isn't in this SET list on purpose — it follows "buổi thứ mấy"
    // (updated separately below when the teacher states one), so a
    // correction that leaves that box alone keeps whatever was saved.
    db.prepare(
      `UPDATE attendance SET status=?, fb_checkin_confirmed=?, lesson_content=?, note=?, rescheduled_to_date=?, rescheduled_to_time=?, counts_as_used=?, check_out_time=? WHERE id=?`
    ).run(
      status,
      fbConfirmed,
      lessonContent || null,
      note || null,
      rescheduledToDate || null,
      rescheduledToTime || null,
      countsAsUsed,
      nowStr,
      existing.id
    );
    if (statedTrial !== null || statedSessionNumber !== null) {
      // Ô tick học thử quyết định; form cũ không có ô thì theo "buổi thứ 0".
      const trial = statedTrial !== null ? statedTrial : statedSessionNumber === 0;
      db.prepare("UPDATE attendance SET is_trial = ? WHERE id = ?").run(trial ? 1 : 0, existing.id);
    }
    if (lateEdit) {
      db.prepare("UPDATE attendance SET teacher_edited_at = datetime('now') WHERE id = ?").run(existing.id);
      const cls = getClass(classId);
      logAudit(
        session,
        "diem_danh",
        `GV sửa lại điểm danh ngày ${existing.session_date} của ${cls?.student_name ?? `lớp #${classId}`}: ` +
          `"${ATTENDANCE_STATUS_LABELS[existing.status]}" → "${ATTENDANCE_STATUS_LABELS[status]}"` +
          (statedSessionNumber !== null ? ` · buổi thứ ${statedSessionNumber}` : "")
      );
    }
  } else {
    // Một khách bị nhập thành hai lớp trùng giờ (lớp học thử + lớp khoá, hay
    // giáo viên tự thêm lại lớp trung tâm đã giao): điểm danh cả hai là một
    // tiết bị tính thành hai tiết lương và trừ hai tiết của khách.
    const twin = findTwinCheckin(classId, sessionDate);
    if (twin) {
      return {
        error: `Buổi này của khách đã được điểm danh ở một lớp khác cùng giờ${
          twin.teacher_name ? ` (${twin.teacher_name})` : ""
        } — không cần điểm danh lần nữa. Nếu đây là lớp bị trùng, báo trung tâm để gỡ bớt.`,
      };
    }
    // Trial status isn't a manual checkbox. The teacher writing "buổi 0"
    // says so outright; otherwise it auto-fires for a class's very first
    // recorded session, but only when trial_pending was set by the center
    // actually assigning the class to a teacher (never for a teacher's own
    // self-added/backfilled classes). Either way the flag is consumed here,
    // so only one session per assignment can count as the trial.
    const isTrial =
      statedTrial !== null
        ? statedTrial
          ? 1
          : 0
        : statedSessionNumber !== null
          ? statedSessionNumber === 0
            ? 1
            : 0
          : owned.trial_pending
            ? 1
            : 0;
    if (owned.trial_pending) {
      db.prepare("UPDATE classes SET trial_pending = 0 WHERE id = ?").run(classId);
    }
    // Điểm danh sau ngày học là "điểm danh bù": ghi lại để bảng lương áp quy
    // định số lần được tha. Chỉ đánh dấu lúc tạo mới — sửa lại bản ghi cũ sau
    // này không biến nó thành buổi bù. Lớp khuya (kết thúc từ 22h) được
    // điểm danh tới 12h trưa hôm sau mà không tính là bù.
    // Lớp linh động không có giờ cố định — lấy giờ của buổi hẹn hôm đó.
    const slotTime =
      owned.schedule_type === "flexible"
        ? ((
            db
              .prepare("SELECT start_time FROM planned_sessions WHERE class_id = ? AND session_date = ? ORDER BY start_time DESC LIMIT 1")
              .get(classId, sessionDate) as { start_time: string } | undefined
          )?.start_time ?? "")
        : owned.start_time;
    // Quản trị điểm danh hộ thì không tính là giáo viên quên điểm danh.
    const lateCheckin =
      !proxy && sessionDate < todayISO() && !inNightGrace(sessionDate, slotTime, owned.duration_minutes) ? 1 : 0;
    db.prepare(
      `INSERT INTO attendance (class_id, teacher_id, session_date, status, check_in_time, check_out_time, fb_checkin_confirmed, lesson_content, is_trial, note, rescheduled_to_date, rescheduled_to_time, counts_as_used, late_checkin, rating_token)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      classId,
      teacherId,
      sessionDate,
      status,
      nowStr,
      nowStr,
      fbConfirmed,
      lessonContent || null,
      isTrial,
      note || null,
      rescheduledToDate || null,
      rescheduledToTime || null,
      countsAsUsed,
      lateCheckin,
      // Sinh sẵn mã link chấm sao ngay lúc điểm danh, để giáo vụ gửi cho khách
      // được liền sau buổi học.
      crypto.randomBytes(9).toString("base64url")
    );
  }

  // Nhận xét học viên (phụ huynh xem qua link nhận xét). Form cũ không có ô
  // này thì giữ nguyên nhận xét đã lưu.
  if (formData.has("student_comment")) {
    const comment = String(formData.get("student_comment") || "").trim().slice(0, 5000);
    db.prepare("UPDATE attendance SET student_comment = ? WHERE class_id = ? AND session_date = ?").run(
      comment || null,
      classId,
      sessionDate
    );
  }

  if (formData.has("homework")) {
    const hw = String(formData.get("homework") || "").trim().slice(0, 5000);
    db.prepare("UPDATE attendance SET homework = ? WHERE class_id = ? AND session_date = ?").run(hw || null, classId, sessionDate);
  }

  if (formData.has("next_goal")) {
    const goal = String(formData.get("next_goal") || "").trim().slice(0, 5000);
    db.prepare("UPDATE attendance SET next_goal = ? WHERE class_id = ? AND session_date = ?").run(goal || null, classId, sessionDate);
  }

  // Ghi thưởng cho giáo vụ nếu đây là buổi học thử đã dạy xong. Neo vào dòng
  // điểm danh nên sửa đi sửa lại cũng chỉ thưởng một lần.
  const saved = db
    .prepare("SELECT id FROM attendance WHERE class_id = ? AND session_date = ?")
    .get(classId, sessionDate) as { id: number } | undefined;
  if (saved) awardTrialBonus(saved.id);
  if (saved && proxy) {
    db.prepare("UPDATE attendance SET proxy_by = ? WHERE id = ?").run(session.userId, saved.id);
    const teacherName = (db.prepare("SELECT name FROM users WHERE id = ?").get(teacherId) as { name: string } | undefined)?.name;
    logAudit(
      session,
      "diem_danh",
      `${existing ? "Sửa" : "Điểm danh"} hộ GV ${teacherName ?? `#${teacherId}`}: ${owned.student_name} ngày ${vnDate(sessionDate)} — ${ATTENDANCE_STATUS_LABELS[status]}`
    );
  }
  // Dạy sớm hơn "ngày bắt đầu" ghi trên lớp (VD tạo lớp chọn ngày học đầu là
  // thứ Năm mà thứ Ba đã học): lùi ngày bắt đầu về buổi này, để các tuần sau
  // lớp hiện đúng ở trang Hôm nay và không bị bỏ sót.
  if (saved) {
    db.prepare("UPDATE classes SET start_date = ? WHERE id = ? AND start_date IS NOT NULL AND start_date > ?").run(
      sessionDate,
      classId,
      sessionDate
    );
  }

  if (saved && statedSessionNumber !== null) applyStatedSessionNumber(saved.id, statedSessionNumber);

  // Tự đổi trạng thái: lớp Học thử điểm danh buổi học chính thức → Đang học;
  // học vượt gói → Đang học, chưa hoàn thành HP.
  if (saved) {
    const now = db.prepare("SELECT status, is_trial FROM attendance WHERE id = ?").get(saved.id) as
      | { status: string; is_trial: number }
      | undefined;
    autoStage(classId, { realSessionDone: now?.status === "completed" && !now.is_trial });
  }

  // Buổi thứ mấy (đếm lại sau khi lưu) + khóa đang học — để soạn tin gửi nhóm lớp.
  const sessionNumber = saved ? sessionNumberMap(sessionPoolClassIds(classId)).get(saved.id) : undefined;
  const course = owned.package_id
    ? ((db.prepare("SELECT course_count FROM packages WHERE id = ?").get(owned.package_id) as
        | { course_count: number | null }
        | undefined)?.course_count ?? undefined)
    : undefined;

  revalidatePath("/teacher");
  revalidatePath("/teacher/attendance");
  revalidatePath("/teacher/schedule");
  revalidatePath("/admin/attendance");
  revalidatePath("/admin");
  revalidatePath("/admin/classes");
  return { success: true, sessionNumber, course: course || undefined };
}

export async function correctAttendanceAction(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const session = await assertRole(MANAGE_ROLES);

  const id = Number(formData.get("id"));
  const status = String(formData.get("status") || "") as AttendanceStatus;
  const lessonContent = String(formData.get("lesson_content") || "").trim();
  const note = String(formData.get("note") || "").trim();
  const rescheduledToDate =
    hasRescheduleInfo(status) ? String(formData.get("rescheduled_to_date") || "").trim() : "";
  const rescheduledToTime =
    hasRescheduleInfo(status) ? String(formData.get("rescheduled_to_time") || "").trim() : "";
  const statedSessionNumber = effectiveSessionNumber(formData);
  const statedTrial = readStatedTrial(formData);
  // Học viên vắng: bắt buộc chọn tính buổi ("1") hay không ("0"); "on" là form cũ dạng ô tick.
  const absentChoice = String(formData.get("counts_as_used") ?? "");
  if (status === "student_absent" && !["1", "0", "on"].includes(absentChoice)) {
    return { error: "Học viên vắng: chọn “Tính buổi” hoặc “Không tính buổi”" };
  }
  const countsAsUsed = status === "student_absent" && absentChoice !== "0" ? 1 : 0;

  if (!id || !VALID_STATUS.includes(status)) {
    return { error: "Dữ liệu không hợp lệ" };
  }

  const existing = db
    .prepare("SELECT class_id, is_trial FROM attendance WHERE id = ?")
    .get(id) as { class_id: number; is_trial: number } | undefined;
  if (!existing) {
    return { error: "Không tìm thấy buổi điểm danh này" };
  }

  // The session number is what says whether this is a trial: 0 means it is,
  // anything else means it isn't. Leaving the box blank keeps what was saved.
  const isTrial =
    statedTrial !== null
      ? statedTrial
        ? 1
        : 0
      : statedSessionNumber !== null
        ? statedSessionNumber === 0
          ? 1
          : 0
        : existing.is_trial;

  db.prepare(
    `UPDATE attendance SET status = ?, lesson_content = ?, is_trial = ?, note = ?, rescheduled_to_date = ?, rescheduled_to_time = ?, counts_as_used = ? WHERE id = ?`
  ).run(
    status,
    lessonContent || null,
    isTrial,
    note || null,
    rescheduledToDate || null,
    rescheduledToTime || null,
    countsAsUsed,
    id
  );

  if (statedSessionNumber !== null) {
    applyStatedSessionNumber(id, statedSessionNumber);
  }

  // Sửa thành buổi học thử đã dạy xong thì cũng phải ghi thưởng — trước đây
  // chỉ lúc giáo viên tự điểm danh mới ghi, Quản lý sửa lại thì mất.
  awardTrialBonus(id);
  autoStage(existing.class_id, {
    realSessionDone: status === "completed" && !(db.prepare("SELECT is_trial FROM attendance WHERE id = ?").get(id) as { is_trial: number } | undefined)?.is_trial,
  });

  // Sửa điểm danh là sửa cả tiền công giáo viên lẫn số tiết còn lại của
  // khách, nên phải ghi lại ai sửa.
  const cls = getClass(existing.class_id);
  logAudit(
    session,
    "diem_danh",
    `Sửa điểm danh lớp ${cls?.subject ?? ""} của ${cls?.student_name ?? `#${existing.class_id}`}` +
      ` thành "${ATTENDANCE_STATUS_LABELS[status]}"` +
      (statedSessionNumber !== null ? ` · buổi thứ ${statedSessionNumber}` : "")
  );

  revalidatePath("/admin/attendance");
  revalidatePath("/admin/classes");
  revalidatePath("/teacher");
  revalidatePath("/teacher/attendance");
  return { success: true };
}

/**
 * Giáo viên bấm "Đã gửi lên Messenger" sau khi dán tin điểm danh vào nhóm lớp:
 * đánh dấu buổi đó đã có bản backup trên Messenger.
 */
export async function confirmMessengerBackupAction(classId: number, sessionDate: string) {
  const session = await assertRole(["teacher", ...MANAGE_ROLES]);
  const isTeacher = session.role === "teacher";
  db.prepare(
    `UPDATE attendance SET fb_checkin_confirmed = 1
      WHERE class_id = ? AND session_date = ?
        ${isTeacher ? "AND class_id IN (SELECT id FROM classes WHERE teacher_id = ?)" : ""}`
  ).run(...([classId, sessionDate, ...(isTeacher ? [session.userId] : [])] as (string | number)[]));
  revalidatePath("/teacher");
  revalidatePath("/teacher/attendance");
  revalidatePath("/admin/attendance");
}

/**
 * Xoá một dòng điểm danh — để gỡ buổi bị điểm danh trùng (một khách nhập
 * thành hai lớp, giáo viên điểm danh cả hai). Chỉ Quản lý trở lên.
 *
 * Nếu buổi đó đã nằm trong mốc "đã học tới buổi mấy" thì mốc cũng lùi đi một,
 * không thì xoá xong gói học vẫn đếm thừa đúng buổi vừa gỡ.
 */
export async function deleteAttendanceAction(id: number): Promise<{ error?: string }> {
  const session = await assertRole(["teacher", ...MANAGE_ROLES]);
  const row = db
    .prepare("SELECT id, class_id, teacher_id, session_date, status, is_trial, counts_as_used, created_at FROM attendance WHERE id = ?")
    .get(id) as
    | { id: number; class_id: number; teacher_id: number; session_date: string; status: string; is_trial: number; counts_as_used: number; created_at: string }
    | undefined;
  if (!row) return { error: "Không tìm thấy buổi điểm danh này" };
  const cls = getClass(row.class_id);
  // Giáo viên xoá buổi điểm danh nhầm của chính mình (nhầm lớp, nhầm ngày) —
  // cùng mốc như khi tự sửa: trong ngày, hoặc tháng chưa chốt công.
  if (session.role === "teacher") {
    if (row.teacher_id !== session.userId || cls?.teacher_id !== session.userId) {
      return { error: "Bạn không phụ trách buổi này" };
    }
    if (!teacherCanEditAttendance(row.session_date, row.created_at, cls)) {
      const lock = teacherAttendanceLock(session.userId, row.session_date);
      if (lock) return { error: lock };
    }
  }

  const counted = !row.is_trial && (row.status === "completed" || row.counts_as_used);
  db.transaction(() => {
    if (counted && cls) {
      if (cls.package_id) {
        db.prepare(
          `UPDATE packages SET used_override = MAX(0, used_override - 1)
            WHERE id = ? AND used_override IS NOT NULL AND used_override_set_at >= ?`
        ).run(cls.package_id, row.created_at);
      } else {
        const ids = sessionPoolClassIds(row.class_id);
        db.prepare(
          `UPDATE classes SET used_override = MAX(0, used_override - 1)
            WHERE id IN (${ids.map(() => "?").join(",")}) AND used_override IS NOT NULL AND used_override_set_at >= ?`
        ).run(...ids, row.created_at);
      }
    }
    // Thưởng học thử neo vào dòng điểm danh — dòng trùng thì thưởng cũng trùng.
    db.prepare("DELETE FROM staff_bonuses WHERE ref_type = 'attendance' AND ref_id = ?").run(id);
    db.prepare("DELETE FROM attendance WHERE id = ?").run(id);
  })();

  logAudit(
    session,
    "diem_danh",
    `${session.role === "teacher" ? "GV x" : "X"}oá điểm danh ngày ${row.session_date} của ${cls?.student_name ?? `lớp #${row.class_id}`}` +
      ` (${ATTENDANCE_STATUS_LABELS[row.status as AttendanceStatus] ?? row.status})`
  );
  revalidatePath("/admin/attendance");
  revalidatePath("/admin/classes");
  revalidatePath("/admin/payroll");
  revalidatePath("/admin");
  revalidatePath("/teacher", "layout");
  return {};
}

/**
 * Giáo viên báo một buổi bị nhắc "chưa điểm danh" thật ra không có học (khách
 * chưa bắt đầu, lịch cũ trước khi vào hệ thống, khách nghỉ hẳn hôm đó...).
 * Không ghi vào sổ điểm danh — không tính công, không trừ buổi của khách —
 * chỉ thôi nhắc. Ghi nhật ký để trung tâm xem lại.
 */
export async function dismissMissedSessionAction(classId: number, sessionDate: string): Promise<{ error?: string }> {
  const session = await assertRole(["teacher"]);
  const cls = getClass(classId);
  if (!cls || cls.teacher_id !== session.userId) return { error: "Không tìm thấy lớp của bạn" };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(sessionDate) || sessionDate >= todayISO()) {
    return { error: "Chỉ báo được cho buổi đã qua" };
  }
  const oldest = new Date(`${todayISO()}T00:00:00`);
  oldest.setDate(oldest.getDate() - MISSED_CHECKIN_DAYS - 1);
  if (new Date(`${sessionDate}T00:00:00`) < oldest) return { error: "Buổi này đã quá cũ" };
  if (db.prepare("SELECT 1 FROM attendance WHERE class_id = ? AND session_date = ?").get(classId, sessionDate)) {
    return { error: "Buổi này đã có điểm danh rồi" };
  }

  db.prepare(
    "INSERT OR IGNORE INTO missed_dismissals (class_id, session_date, teacher_id) VALUES (?, ?, ?)"
  ).run(classId, sessionDate, session.userId);
  logAudit(
    session,
    "diem_danh",
    `Báo không có buổi học ${sessionDate.split("-").reverse().join("/")} — ${cls.student_name}`
  );
  revalidatePath("/teacher", "layout");
  return {};
}

/**
 * Tải lên file Excel điểm danh đã sửa (lib/attendance-excel.ts). Dòng có ID buổi
 * là sửa buổi đó (hoặc xoá nếu cột XOÁ ghi X); dòng không có ID buổi mà có ID
 * lớp + ngày là thêm buổi bị sót, ghi cho giáo viên đang dạy lớp. Dòng không
 * khác gì hệ thống thì bỏ qua. commit = "0" chỉ xem trước, không ghi gì.
 */
export async function importAttendanceExcelAction(
  _prev: AttendanceExcelReport,
  formData: FormData
): Promise<AttendanceExcelReport> {
  const session = await assertRole(MANAGE_ROLES);
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Chọn file Excel điểm danh đã sửa" };
  if (file.size > 15 * 1024 * 1024) return { error: "File quá lớn (tối đa 15MB)" };
  const commit = formData.get("commit") === "1";

  let rows: AttXlsxRow[];
  try {
    rows = await readAttendanceXlsx(Buffer.from(await file.arrayBuffer()));
  } catch {
    return { error: "Không đọc được file — dùng đúng file .xlsx tải từ nút “Tải Excel để sửa” ở trang Điểm danh." };
  }
  if (!rows.length) return { error: "File không có dòng điểm danh nào (cần cột “ID buổi” như file tải về)." };

  const errors: NonNullable<AttendanceExcelReport["errors"]> = [];
  const changes: NonNullable<AttendanceExcelReport["changes"]> = [];
  let applied = 0;
  const seenIds = new Set<number>();
  const newKeys = new Set<string>();
  const label = (s: AttendanceStatus) => ATTENDANCE_STATUS_LABELS[s];
  const yes = (v: string) => ["x", "co", "1", "yes", "tinh", "tinh buoi"].includes(foldVietnamese(v).trim());
  const no = (v: string) => ["khong", "0", "no", "khong tinh"].includes(foldVietnamese(v).trim());
  const short = (v: string | null | undefined) => {
    const t = (v ?? "").replace(/\s+/g, " ").trim();
    return t ? `“${t.length > 40 ? `${t.slice(0, 40)}…` : t}”` : "(trống)";
  };

  for (const r of rows) {
    const fail = (message: string) => errors.push({ row: r.row, message });
    const remove = r.remove.trim() !== "" && ["x", "xoa"].includes(foldVietnamese(r.remove).trim());
    const date = parseSheetDate(r.date);
    const makeupDate = parseSheetDate(r.makeupDate);
    const makeupTime = parseSheetTime(r.makeupTime);

    if (r.id) {
      const id = Number(r.id);
      if (!Number.isInteger(id) || id <= 0) {
        fail(`ID buổi “${r.id}” không hợp lệ`);
        continue;
      }
      if (seenIds.has(id)) {
        fail(`ID buổi ${id} bị lặp trong file`);
        continue;
      }
      seenIds.add(id);
      const ex = db
        .prepare("SELECT a.*, c.student_name FROM attendance a JOIN classes c ON c.id = a.class_id WHERE a.id = ?")
        .get(id) as (AttendanceRow & { student_name: string }) | undefined;
      if (!ex) {
        fail(`Không tìm thấy buổi ID ${id} (có thể đã bị xoá)`);
        continue;
      }
      if (remove) {
        changes.push({ row: r.row, id, name: ex.student_name, items: [`Xoá buổi ${vnDate(ex.session_date)} (${label(ex.status)})`] });
        if (commit) {
          const res = await deleteAttendanceAction(id);
          if (res.error) fail(res.error);
          else applied++;
        }
        continue;
      }
      if (date === null || !date) {
        fail(date === null ? `Ngày học “${r.date}” không đúng dạng dd/mm/yyyy` : "Thiếu ngày học");
        continue;
      }
      const status = r.status.trim() ? parseSheetStatus(r.status) : ex.status;
      if (!status) {
        fail(`Trạng thái “${r.status}” không có — chọn Đã dạy, GV vắng, HS vắng hoặc Dời lịch`);
        continue;
      }
      let counts = 0;
      if (status === "student_absent") {
        if (yes(r.counts)) counts = 1;
        else if (no(r.counts)) counts = 0;
        else if (!r.counts.trim() && ex.status === "student_absent") counts = ex.counts_as_used ? 1 : 0;
        else {
          fail("HS vắng: ghi “Có” (tính buổi) hoặc “Không” ở cột “HS vắng: tính buổi?”");
          continue;
        }
      }
      if (makeupDate === null || makeupTime === null) {
        fail(makeupDate === null ? `Ngày học bù “${r.makeupDate}” không đúng dạng dd/mm/yyyy` : `Giờ học bù “${r.makeupTime}” không đúng (VD 19:00)`);
        continue;
      }
      const trial = yes(r.trial) ? 1 : 0;
      const keepMakeup = hasRescheduleInfo(status);
      const next = {
        session_date: date,
        status,
        counts_as_used: counts,
        is_trial: trial,
        lesson_content: r.content.trim() || null,
        note: r.note.trim() || null,
        rescheduled_to_date: keepMakeup ? makeupDate || null : null,
        rescheduled_to_time: keepMakeup ? makeupTime || null : null,
        student_comment: r.comment.trim().slice(0, 5000) || null,
        homework: r.homework.trim().slice(0, 5000) || null,
      };
      const items: string[] = [];
      // Excel trả xuống dòng dạng "\n", trong hệ thống có chỗ lưu "\r\n" — coi là như nhau.
      const norm = (v: unknown) => String(v ?? "").replace(/\r\n?/g, "\n").trim();
      const same = (a: unknown, b: unknown) => norm(a) === norm(b);
      if (next.session_date !== ex.session_date) items.push(`Ngày ${vnDate(ex.session_date)} → ${vnDate(next.session_date)}`);
      if (next.status !== ex.status || (status === "student_absent" && next.counts_as_used !== (ex.counts_as_used ? 1 : 0))) {
        const tag = (s: AttendanceStatus, c: number) => label(s) + (s === "student_absent" ? (c ? " (tính buổi)" : " (không tính)") : "");
        items.push(`Trạng thái ${tag(ex.status, ex.counts_as_used)} → ${tag(next.status, next.counts_as_used)}`);
      }
      if (next.is_trial !== (ex.is_trial ? 1 : 0)) items.push(next.is_trial ? "Đánh dấu học thử" : "Bỏ học thử");
      if (!same(next.lesson_content, ex.lesson_content)) items.push(`Nội dung bài: ${short(next.lesson_content)}`);
      if (!same(next.note, ex.note)) items.push(`Ghi chú: ${short(next.note)}`);
      if (!same(next.rescheduled_to_date, ex.rescheduled_to_date) || !same(next.rescheduled_to_time, ex.rescheduled_to_time)) {
        items.push(
          next.rescheduled_to_date || next.rescheduled_to_time
            ? `Học bù ${next.rescheduled_to_date ? vnDate(next.rescheduled_to_date) : ""} ${next.rescheduled_to_time ?? ""}`.trim()
            : "Bỏ ngày học bù"
        );
      }
      if (!same(next.student_comment, ex.student_comment)) items.push(`Nhận xét: ${short(next.student_comment)}`);
      if (!same(next.homework, ex.homework)) items.push(`BTVN: ${short(next.homework)}`);
      if (!items.length) continue;
      if (
        next.session_date !== ex.session_date &&
        db.prepare("SELECT 1 FROM attendance WHERE class_id = ? AND session_date = ? AND id <> ?").get(ex.class_id, next.session_date, id)
      ) {
        fail(`Lớp này đã có buổi điểm danh ngày ${vnDate(next.session_date)} — không đổi ngày trùng được`);
        continue;
      }
      changes.push({ row: r.row, id, name: ex.student_name, items });
      if (!commit) continue;
      db.transaction(() => {
        db.prepare(
          `UPDATE attendance SET session_date = ?, status = ?, counts_as_used = ?, is_trial = ?, lesson_content = ?, note = ?,
             rescheduled_to_date = ?, rescheduled_to_time = ?, student_comment = ?, homework = ? WHERE id = ?`
        ).run(
          next.session_date,
          next.status,
          next.counts_as_used,
          next.is_trial,
          next.lesson_content,
          next.note,
          next.rescheduled_to_date,
          next.rescheduled_to_time,
          next.student_comment,
          next.homework,
          id
        );
        // Sao khách chấm neo theo lớp + ngày: đổi ngày buổi thì đổi theo.
        if (next.session_date !== ex.session_date) {
          db.prepare("UPDATE session_ratings SET session_date = ? WHERE class_id = ? AND session_date = ?").run(
            next.session_date,
            ex.class_id,
            ex.session_date
          );
        }
      })();
      awardTrialBonus(id);
      autoStage(ex.class_id, { realSessionDone: next.status === "completed" && !next.is_trial });
      logAudit(session, "diem_danh", `Sửa điểm danh bằng Excel: ${ex.student_name} ngày ${vnDate(ex.session_date)} — ${items.join(" · ")}`);
      applied++;
      continue;
    }

    // Không có ID buổi: thêm buổi bị sót cho lớp.
    if (remove) continue;
    const classId = Number(r.classId);
    const cls = Number.isInteger(classId) && classId > 0
      ? (db
          .prepare(
            "SELECT c.id, c.student_name, c.teacher_id, c.trial_pending, u.name AS teacher_name FROM classes c LEFT JOIN users u ON u.id = c.teacher_id WHERE c.id = ? AND c.deleted_at IS NULL"
          )
          .get(classId) as
          | { id: number; student_name: string; teacher_id: number | null; trial_pending: number; teacher_name: string | null }
          | undefined)
      : undefined;
    if (!cls) {
      fail(`Không tìm thấy lớp ID “${r.classId}”`);
      continue;
    }
    if (!cls.teacher_id) {
      fail(`Lớp ${cls.student_name} chưa có giáo viên — giao lớp trước rồi mới thêm buổi`);
      continue;
    }
    if (date === null || !date) {
      fail(date === null ? `Ngày học “${r.date}” không đúng dạng dd/mm/yyyy` : "Dòng mới: thiếu ngày học");
      continue;
    }
    const key = `${classId}|${date}`;
    if (newKeys.has(key)) {
      fail(`Lớp ${cls.student_name} ngày ${vnDate(date)} bị lặp trong file`);
      continue;
    }
    newKeys.add(key);
    if (getAttendance(classId, date)) {
      fail(`${cls.student_name} đã có điểm danh ngày ${vnDate(date)} — sửa ở dòng có ID buổi`);
      continue;
    }
    const twin = findTwinCheckin(classId, date);
    if (twin) {
      fail(`${cls.student_name} ngày ${vnDate(date)} đã được điểm danh ở một lớp khác cùng giờ${twin.teacher_name ? ` (${twin.teacher_name})` : ""}`);
      continue;
    }
    const status = r.status.trim() ? parseSheetStatus(r.status) : "completed";
    if (!status) {
      fail(`Trạng thái “${r.status}” không có — chọn Đã dạy, GV vắng, HS vắng hoặc Dời lịch`);
      continue;
    }
    let counts = 0;
    if (status === "student_absent") {
      if (yes(r.counts)) counts = 1;
      else if (!no(r.counts)) {
        fail("HS vắng: ghi “Có” (tính buổi) hoặc “Không” ở cột “HS vắng: tính buổi?”");
        continue;
      }
    }
    if (makeupDate === null || makeupTime === null) {
      fail(makeupDate === null ? `Ngày học bù “${r.makeupDate}” không đúng dạng dd/mm/yyyy` : `Giờ học bù “${r.makeupTime}” không đúng (VD 19:00)`);
      continue;
    }
    const trial = yes(r.trial) ? 1 : 0;
    changes.push({
      row: r.row,
      id: null,
      name: cls.student_name,
      items: [
        `Thêm buổi ${vnDate(date)} · ${label(status)}${status === "student_absent" ? (counts ? " (tính buổi)" : " (không tính)") : ""}${trial ? " · học thử" : ""} · GV ${cls.teacher_name ?? ""}`,
      ],
    });
    if (!commit) continue;
    const keepMakeup = hasRescheduleInfo(status);
    const info = db
      .prepare(
        `INSERT INTO attendance (class_id, teacher_id, session_date, status, lesson_content, is_trial, note, rescheduled_to_date, rescheduled_to_time,
           counts_as_used, late_checkin, rating_token, student_comment, homework)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
      )
      .run(
        classId,
        cls.teacher_id,
        date,
        status,
        r.content.trim() || null,
        trial,
        r.note.trim() || null,
        keepMakeup ? makeupDate || null : null,
        keepMakeup ? makeupTime || null : null,
        counts,
        crypto.randomBytes(9).toString("base64url"),
        r.comment.trim().slice(0, 5000) || null,
        r.homework.trim().slice(0, 5000) || null
      );
    const newId = Number(info.lastInsertRowid);
    if (trial && cls.trial_pending) db.prepare("UPDATE classes SET trial_pending = 0 WHERE id = ?").run(classId);
    db.prepare("UPDATE classes SET start_date = ? WHERE id = ? AND start_date IS NOT NULL AND start_date > ?").run(date, classId, date);
    awardTrialBonus(newId);
    autoStage(classId, { realSessionDone: status === "completed" && !trial });
    logAudit(session, "diem_danh", `Thêm điểm danh bằng Excel: ${cls.student_name} ngày ${vnDate(date)} — ${label(status)}`);
    applied++;
  }

  if (commit && applied) {
    revalidatePath("/admin/attendance");
    revalidatePath("/admin/classes");
    revalidatePath("/admin/payroll");
    revalidatePath("/admin");
    revalidatePath("/teacher", "layout");
  }
  return { dryRun: !commit, rows: rows.length, applied, errors, changes };
}
