"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import {
  assertRole,
  ForbiddenError,
  assertClassEditor,
  assertClassEditorOrTeacher,
  assertPackageEditor,
  assertSession,
  canEditClass,
} from "@/lib/guard";
import { normalizeFacebookUrl, normalizeMeetingUrl, todayISO, formatVND, nextOccurrence, toISODate } from "@/lib/format";
import {
  notifyUser,
  getClass,
  getPackageProgressBatch,
  isTeacherAvailable,
  listSiblingClasses,
  listPackageSlots,
  carryLooseUsed,
  looseUsedCounts,
} from "@/lib/queries";
import {
  classStage,
  formatClassSchedule,
  CLASS_STAGES,
  TEACHER_STAGES,
  DAY_LABELS,
  type ClassRow,
  personKey,
  MANAGE_ROLES,
  canonicalSubject,
  canonicalCountry,
  phoneWithDialCode,
  ADMIN_AREA_ROLES,
} from "@/lib/types";
import { logAudit } from "@/lib/audit";
import { saveBillPhoto } from "@/lib/bills";
import { contactEmailOf, meetingLinkMail, queueMail } from "@/lib/mail";
import {
  awardConversionForClass,
  awardMissingForCustomer,
  customerClassIds,
  transferClassBonuses,
} from "@/lib/bonus";
import type { FormState } from "./teachers";
import { nextClassCode } from "@/lib/class-code";
import { applyStage, autoStage, stageSiblingIds, TRIAL_STAGES } from "@/lib/class-stage";
import { parseScheduleCells, readTeacherClassesXlsx, scheduleCells, scheduleText, type ClassXlsxRow } from "@/lib/class-excel";

function notifyTeacherOfAssignment(params: {
  teacherId: number;
  classId: number;
  studentName: string;
  subject: string;
  /** One formatted schedule string per weekly slot, so a 2-3 buổi/tuần class lists all of them. */
  schedules: string[];
}) {
  // Marks that this class's next recorded attendance should auto-count as
  // the trial session — only reached via the center-assigns-a-teacher flow,
  // never a teacher's own self-add, so backfilled old classes never get
  // flagged as trials.
  // Lớp trung tâm vừa giao thì buổi đầu là buổi học thử, nên trạng thái nghiệp
  // vụ cũng bắt đầu ở "Học thử" — trừ khi giáo vụ đã đặt trạng thái khác.
  db.prepare(
    "UPDATE classes SET trial_pending = 1, stage = CASE WHEN stage = 'studying' THEN 'trial' ELSE stage END WHERE id = ?"
  ).run(params.classId);
  const scheduleNote =
    params.schedules.length > 1 ? params.schedules.join(", ") : params.schedules[0];
  notifyUser(
    params.teacherId,
    `Bạn được giao lớp mới: ${params.studentName} (${params.subject}, ${scheduleNote}). ` +
      `Lưu ý: buổi đầu tiên tính là buổi học thử (50.000đ/tiết).`,
    params.classId
  );
}

/** Có phải nhân sự quản lý đang hoạt động không — người duy nhất được nhận thưởng. */
function isActiveStaff(userId: number): boolean {
  return !!db
    .prepare("SELECT 1 FROM users WHERE id = ? AND role IN ('admin','manager','coordinator') AND active = 1")
    .get(userId);
}

export async function createClassAction(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  // Nhân viên đặt hẹn được tạo lớp (trang /admin/tao-lop) nhưng không sửa,
  // xoá hay xem danh sách lớp — mọi hành động khác trên lớp vẫn là của Quản lý.
  const session = await assertRole([...ADMIN_AREA_ROLES, "teacher"]);

  const studentName = String(formData.get("student_name") || "").trim();
  const guardianName = String(formData.get("guardian_name") || "").trim();
  const facebookUrl = normalizeFacebookUrl(String(formData.get("facebook_url") || ""));
  const level = String(formData.get("level") || "").trim();
  const subject = canonicalSubject(String(formData.get("subject") || "")) || "Guitar";
  const language = String(formData.get("language") || "vi") === "en" ? "en" : "vi";
  const scheduleType = String(formData.get("schedule_type") || "fixed") === "flexible" ? "flexible" : "fixed";
  const notes = String(formData.get("notes") || "").trim();
  const packageRaw = String(formData.get("package_total_sessions") || "");
  const packageTotalSessions = packageRaw ? Number(packageRaw) : null;
  // Ngày học buổi đầu (không bắt buộc): lịch tuần chỉ chạy từ ngày này.
  const startDateRaw = String(formData.get("start_date") || "").trim();
  const startDate =
    scheduleType === "fixed" && /^\d{4}-\d{2}-\d{2}$/.test(startDateRaw) ? startDateRaw : null;
  // Khách đến từ kênh nào: nhân viên đặt hẹn bắt buộc chọn, để biết kênh nào
  // ra khách (và ra tiền) mà đổ quảng cáo cho đúng chỗ.
  const customerChannel = String(formData.get("customer_channel") || "").trim().slice(0, 100) || null;
  const customerChannelNote = String(formData.get("customer_channel_note") || "").trim().slice(0, 200) || null;
  const country = canonicalCountry(String(formData.get("country") || ""));
  const studentPhone = phoneWithDialCode(String(formData.get("student_phone") || ""), country);
  // Link nhóm lớp (Messenger / Zalo): người đặt hẹn lập nhóm xong dán vào luôn.
  const groupUrlRaw = String(formData.get("messenger_url") || "").trim().slice(0, 300);
  const groupUrl = groupUrlRaw ? normalizeMeetingUrl(groupUrlRaw) : null;

  // A student studying 2-3 buổi/tuần is entered as multiple weekly slots
  // in one submission — each becomes its own `classes` row (one per
  // day/time), all sharing a single package pool. The form repeats
  // slot_day/slot_time/slot_duration inputs, one triplet per slot, in
  // document order, which FormData.getAll preserves.
  const slots =
    scheduleType === "flexible"
      ? [{ dayOfWeek: -1, startTime: "", durationMinutes: 60 }]
      : formData
          .getAll("slot_day")
          .map((day, i) => ({
            dayOfWeek: Number(day),
            startTime: String(formData.getAll("slot_time")[i] || ""),
            durationMinutes: Number(formData.getAll("slot_duration")[i] || 60) || 60,
          }))
          .filter((s) => !Number.isNaN(s.dayOfWeek) && s.startTime);

  // Teachers can only ever create a class for themselves — the client
  // never even shows them a teacher picker, but derive it from the
  // session rather than trusting the form either way. Only a teacher's
  // own form exposes "nguồn lớp" (center-assigned vs. self-found); an
  // admin/coordinator entering a class is always the center's own record.
  let teacherId: number | null;
  let source: "center" | "self" = "center";
  if (session.role === "teacher") {
    teacherId = session.userId;
    source = String(formData.get("source") || "center") === "self" ? "self" : "center";
  } else {
    const teacherIdRaw = String(formData.get("teacher_id") || "");
    teacherId = teacherIdRaw ? Number(teacherIdRaw) : null;
  }

  if (!studentName || slots.length === 0) {
    return { error: "Vui lòng nhập đầy đủ thông tin lớp học" };
  }
  if (groupUrlRaw && !groupUrl) {
    return { error: "Link nhóm lớp chưa đúng — mở nhóm → Chia sẻ link nhóm → Sao chép rồi dán lại" };
  }
  if (session.role === "coordinator" && !customerChannel) {
    return { error: "Chọn khách đến từ kênh nào (Fanpage, Zalo, giới thiệu…) giúp mình nhé" };
  }
  if (session.role === "coordinator" && !country) {
    return { error: "Điền khách đang ở nước nào (Việt Nam, Mỹ, Úc…) giúp mình nhé" };
  }
  if (session.role === "coordinator" && !studentPhone) {
    return { error: "Điền số điện thoại khách để trung tâm liên hệ giúp mình nhé" };
  }

  let packageId: number | null = null;
  if (packageTotalSessions) {
    const info = db
      .prepare("INSERT INTO packages (total_sessions, started_at) VALUES (?, ?)")
      .run(packageTotalSessions, startDate ?? todayISO());
    packageId = Number(info.lastInsertRowid);
  }

  // Giáo vụ phụ trách: ai tạo lớp thì mặc định người đó, admin chọn lại được.
  // Đây là gốc để tính thưởng nên phải có từ lúc tạo lớp, không để điền sau.
  // Người nhận thưởng của khách này.
  //  • Nhân viên đặt hẹn tạo lớp: luôn là chính họ, không tin ô trong form.
  //  • Quản lý / chủ trung tâm: lấy theo ô "Người đặt hẹn"; để trống là chưa
  //    chọn ai (trang Thưởng sẽ nhắc gán). Form nào không có ô đó thì giữ cách
  //    cũ — người tạo là người phụ trách.
  let coordinatorId: number | null;
  if (session.role === "coordinator") {
    coordinatorId = session.userId;
  } else if (formData.has("coordinator_id")) {
    const picked = Number(formData.get("coordinator_id") || 0);
    coordinatorId = picked > 0 && isActiveStaff(picked) ? picked : null;
  } else {
    coordinatorId = session.role === "admin" || session.role === "manager" ? session.userId : null;
  }

  const insert = db.prepare(
    `INSERT INTO classes (student_name, student_phone, guardian_name, facebook_url, level, subject, language, source, package_id, schedule_type, day_of_week, start_time, duration_minutes, teacher_id, notes, coordinator_id, start_date, customer_channel, customer_channel_note, messenger_url, country, status, code)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`
  );
  // Mã lớp tự cấp theo môn (lib/class-code-rules.ts); các buổi trong tuần của
  // cùng khách dùng chung một mã.
  const newCode = nextClassCode(subject);
  let firstClassId: number | null = null;
  for (const slot of slots) {
    const info = insert.run(
      studentName,
      studentPhone || null,
      guardianName || null,
      facebookUrl,
      level || null,
      subject,
      language,
      source,
      packageId,
      scheduleType,
      slot.dayOfWeek,
      slot.startTime,
      slot.durationMinutes,
      teacherId,
      notes || null,
      coordinatorId,
      // Không ghi ngày bắt đầu thì lấy buổi kế tiếp đúng thứ đó (hôm nay đúng
      // thứ thì tính luôn hôm nay) — ghi hẳn vào lớp cho ai xem cũng rõ.
      scheduleType === "fixed" ? (startDate ?? toISODate(nextOccurrence(slot.dayOfWeek))) : null,
      customerChannel,
      customerChannelNote,
      groupUrl,
      country,
      newCode
    );
    firstClassId ??= Number(info.lastInsertRowid);
  }

  if (teacherId && session.role !== "teacher" && firstClassId) {
    notifyTeacherOfAssignment({
      teacherId,
      classId: firstClassId,
      studentName,
      subject,
      schedules: slots.map((slot) =>
        formatClassSchedule({
          schedule_type: scheduleType,
          day_of_week: slot.dayOfWeek,
          start_time: slot.startTime,
          duration_minutes: slot.durationMinutes,
        })
      ),
    });
  }

  // Lớp tạo từ một đăng ký học thử thì đánh dấu luôn đăng ký đó là đã xếp
  // lớp — giáo vụ khỏi phải nhớ quay lại đổi trạng thái, và danh sách chờ
  // không còn tên người đã vào học.
  // Chỉ giáo vụ/quản trị mới được đụng vào danh sách đăng ký học thử — giáo
  // viên tự thêm lớp của mình thì không có việc gì ở đó.
  const trialRequestId = Number(formData.get("trial_request_id") || 0);
  if (trialRequestId && session.role !== "teacher") {
    db.prepare("UPDATE trial_requests SET status = 'done' WHERE id = ?").run(trialRequestId);
    revalidatePath("/admin/trial-requests");
  }

  revalidatePath("/admin/classes");
  revalidatePath("/admin/assign");
  revalidatePath("/admin/tao-lop");
  revalidatePath("/teacher/schedule");
  revalidatePath("/teacher");
  return { success: true };
}

/**
 * Thêm một buổi/tuần nữa cho lớp đang có (học viên học 2-3 buổi/tuần).
 *
 * Mỗi buổi trong tuần vẫn là một dòng `classes` riêng dùng chung `package_id`
 * — đúng mô hình lúc tạo lớp — nên tiến độ gói, học phí và điểm danh gộp
 * chung mà không cần bảng nào khác. Buổi mới chép toàn bộ thông tin học viên
 * và giáo viên từ buổi gốc, chỉ khác ngày/giờ.
 */
export async function addWeeklySlotAction(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const classId = Number(formData.get("class_id"));
  const session = await assertClassEditorOrTeacher(classId);
  const dayOfWeek = Number(formData.get("day_of_week"));
  const startTime = String(formData.get("start_time") || "").trim();
  const durationMinutes = Number(formData.get("duration_minutes") || 60) || 60;

  if (!classId || Number.isNaN(dayOfWeek) || !startTime) {
    return { error: "Vui lòng chọn ngày và giờ học" };
  }

  const cls = db.prepare("SELECT * FROM classes WHERE id = ?").get(classId) as ClassRow | undefined;
  if (!cls) return { error: "Không tìm thấy lớp học" };
  if (session.role === "teacher" && cls.teacher_id !== session.userId) {
    return { error: "Bạn không phụ trách lớp này" };
  }
  if (cls.schedule_type !== "fixed") {
    return { error: "Lớp lịch linh động hẹn từng buổi, không có lịch cố định để thêm" };
  }

  const siblings = db
    .prepare(
      `SELECT id, day_of_week, start_time, status, deleted_at FROM classes
        WHERE schedule_type = 'fixed' AND (id = ? OR (package_id IS NOT NULL AND package_id = ?))`
    )
    .all(classId, cls.package_id) as { id: number; day_of_week: number; start_time: string; status: string; deleted_at: string | null }[];
  const same = siblings.filter((s) => s.day_of_week === dayOfWeek && s.start_time === startTime && !s.deleted_at);
  if (same.some((s) => s.status !== "ended")) {
    return { error: "Buổi này đã có trong lịch của lớp" };
  }
  if (cls.teacher_id && !isTeacherAvailable(cls.teacher_id, dayOfWeek, startTime, durationMinutes)) {
    return { error: "Giáo viên đã bận vào giờ này" };
  }
  // Khách từng học đúng thứ + giờ này rồi ngừng: mở lại buổi cũ (giữ lịch sử
  // điểm danh của nó) thay vì báo trùng hay tạo thêm một dòng mới.
  const stopped = same.find((s) => s.status === "ended");
  if (stopped) {
    db.prepare(
      `UPDATE classes SET status = ?, stage = ?, paused_until = ?, duration_minutes = ?, teacher_id = ?, merged_into = NULL,
              start_date = ?, messenger_url = COALESCE(messenger_url, ?)
        WHERE id = ?`
    ).run(
      cls.status,
      cls.stage,
      cls.paused_until,
      durationMinutes,
      cls.teacher_id,
      toISODate(nextOccurrence(dayOfWeek)),
      cls.messenger_url ?? null,
      stopped.id
    );
    logAudit(session, "lop_hoc", `Mở lại buổi ${DAY_LABELS[dayOfWeek]} ${startTime} của ${cls.student_name} (buổi này từng ngừng)`);
    revalidateClassViews(classId);
    revalidatePath("/teacher", "layout");
    return { success: true };
  }

  // Buổi thêm sau không phải buổi học thử của lớp, nên trial_pending để 0.
  db.prepare(
    `INSERT INTO classes (student_name, student_phone, guardian_name, facebook_url, student_user_id, level, subject, language, source, package_id, schedule_type, day_of_week, start_time, duration_minutes, teacher_id, notes, status, stage, paused_until,
                          teacher_label, meeting_url, messenger_url, coordinator_id, paid_marked_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'fixed', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    cls.student_name,
    cls.student_phone,
    cls.guardian_name,
    cls.facebook_url,
    cls.student_user_id,
    cls.level,
    cls.subject,
    cls.language,
    cls.source,
    cls.package_id,
    dayOfWeek,
    startTime,
    durationMinutes,
    cls.teacher_id,
    cls.notes,
    cls.status,
    cls.stage,
    cls.paused_until,
    // Buổi mới là cùng một khách: giữ tên giáo viên đặt, link Meet, nhóm
    // Messenger, giáo vụ phụ trách và nhãn "đã đóng tiền" như buổi gốc.
    cls.teacher_label ?? null,
    cls.meeting_url,
    cls.messenger_url ?? null,
    cls.coordinator_id,
    cls.paid_marked_at ?? null
  );

  revalidateClassViews(classId);
  revalidatePath("/teacher", "layout");
  return { success: true };
}

/** Bỏ một buổi/tuần khỏi lớp. Buổi đã có điểm danh thì giữ lại để không mất lịch sử. */
export async function removeWeeklySlotAction(slotClassId: number) {
  const session = await assertClassEditorOrTeacher(slotClassId);
  const cls = db.prepare("SELECT * FROM classes WHERE id = ?").get(slotClassId) as
    | ClassRow
    | undefined;
  if (!cls) throw new ForbiddenError("Không tìm thấy buổi học này");
  if (session.role === "teacher" && cls.teacher_id !== session.userId) {
    throw new ForbiddenError();
  }

  const attended = db
    .prepare("SELECT COUNT(*) as c FROM attendance WHERE class_id = ?")
    .get(slotClassId) as { c: number };
  if (attended.c > 0) {
    throw new ForbiddenError(
      `Buổi này đã có ${attended.c} lần điểm danh. Xoá là mất lịch sử dạy và tiền công đã chấm — bấm "Ngừng buổi này" để bỏ khỏi lịch tuần mà vẫn giữ sổ sách.`
    );
  }

  db.prepare("DELETE FROM classes WHERE id = ?").run(slotClassId);
  logAudit(
    session,
    "lop_hoc",
    `Xoá buổi ${formatClassSchedule(cls)} của ${cls.student_name} (chưa từng điểm danh)`
  );
  revalidateClassViews(slotClassId);
}

/**
 * Ngừng (hoặc cho học lại) một buổi trong tuần.
 *
 * Học viên bỏ buổi thứ Tư nhưng vẫn học các buổi khác: xoá dòng đó là mất
 * lịch sử điểm danh và tiền công của những buổi Tư đã dạy. Thay vào đó đánh
 * dấu ngừng — buổi biến khỏi lịch tuần và không ai điểm danh nữa, còn sổ sách
 * cũ nguyên vẹn.
 */
export async function endWeeklySlotAction(slotClassId: number, ended: boolean) {
  const session = await assertClassEditorOrTeacher(slotClassId);
  const cls = db.prepare("SELECT * FROM classes WHERE id = ?").get(slotClassId) as
    | ClassRow
    | undefined;
  if (!cls) throw new ForbiddenError("Không tìm thấy buổi học này");
  if (session.role === "teacher" && cls.teacher_id !== session.userId) {
    throw new ForbiddenError();
  }

  const info = classStage(ended ? "not_studying" : "studying");
  db.prepare("UPDATE classes SET stage = ?, status = ?, paused_until = NULL WHERE id = ?").run(
    info.value,
    info.status,
    slotClassId
  );
  logAudit(
    session,
    "lop_hoc",
    `${ended ? "Ngừng" : "Mở lại"} buổi ${formatClassSchedule(cls)} của ${cls.student_name}`
  );
  revalidateClassViews(slotClassId);
}

/** Đổi ngày/giờ của một buổi trong tuần, giữ nguyên lịch sử của buổi đó. */
/**
 * Đổi THỨ học (hoặc từ linh động sang cố định) thì lịch mới chỉ tính từ hôm
 * nay: ghi start_date = hôm nay (giữ nguyên nếu ngày bắt đầu cũ còn ở phía
 * trước). Không có bước này, hệ thống tưởng lớp đã học thứ mới từ ngày tạo
 * lớp và báo "quên điểm danh" cho các ngày cũ của thứ mới.
 */
function restartScheduleIfDayChanged(
  classId: number,
  before: { schedule_type: string; day_of_week: number; start_date?: string | null } | undefined,
  next: { scheduleType: string; dayOfWeek: number }
) {
  if (!before || next.scheduleType !== "fixed") return;
  if (before.schedule_type === "fixed" && before.day_of_week === next.dayOfWeek) return;
  const today = todayISO();
  if (before.start_date && before.start_date > today) return;
  db.prepare("UPDATE classes SET start_date = ? WHERE id = ?").run(today, classId);
}

export async function moveWeeklySlotAction(
  slotClassId: number,
  dayOfWeek: number,
  startTime: string,
  durationMinutes: number
) {
  const session = await assertClassEditorOrTeacher(slotClassId);
  const cls = db.prepare("SELECT * FROM classes WHERE id = ?").get(slotClassId) as
    | ClassRow
    | undefined;
  if (!cls) throw new ForbiddenError("Không tìm thấy buổi học này");
  if (session.role === "teacher" && cls.teacher_id !== session.userId) {
    throw new ForbiddenError();
  }
  if (Number.isNaN(dayOfWeek) || !startTime) {
    throw new ForbiddenError("Chọn ngày và giờ học mới");
  }

  db.prepare(
    `UPDATE classes SET schedule_type = 'fixed', day_of_week = ?, start_time = ?, duration_minutes = ?
     WHERE id = ?`
  ).run(dayOfWeek, startTime, durationMinutes || cls.duration_minutes, slotClassId);
  restartScheduleIfDayChanged(slotClassId, cls, { scheduleType: "fixed", dayOfWeek });
  revalidateClassViews(slotClassId);
}

/** Mọi trang đổi theo khi lịch tuần của một lớp thay đổi. */
function revalidateClassViews(classId: number) {
  revalidatePath("/admin/classes");
  revalidatePath(`/admin/classes/${classId}`);
  revalidatePath("/admin/assign");
  revalidatePath("/teacher");
  revalidatePath("/teacher/schedule");
  revalidatePath("/student");
}

export async function updateClassAction(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const id = Number(formData.get("id"));
  const session = await assertClassEditorOrTeacher(id);
  // Form quản lý: "Tên PH/Học viên" (customer_name, bắt buộc) + "Tên học sinh"
  // (child_name, không bắt buộc). Có tên bé thì bé là học viên, người kia là
  // phụ huynh; không thì Tên PH/Học viên chính là học viên. Form giáo viên vẫn
  // gửi student_name (tên riêng giáo viên thấy).
  const customerField = formData.has("customer_name");
  const customerName = String(formData.get("customer_name") || "").trim();
  const childName = String(formData.get("child_name") || "").trim();
  if (customerField && !customerName) return { error: "Nhập Tên PH/Học viên" };
  const studentName = customerField ? childName || customerName : String(formData.get("student_name") || "").trim();
  const studentPhone = phoneWithDialCode(
    String(formData.get("student_phone") || ""),
    formData.has("country") ? canonicalCountry(String(formData.get("country") || "")) : null
  );
  const guardianName = customerField
    ? childName && childName !== customerName
      ? customerName
      : ""
    : String(formData.get("guardian_name") || "").trim();
  const facebookUrl = normalizeFacebookUrl(String(formData.get("facebook_url") || ""));
  const level = String(formData.get("level") || "").trim();
  const subject = canonicalSubject(String(formData.get("subject") || "")) || "Guitar";
  const language = String(formData.get("language") || "vi") === "en" ? "en" : "vi";
  const scheduleType = String(formData.get("schedule_type") || "fixed") === "flexible" ? "flexible" : "fixed";
  const dayOfWeek = scheduleType === "flexible" ? -1 : Number(formData.get("day_of_week"));
  const startTime = scheduleType === "flexible" ? "" : String(formData.get("start_time") || "");
  const durationMinutes = Number(formData.get("duration_minutes") || 60);
  const notes = String(formData.get("notes") || "").trim();
  const meetingUrl = normalizeMeetingUrl(String(formData.get("meeting_url") || ""));

  if (!id || !studentName || (scheduleType === "fixed" && (Number.isNaN(dayOfWeek) || !startTime))) {
    return { error: "Vui lòng nhập đầy đủ thông tin lớp học" };
  }

  if (meetingUrl && /meet\.google\.com\/new\/?$/i.test(meetingUrl)) {
    return {
      error:
        "Đây là link TẠO phòng, mỗi lần bấm ra một phòng khác. Mở phòng xong, chép link dạng meet.google.com/abc-defg-hij rồi dán vào nhé.",
    };
  }
  // Trung tâm quản lý bằng tên thật, nên giáo viên sửa tên chỉ đổi tên riêng
  // giáo viên thấy (teacher_label) — student_name giữ nguyên.
  const isTeacher = session.role === "teacher";
  if (isTeacher) setTeacherLabel(id, session.userId, studentName);
  const before = db
    .prepare(
      "SELECT meeting_url, student_user_id, student_name, subject, schedule_type, day_of_week, start_date FROM classes WHERE id = ?"
    )
    .get(id) as
    | {
        meeting_url: string | null;
        student_user_id: number | null;
        student_name: string;
        subject: string;
        schedule_type: string;
        day_of_week: number;
        start_date: string | null;
      }
    | undefined;
  // Form nào không có ô link phòng học thì giữ link cũ, đừng xoá trắng link
  // Meet mỗi lần sửa lớp.
  const nextMeetingUrl = formData.has("meeting_url") ? meetingUrl : (before?.meeting_url ?? null);
  if (!isTeacher && formData.has("customer_channel")) {
    db.prepare("UPDATE classes SET customer_channel = ?, customer_channel_note = ? WHERE id = ?").run(
      String(formData.get("customer_channel") || "").trim().slice(0, 100) || null,
      String(formData.get("customer_channel_note") || "").trim().slice(0, 200) || null,
      id
    );
  }
  if (!isTeacher && formData.has("country")) {
    db.prepare("UPDATE classes SET country = ? WHERE id = ?").run(
      canonicalCountry(String(formData.get("country") || "")),
      id
    );
  }
  // Link nhóm, SĐT, phụ huynh, link Facebook là thông tin khách do trung tâm
  // cập nhật — giáo viên không sửa (chỉ sửa lịch, tên riêng mình thấy, link Meet).
  if (!isTeacher && formData.has("messenger_url")) {
    const raw = String(formData.get("messenger_url") || "").trim().slice(0, 300);
    const messengerUrl = raw ? (/^https?:\/\//i.test(raw) ? raw : `https://${raw}`) : null;
    db.prepare(`UPDATE classes SET messenger_url = ? WHERE id = ? ${isTeacher ? "AND teacher_id = ?" : ""}`).run(
      ...([messengerUrl, id, ...(isTeacher ? [session.userId] : [])] as (string | number | null)[])
    );
  }
  const result = db
    .prepare(
      `UPDATE classes SET ${isTeacher ? "" : "student_name=?, student_phone=?, guardian_name=?, facebook_url=?, "}level=?, subject=?, language=?, schedule_type=?, day_of_week=?, start_time=?, duration_minutes=?, notes=?, meeting_url=?
       WHERE id = ? ${isTeacher ? "AND teacher_id = ?" : ""}`
    )
    .run(
      ...([
        ...(isTeacher ? [] : [studentName, studentPhone || null, guardianName || null, facebookUrl]),
        level || null,
        subject,
        language,
        scheduleType,
        dayOfWeek,
        startTime,
        durationMinutes || 60,
        notes || null,
        nextMeetingUrl,
        id,
        ...(isTeacher ? [session.userId] : []),
      ] as (string | number | null)[])
    );

  if (result.changes > 0) restartScheduleIfDayChanged(id, before, { scheduleType, dayOfWeek });

  // Thông tin khách + link nhóm là của KHÁCH, không của riêng buổi: đồng bộ cho
  // mọi buổi trong tuần của cùng khách, để giáo vụ, giáo viên và quản lý (ở bất
  // kỳ buổi nào) đều thấy cùng một SĐT, phụ huynh, Facebook và nhóm lớp.
  if (result.changes > 0 && !isTeacher) {
    const fresh = getClass(id);
    if (fresh) {
      const siblings = sameCustomerClassIds(fresh).filter((x) => x !== id);
      if (siblings.length) {
        const ph = siblings.map(() => "?").join(",");
        const teacherScope = isTeacher ? " AND teacher_id = ?" : "";
        const scopeArgs = isTeacher ? [session.userId] : [];
        db.prepare(
          `UPDATE classes SET student_phone = ?, guardian_name = ?, facebook_url = ?, messenger_url = ?${
            isTeacher ? "" : ", country = ?"
          } WHERE id IN (${ph})${teacherScope}`
        ).run(
          ...([
            fresh.student_phone,
            fresh.guardian_name,
            fresh.facebook_url,
            fresh.messenger_url ?? null,
            ...(isTeacher ? [] : [fresh.country ?? null]),
            ...siblings,
            ...scopeArgs,
          ] as (string | number | null)[])
        );
      }
    }
  }

  if (result.changes === 0) {
    return { error: "Không tìm thấy lớp học hoặc bạn không có quyền sửa" };
  }

  // Vừa gắn hoặc đổi link Google Meet: gửi link cho học viên qua email.
  const email = contactEmailOf(before?.student_user_id);
  if (nextMeetingUrl && nextMeetingUrl !== before?.meeting_url && email && before) {
    queueMail({
      to: email,
      ...meetingLinkMail({ name: before.student_name, subject, meetingUrl: nextMeetingUrl }),
      dedupKey: `meet|${id}|${nextMeetingUrl}`,
    });
  }

  revalidatePath("/admin/classes");
  revalidatePath(`/admin/classes/${id}`);
  revalidatePath("/teacher/schedule");
  revalidatePath("/teacher");
  return { success: true };
}

/**
 * Đặt tên giáo viên tự gọi học viên cho mọi buổi trong tuần của khách mà giáo
 * viên này dạy. Trùng tên thật hoặc để trống thì xoá, quay về tên thật.
 */
function setTeacherLabel(classId: number, teacherId: number, label: string): number {
  const cls = db.prepare("SELECT student_name FROM classes WHERE id = ? AND teacher_id = ?").get(classId, teacherId) as
    | { student_name: string }
    | undefined;
  if (!cls) return 0;
  const clean = label.trim().slice(0, 80);
  const value = !clean || clean === cls.student_name ? null : clean;
  const stmt = db.prepare("UPDATE classes SET teacher_label = ? WHERE id = ? AND teacher_id = ?");
  let changed = 0;
  for (const id of customerClassIds(classId)) changed += stmt.run(value, id, teacherId).changes;
  return changed;
}

/**
 * Set (or clear) a manual baseline for a package's "sessions used" — e.g.
 * entering an old class into the system that already had N sessions before
 * today. From this moment the count becomes the baseline plus whatever gets
 * checked in afterward, so it keeps counting up on its own rather than
 * freezing. `used: null` clears the baseline and reverts to the plain
 * computed count (every completed session since the package started).
 */
export async function adjustPackageUsedAction(packageId: number, used: number | null) {
  // Số tiết đã học do trung tâm cập nhật — giáo viên không sửa tay.
  await assertPackageEditor(packageId);
  if (used === null) {
    db.prepare("UPDATE packages SET used_override = NULL, used_override_set_at = NULL WHERE id = ?").run(
      packageId
    );
  } else {
    db.prepare(
      "UPDATE packages SET used_override = ?, used_override_set_at = datetime('now') WHERE id = ?"
    ).run(used, packageId);
  }
  const anyClass = db.prepare("SELECT id FROM classes WHERE package_id = ? LIMIT 1").get(packageId) as { id: number } | undefined;
  if (anyClass) autoStage(anyClass.id);
  revalidatePath("/admin/classes");
  revalidatePath("/admin/packages");
  revalidatePath("/teacher");
  revalidatePath("/teacher/schedule");
}

type PackagePlan = { packageId: number; newCourse: boolean; newCourseUsed: number; over: number };

/**
 * Ghi số buổi đăng ký / tặng / số khóa / đã học cho gói của một lớp (tạo gói
 * nếu lớp chưa có). Dùng chung cho ô "Cập nhật gói học" và nhập Excel lớp của
 * giáo viên. Gọi trong transaction.
 *
 * Tăng "Số khóa" = khách đăng ký khóa mới: số buổi đã học đếm lại cho khóa mới
 * (buổi học vượt khóa cũ chuyển sang), ngày bắt đầu khóa là hôm nay, mốc khóa
 * cũ vào lịch sử để buổi cũ giữ số cũ. Admin gõ số khác thì theo số admin gõ.
 * Không đổi khóa thì chỉ ghi mốc "đã học" khi khác số đang đếm được.
 */
function writePackageNumbers(
  classId: number,
  currentPackageId: number | null,
  o: { totalSessions: number; bonusSessions: number; courseCount: number; used: number; usedRaw: string },
  /** Các buổi khác cùng khách gắn luôn vào gói mới tạo. */
  alsoIds: number[] = []
): PackagePlan {
  type OldPkg = {
    course_count: number;
    total_sessions: number;
    bonus_sessions: number;
    used_override: number | null;
    used_override_set_at: string | null;
    override_history: string | null;
  };
  const oldPkg = currentPackageId
    ? (db
        .prepare(
          "SELECT course_count, total_sessions, bonus_sessions, used_override, used_override_set_at, override_history FROM packages WHERE id = ?"
        )
        .get(currentPackageId) as OldPkg | undefined)
    : undefined;
  const oldCounted = currentPackageId ? (getPackageProgressBatch([currentPackageId]).get(currentPackageId)?.used ?? 0) : 0;
  const newCourse = !!oldPkg && o.courseCount > oldPkg.course_count;
  const usedTyped = o.usedRaw !== "" && o.used !== oldCounted;
  const newCourseUsed = newCourse
    ? usedTyped
      ? o.used
      : Math.max(0, oldCounted - (oldPkg!.total_sessions + oldPkg!.bonus_sessions))
    : o.used;

  let packageId = currentPackageId;
  if (packageId) {
    db.prepare("UPDATE packages SET total_sessions = ?, bonus_sessions = ?, course_count = ? WHERE id = ?").run(
      o.totalSessions,
      o.bonusSessions,
      o.courseCount,
      packageId
    );
  } else {
    packageId = Number(
      db
        .prepare("INSERT INTO packages (total_sessions, bonus_sessions, course_count, started_at) VALUES (?, ?, ?, ?)")
        .run(o.totalSessions, o.bonusSessions, o.courseCount, todayISO()).lastInsertRowid
    );
    const setPkg = db.prepare("UPDATE classes SET package_id = ? WHERE id = ?");
    for (const id of new Set([classId, ...alsoIds])) setPkg.run(packageId, id);
  }
  if (newCourse && oldPkg) {
    let history: { value: number; at: string }[] = [];
    try {
      history = JSON.parse(oldPkg.override_history || "[]");
    } catch {
      history = [];
    }
    if (oldPkg.used_override != null && oldPkg.used_override_set_at) {
      history.push({ value: oldPkg.used_override, at: oldPkg.used_override_set_at });
    } else {
      history.push({ value: 0, at: "0000-00-00 00:00:00" });
    }
    db.prepare(
      "UPDATE packages SET used_override = ?, used_override_set_at = datetime('now'), override_history = ?, started_at = ? WHERE id = ?"
    ).run(newCourseUsed, JSON.stringify(history), todayISO(), packageId);
  } else {
    const counted = getPackageProgressBatch([packageId]).get(packageId)?.used ?? 0;
    if (o.used !== counted) {
      db.prepare("UPDATE packages SET used_override = ?, used_override_set_at = datetime('now') WHERE id = ?").run(
        o.used,
        packageId
      );
    }
  }
  return { packageId, newCourse, newCourseUsed, over: newCourseUsed - (o.totalSessions + o.bonusSessions) };
}

/**
 * Đăng ký / cập nhật gói học của một lớp và ghi nhận luôn học phí đã đóng.
 * Gộp ba việc admin luôn làm cùng một lúc khi khách hàng đóng tiền: số buổi
 * đã đăng ký, số buổi đã học tính tới hiện tại, và khoản thu.
 *
 * Lớp đã có gói thì cập nhật ngay trên gói đó (không tạo gói mới) để giữ
 * nguyên các lịch học khác đang dùng chung gói.
 */
export async function saveClassPackageAction(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const classId = Number(formData.get("class_id"));
  const session = await assertClassEditor(classId);
  const totalSessions = Number(formData.get("total_sessions") || 0);
  const bonusSessions = Number(formData.get("bonus_sessions") || 0);
  const courseCount = Number(formData.get("course_count") || 1);
  const usedRaw = String(formData.get("used_sessions") || "").trim();
  const amount = Number(formData.get("amount") || 0);
  const paidAt = String(formData.get("paid_at") || "");
  const note = String(formData.get("note") || "").trim();

  if (!classId || !Number.isInteger(totalSessions) || totalSessions <= 0) {
    return { error: "Vui lòng nhập số buổi đã đăng ký" };
  }
  if (!Number.isInteger(bonusSessions) || bonusSessions < 0) {
    return { error: "Số buổi tặng không hợp lệ" };
  }
  if (!Number.isInteger(courseCount) || courseCount < 1) {
    return { error: "Số khóa đã đăng ký phải từ 1 trở lên" };
  }
  // Buổi tặng cũng là buổi được học, nên mốc "đã học" tính trên tổng.
  const totalAvailable = totalSessions + bonusSessions;
  const used = usedRaw === "" ? 0 : Number(usedRaw);
  // Được nhập số đã học LỚN HƠN gói: khách học trước, đóng tiền sau (học vượt).
  if (!Number.isInteger(used) || used < 0 || used > 2000) {
    return { error: "Số buổi đã học không hợp lệ" };
  }
  if (amount < 0 || Number.isNaN(amount)) return { error: "Số tiền không hợp lệ" };
  if (amount > 0) {
    if (!MANAGE_ROLES.includes(session.role)) return { error: "Chỉ Quản lý trở lên mới ghi nhận được học phí" };
    if (!paidAt) return { error: "Vui lòng chọn ngày đóng học phí" };
  }

  const cls = db.prepare("SELECT package_id FROM classes WHERE id = ?").get(classId) as
    | { package_id: number | null }
    | undefined;
  if (!cls) return { error: "Không tìm thấy lớp học" };

  let plan!: PackagePlan;
  db.transaction(() => {
    plan = writePackageNumbers(classId, cls.package_id, { totalSessions, bonusSessions, courseCount, used, usedRaw });
    if (amount > 0) {
      db.prepare(
        "INSERT INTO payments (class_id, amount, paid_at, note, recorded_by) VALUES (?, ?, ?, ?, ?)"
      ).run(classId, amount, paidAt, note || null, session.userId);
    }
  })();

  const { newCourse, newCourseUsed, over } = plan;

  // Khách đóng tiền = chốt lớp. Trước đây chỉ đường ghi tiền ở trang Doanh thu
  // mới cộng thưởng, còn ghi ngay ở đây (đường hay dùng nhất) thì nhân viên
  // đặt hẹn mất trắng khoản thưởng.
  if (amount > 0) awardConversionForClass(classId, paidAt);
  // Học vượt gói thì tự chuyển "Đang học, chưa hoàn thành HP".
  autoStage(classId);

  revalidatePath("/admin/classes");
  revalidatePath(`/admin/classes/${classId}`);
  revalidatePath("/admin/finance");
  revalidatePath("/admin/packages");
  revalidatePath("/teacher");
  return {
    success: true,
    notice: newCourse
      ? `Đã chuyển sang khóa ${courseCount}: số buổi đã học đếm lại từ ${newCourseUsed}${
          newCourseUsed > 0 ? " (buổi học vượt khóa trước)" : ""
        }, buổi điểm danh kế tiếp là buổi ${newCourseUsed + 1}.`
      : over > 0
        ? `Khách đã học vượt ${over} tiết so với gói ${totalAvailable} tiết${
            amount > 0 ? "" : " và chưa ghi học phí"
          } — cần thu tiền / gia hạn thêm buổi. Khách hiện trong bộ lọc "Học vượt" ở trang Học viên & gói học.`
        : undefined,
  };
}

export async function setPackageAction(classId: number, totalSessions: number | null) {
  await assertClassEditor(classId);
  if (!totalSessions) {
    db.prepare("UPDATE classes SET package_id = NULL WHERE id = ?").run(classId);
  } else {
    const cls = getClass(classId);
    const carried = cls && !cls.package_id ? looseUsedCounts([cls]).get(classId) : undefined;
    const info = db
      .prepare("INSERT INTO packages (total_sessions, started_at) VALUES (?, ?)")
      .run(totalSessions, todayISO());
    db.prepare("UPDATE classes SET package_id = ? WHERE id = ?").run(info.lastInsertRowid, classId);
    carryLooseUsed(Number(info.lastInsertRowid), carried);
  }
  revalidatePath("/admin/classes");
  revalidatePath(`/admin/classes/${classId}`);
}

/** Reset the package's counting start date to today — used when a student renews/buys a new round of the same package. Resets for every class sharing this pool. */
export async function renewPackageAction(packageId: number, totalSessions: number) {
  await assertPackageEditor(packageId);
  db.prepare("UPDATE packages SET total_sessions = ?, started_at = ? WHERE id = ?").run(
    totalSessions,
    todayISO(),
    packageId
  );
  revalidatePath("/admin/classes");
}

/**
 * Gia hạn bằng cách CỘNG THÊM buổi vào gói đang học: khách học tới buổi 19/20
 * rồi đăng ký thêm 50 buổi → gói thành 19/70, còn 51 buổi. Khác "làm mới" (đếm
 * lại từ 0) ở chỗ không mất buổi khách còn dư. Ghi luôn khoản thu (nếu có) kèm
 * ảnh bill. Mọi lịch học dùng chung gói đều thấy số mới.
 */
export async function addPackageSessionsAction(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const classId = Number(formData.get("class_id"));
  const session = await assertClassEditor(classId);
  const add = Number(formData.get("add_sessions") || 0);
  const addBonus = Number(formData.get("add_bonus") || 0);
  const amount = Number(formData.get("amount") || 0);
  const paidAt = String(formData.get("paid_at") || "");
  const note = String(formData.get("note") || "").trim();
  const bill = String(formData.get("bill") || "");

  if (!Number.isInteger(add) || add <= 0 || add > 1000) return { error: "Nhập số buổi khách đăng ký thêm" };
  if (!Number.isInteger(addBonus) || addBonus < 0) return { error: "Số buổi tặng thêm không hợp lệ" };
  if (!Number.isFinite(amount) || amount < 0) return { error: "Số tiền không hợp lệ" };
  if (amount > 0) {
    if (!MANAGE_ROLES.includes(session.role)) return { error: "Chỉ Quản lý trở lên mới ghi nhận được học phí ở đây" };
    if (!paidAt) return { error: "Vui lòng chọn ngày đóng học phí" };
  }

  const cls = db.prepare("SELECT package_id, student_name, subject FROM classes WHERE id = ?").get(classId) as
    | { package_id: number | null; student_name: string; subject: string }
    | undefined;
  if (!cls) return { error: "Không tìm thấy lớp học" };
  if (!cls.package_id) return { error: "Lớp chưa có gói — đăng ký gói ở ô bên trên trước" };
  const pkg = db.prepare("SELECT total_sessions, bonus_sessions FROM packages WHERE id = ?").get(cls.package_id) as
    | { total_sessions: number; bonus_sessions: number }
    | undefined;
  if (!pkg) return { error: "Không tìm thấy gói học" };

  let paymentId: number | null = null;
  db.transaction(() => {
    // Khóa mới xếp hàng sau khóa đang học: học hết khóa này thì tự chuyển sang
    // khóa mới và đếm lại từ buổi 1 (không cộng dồn kiểu 18/40).
    db.prepare(
      `UPDATE packages SET next_sessions = next_sessions + ?, next_bonus = next_bonus + ?,
                           course_count = course_count + 1 WHERE id = ?`
    ).run(add, addBonus, cls.package_id);
    if (amount > 0) {
      paymentId = Number(
        db
          .prepare("INSERT INTO payments (class_id, amount, paid_at, note, recorded_by) VALUES (?, ?, ?, ?, ?)")
          .run(classId, amount, paidAt, note || `Gia hạn thêm ${add} buổi`, session.userId).lastInsertRowid
      );
    }
  })();

  let billError: string | null = null;
  if (paymentId && bill) {
    billError = saveBillPhoto(paymentId, bill);
  }

  logAudit(
    session,
    "hoc_phi",
    `Gia hạn ${cls.student_name} (${cls.subject}): đăng ký khóa mới ${add} buổi${addBonus ? ` + ${addBonus} tặng` : ""} (học hết khóa đang học thì đếm lại từ buổi 1)${
      amount > 0 ? `, thu ${formatVND(amount)} ngày ${paidAt}` : ""
    }`
  );
  revalidatePath("/admin/classes");
  revalidatePath(`/admin/classes/${classId}`);
  revalidatePath("/admin/finance");
  revalidatePath("/admin/lich-su-thu");
  revalidatePath("/teacher");
  if (billError) return { success: true, error: `Đã gia hạn và ghi tiền, nhưng chưa lưu được ảnh bill (${billError}).` };
  return { success: true };
}

/** Attach this class to another class's existing package pool (student who studies 2-3 buổi/tuần sharing one gói học). */
export async function sharePackageAction(classId: number, sourceClassId: number) {
  await assertClassEditor(classId);
  await assertClassEditor(sourceClassId);
  const source = db.prepare("SELECT package_id FROM classes WHERE id = ?").get(sourceClassId) as
    | { package_id: number | null }
    | undefined;
  if (!source?.package_id) return;
  // Lớp đang có gói riêng thì cả các buổi trong tuần đang dùng gói đó cùng
  // chuyển sang gói chung — không để lại buổi lẻ trừ vào gói cũ.
  const own = db.prepare("SELECT package_id FROM classes WHERE id = ?").get(classId) as { package_id: number | null } | undefined;
  if (own?.package_id) {
    db.prepare("UPDATE classes SET package_id = ? WHERE package_id = ?").run(source.package_id, own.package_id);
  } else {
    db.prepare("UPDATE classes SET package_id = ? WHERE id = ?").run(source.package_id, classId);
  }
  revalidatePath("/admin/classes", "layout");
  revalidatePath("/admin/packages");
  revalidatePath("/teacher", "layout");
}

export async function linkStudentAccountAction(classId: number, studentUserId: number | null) {
  await assertClassEditor(classId);
  db.prepare("UPDATE classes SET student_user_id = ? WHERE id = ?").run(studentUserId, classId);
  revalidatePath("/admin/classes");
  revalidatePath(`/admin/classes/${classId}`);
}

export async function assignTeacherAction(classId: number, teacherId: number | null) {
  await assertClassEditor(classId);
  applyTeacherAssignment(classId, teacherId);
}

/**
 * Giáo vụ tự sắp giáo viên cho lớp do chính mình tạo (đang chờ giáo viên):
 * giao cho mọi buổi trong tuần của khách đó còn chưa có giáo viên.
 */
export async function coordinatorAssignTeacherAction(classIds: number[], teacherId: number): Promise<{ error?: string }> {
  const session = await assertSession();
  const t = db.prepare("SELECT name FROM users WHERE id = ? AND role = 'teacher' AND active = 1").get(teacherId) as
    | { name: string }
    | undefined;
  if (!t) return { error: "Giáo viên không còn hoạt động" };
  const rows = classIds.map((id) => getClass(id)).filter((c) => !!c).map((c) => c!);
  if (!rows.length) return { error: "Không tìm thấy lớp" };
  for (const c of rows) {
    if (c.coordinator_id !== session.userId && !canEditClass(session, c.id))
      return { error: "Bạn chỉ sắp giáo viên cho lớp do chính mình tạo" };
    const cur = c.teacher_id
      ? (db.prepare("SELECT active, role FROM users WHERE id = ?").get(c.teacher_id) as { active: number; role: string } | undefined)
      : undefined;
    if (cur && cur.active && cur.role === "teacher") return { error: "Lớp này đã có giáo viên — nhờ quản lý đổi nếu cần" };
  }
  for (const c of rows) {
    if (!isTeacherAvailable(teacherId, c.day_of_week, c.start_time, c.duration_minutes, c.id) && c.schedule_type === "fixed")
      return { error: `${t.name} đã bận ${formatClassSchedule(c)} — chọn giáo viên khác hoặc nhờ quản lý` };
  }
  for (const c of rows) applyTeacherAssignment(c.id, teacherId);
  logAudit(session, "lop_hoc", `Giáo vụ sắp ${t.name} dạy ${rows[0].student_name} (${rows.map((c) => formatClassSchedule(c)).join(", ")})`);
  revalidatePath("/admin/lien-he-giao-vien");
  revalidatePath("/admin/lop-cua-toi");
  revalidatePath("/admin/tao-lop");
  return {};
}

function applyTeacherAssignment(classId: number, teacherId: number | null) {
  // Only a class that had no teacher yet counts as "được giao lớp mới" — a
  // straight swap to a different teacher on an ongoing class is a routine
  // reassignment, not a new assignment, and shouldn't notify or re-arm the
  // trial-session flag on whatever session comes next.
  const before = db.prepare("SELECT teacher_id FROM classes WHERE id = ?").get(classId) as
    | { teacher_id: number | null }
    | undefined;
  db.prepare("UPDATE classes SET teacher_id = ? WHERE id = ?").run(teacherId, classId);
  if (teacherId && !before?.teacher_id) {
    const cls = getClass(classId);
    if (cls) {
      notifyTeacherOfAssignment({
        teacherId,
        classId,
        studentName: cls.student_name,
        subject: cls.subject,
        schedules: [formatClassSchedule(cls)],
      });
    }
  }
  revalidatePath("/admin/classes");
  revalidatePath("/admin/assign");
  revalidatePath(`/admin/classes/${classId}`);
}

/**
 * Đổi trạng thái nghiệp vụ của lớp. `status` (Đang học/Tạm dừng/Đã kết thúc)
 * luôn được đặt theo stage chứ không nhận riêng, nên lịch dạy và điểm danh
 * không bao giờ lệch với trạng thái đang hiện trên màn hình.
 *
 * Ngày học lại chỉ giữ khi stage đúng là một trạng thái Tạm OFF — chuyển sang
 * trạng thái khác thì xoá luôn, khỏi còn cảnh báo mồ côi.
 */
export async function setClassStageAction(
  classId: number,
  stage: string,
  pausedUntil?: string | null,
  /** Lịch học xếp luôn lúc cho lớp học lại; bỏ trống thì giữ nguyên lịch cũ. */
  schedule?: { dayOfWeek: number; startTime: string; startDate?: string } | null
) {
  await assertClassEditor(classId);
  applyStage(classId, stage, pausedUntil);
  // Lớp Tạm OFF nhập từ Excel không có ngày/giờ. Chỉ bật lại trạng thái thôi
  // thì lớp "đang học" mà không nằm trong lịch tuần nào — giáo viên không thấy,
  // không ai điểm danh, lớp thành vô hình. Nên lúc cho học lại thì xếp lịch luôn.
  if (schedule && schedule.startTime) {
    // Chọn ngày cụ thể thì thứ lấy theo ngày đó, và lịch chỉ chạy từ ngày đó.
    const startDate = schedule.startDate && /^\d{4}-\d{2}-\d{2}$/.test(schedule.startDate) ? schedule.startDate : null;
    const dayOfWeek = startDate ? new Date(`${startDate}T00:00:00`).getDay() : schedule.dayOfWeek;
    if (!Number.isNaN(dayOfWeek)) {
      // Không ghi ngày thì học lại từ buổi kế tiếp đúng thứ đó — không để
      // trống, vì trống là tính từ ngày tạo lớp cũ: cả quãng tạm nghỉ sẽ bị
      // nhắc "quên điểm danh".
      db.prepare(
        "UPDATE classes SET schedule_type = 'fixed', day_of_week = ?, start_time = ?, start_date = ? WHERE id = ?"
      ).run(dayOfWeek, schedule.startTime, startDate ?? toISODate(nextOccurrence(dayOfWeek)), classId);
    }
  }
  revalidatePath("/admin/cham-khach");
  revalidatePath("/admin/classes");
  revalidatePath(`/admin/classes/${classId}`);
  revalidatePath("/admin/packages");
  revalidatePath("/admin");
  revalidatePath("/teacher");
  revalidatePath("/teacher/schedule");
  revalidatePath("/student");
}

/** Mọi dòng lớp của cùng khách, cùng môn (chung gói, hoặc cùng tên / tài khoản) — kể cả chính nó. */
function sameCustomerClassIds(cls: ClassRow): number[] {
  const ids = new Set(customerClassIds(cls.id));
  ids.add(cls.id);
  const key = personKey(cls);
  for (const r of db
    .prepare("SELECT id, student_name, student_user_id FROM classes WHERE subject = ? AND deleted_at IS NULL")
    .all(cls.subject) as { id: number; student_name: string; student_user_id: number | null }[])
    if (personKey(r) === key) ids.add(r.id);
  return [...ids];
}

/**
 * Gắn / sửa link nhóm lớp (Messenger, Zalo) — người đặt hẹn lập nhóm cho khách
 * xong thì dán vào. Nhân viên đặt hẹn gắn được cho khách CỦA MÌNH dù chưa được
 * cấp quyền sửa lớp, vì đây chỉ là cái link, không đụng lịch hay tiền.
 * Gắn cho mọi buổi trong tuần của cùng khách, để buổi nào giáo viên cũng gửi
 * điểm danh vào đúng nhóm.
 */
export async function setClassGroupLinkAction(classId: number, raw: string): Promise<{ error?: string }> {
  const session = await assertRole(ADMIN_AREA_ROLES);
  const cls = getClass(classId);
  if (!cls) return { error: "Không tìm thấy lớp" };
  if (!canEditClass(session, classId) && cls.coordinator_id !== session.userId) throw new ForbiddenError();
  const value = raw.trim().slice(0, 300);
  const url = value ? normalizeMeetingUrl(value) : null;
  if (value && !url) return { error: "Link chưa đúng — mở nhóm → Chia sẻ link nhóm → Sao chép rồi dán lại" };

  const ids = new Set(sameCustomerClassIds(cls));
  const up = db.prepare("UPDATE classes SET messenger_url = ? WHERE id = ?");
  db.transaction(() => ids.forEach((id) => up.run(url, id)))();
  logAudit(
    session,
    "lop_hoc",
    `${url ? "Gắn" : "Gỡ"} link nhóm lớp ${cls.subject} của ${cls.student_name}${url ? `: ${url}` : ""}`
  );
  revalidatePath("/admin/lop-cua-toi");
  revalidatePath("/admin/tao-lop");
  revalidatePath(`/admin/classes/${classId}`);
  revalidatePath("/teacher");
  revalidatePath("/teacher/hoc-vien");
  revalidatePath("/teacher/cap-nhat");
  revalidatePath("/admin/bao-cao-tuan");
  return {};
}

export async function deleteClassAction(classId: number) {
  // Xoá lớp / xoá khách do quản lý làm; giáo viên dùng "Ngừng lớp" hay "Bỏ khỏi lịch".
  const session = await assertRole(MANAGE_ROLES);
  const doomed = getClass(classId);
  const result = db
    .prepare(
      `DELETE FROM classes WHERE id = ? ${session.role === "teacher" ? "AND teacher_id = ?" : ""}`
    )
    .run(...(session.role === "teacher" ? [classId, session.userId] : [classId]));
  if (result.changes === 0 && session.role === "teacher") {
    throw new ForbiddenError("Không tìm thấy lớp học hoặc bạn không có quyền xoá");
  }
  if (result.changes > 0 && doomed) {
    logAudit(
      session,
      "lop_hoc",
      `Xoá hẳn lớp ${doomed.subject} của ${doomed.student_name} (${formatClassSchedule(doomed)})`
    );
  }
  revalidatePath("/admin/classes");
  revalidatePath("/admin/assign");
  revalidatePath("/teacher/schedule");
  revalidatePath("/teacher");
}

/**
 * Gán (hoặc gỡ) giáo vụ phụ trách cho một lớp CÓ SẴN.
 *
 * Trước đây giáo vụ chỉ được gán đúng lúc tạo lớp, nên lớp cũ và lớp nhập từ
 * Excel không bao giờ sinh thưởng. Ai được gán quyết định tiền thưởng chảy về
 * đâu, nên chỉ Quản lý trở lên được bấm, và lần nào cũng ghi nhật ký.
 */
export async function setClassCoordinatorAction(
  classId: number,
  coordinatorId: number | null
): Promise<{ movedCount: number; movedTotal: number }> {
  const session = await assertRole(MANAGE_ROLES);

  const cls = db.prepare("SELECT id, student_name FROM classes WHERE id = ?").get(classId) as
    | { id: number; student_name: string }
    | undefined;
  if (!cls) throw new ForbiddenError("Không tìm thấy lớp");

  let staffName = "không ai";
  if (coordinatorId != null) {
    const staff = db
      .prepare(
        "SELECT id, name FROM users WHERE id = ? AND role IN ('admin','manager','coordinator') AND active = 1"
      )
      .get(coordinatorId) as { id: number; name: string } | undefined;
    if (!staff) throw new ForbiddenError("Người được gán không phải nhân sự quản lý");
    staffName = staff.name;
  }

  // Khách học nhiều buổi/tuần là nhiều dòng lớp chung một gói — gán cho cả
  // khách, không phải cho riêng buổi đang mở. Chỉ gán một dòng thì buổi học
  // thử nằm ở buổi kia vẫn ghi cho người cũ.
  for (const id of customerClassIds(classId)) {
    db.prepare("UPDATE classes SET coordinator_id = ? WHERE id = ?").run(coordinatorId, id);
  }

  // Gán lại là để SỬA người nhận thưởng, nên các khoản đã ghi của khách này
  // (học thử của lớp, chốt lớp theo lớp hoặc theo gói) phải đi theo người mới.
  // Không chuyển thì chủ trung tâm tạo lớp, khách chốt, rồi mới gán nhân viên
  // → tiền vẫn nằm ở tài khoản chủ trung tâm, còn trang Thưởng không báo sót
  // vì "đã có khoản rồi".
  let moved = { n: 0, total: 0 };
  if (coordinatorId != null) {
    moved = transferClassBonuses(classId, coordinatorId);
  }
  logAudit(
    session,
    "luong",
    `Gán giáo vụ phụ trách lớp ${cls.student_name}: ${staffName}` +
      (moved.n > 0 ? ` — chuyển ${moved.n} khoản thưởng (${formatVND(moved.total)}) sang người này` : "")
  );
  revalidatePath(`/admin/classes/${classId}`);
  revalidatePath("/admin/thuong");
  return { movedCount: moved.n, movedTotal: moved.total };
}

/**
 * Ghi các khoản thưởng còn thiếu của một khách cho người phụ trách hiện tại —
 * nút trong khung "Thưởng của khách này" ở trang lớp.
 */
export async function awardMissingForClassAction(classId: number): Promise<{ trials: number; conversion: number }> {
  const session = await assertRole(MANAGE_ROLES);
  const r = awardMissingForCustomer(classId);
  const cls = getClass(classId);
  if (r.trials + r.conversion > 0) {
    logAudit(
      session,
      "luong",
      `Ghi bù thưởng cho khách ${cls?.student_name ?? `#${classId}`}: ${r.trials} học thử, ${r.conversion} chốt lớp`
    );
  }
  revalidatePath(`/admin/classes/${classId}`);
  revalidatePath("/admin/thuong");
  return r;
}

/**
 * Giáo viên tự đổi trạng thái khách của mình ngay ở trang Học viên: cho Tạm
 * OFF / Hẹn học sau, DONE, Rớt lớp, hoặc cho học lại. Các trạng
 * thái học phí (chưa đóng / chưa hoàn thành HP…) vẫn do trung tâm đặt.
 */
export async function teacherSetStageAction(
  classId: number,
  stage: string,
  pausedUntil?: string | null
): Promise<{ error?: string }> {
  const session = await assertSession();
  const cls = getClass(classId);
  if (!cls) return { error: "Không tìm thấy lớp" };
  if (!MANAGE_ROLES.includes(session.role) && cls.teacher_id !== session.userId) {
    return { error: "Bạn chỉ đổi được trạng thái khách của mình" };
  }
  if (!TEACHER_STAGES.includes(stage)) return { error: "Trạng thái không hợp lệ" };
  if (stage === cls.stage && !classStage(stage).paused) return {};
  const info = classStage(stage);
  const until = info.paused && pausedUntil && /^\d{4}-\d{2}-\d{2}$/.test(pausedUntil) ? pausedUntil : null;

  if (info.status === "active" && cls.status !== "active") {
    // Cho học lại: phải có lịch cố định (hoặc là lớp linh động), không thì lớp
    // "đang học" mà không nằm trong lịch dạy nào. Lịch chạy lại từ buổi kế tiếp
    // — quãng nghỉ không bị tính là buổi quên điểm danh.
    const rows = [classId, ...stageSiblingIds(classId)].map((id) => getClass(id)).filter((c) => !!c).map((c) => c!);
    const fixed = rows.filter((c) => c.schedule_type === "fixed" && c.day_of_week >= 0 && c.start_time);
    const flexible = rows.some((c) => c.schedule_type === "flexible");
    if (!fixed.length && !flexible) {
      return { error: "Khách chưa có lịch học — vào Cập nhật lớp, mở mục “Khách đã bỏ khỏi lịch”, bấm “+ Thêm lịch” rồi chọn Đang học" };
    }
    const today = todayISO();
    const up = db.prepare("UPDATE classes SET start_date = ? WHERE id = ?");
    for (const c of fixed) {
      up.run(c.start_date && c.start_date > today ? c.start_date : toISODate(nextOccurrence(c.day_of_week)), c.id);
    }
  }
  applyStage(classId, stage, until);
  logAudit(
    session,
    "lop_hoc",
    `GV đổi trạng thái ${cls.student_name} (${cls.subject}): ${classStage(cls.stage).label} → ${info.label}${until ? ` (dự kiến học lại ${until})` : ""}`
  );
  revalidatePath("/teacher", "layout");
  revalidatePath("/admin/classes", "layout");
  revalidatePath("/admin/packages");
  return {};
}

/**
 * Giáo viên gỡ lịch khách học thử xong mà không học tiếp: chuyển khách sang
 * "Rớt lớp" (đã kết thúc), cả các buổi khác trong tuần của khách — lịch dạy,
 * nhắc lịch, "quên điểm danh" đều thôi hiện. Lịch sử buổi học thử (và tiền
 * công 50k) vẫn giữ nguyên.
 *
 * Chỉ cho khách đang ở bước học thử, hoặc đã có buổi học thử mà chưa học buổi
 * chính thức nào — khách đã học chính thức thì cho nghỉ là việc của trung tâm.
 */
export async function teacherDropTrialAction(classId: number): Promise<{ error?: string }> {
  const session = await assertRole(["teacher"]);
  const cls = getClass(classId);
  if (!cls || cls.teacher_id !== session.userId) return { error: "Không tìm thấy lớp của bạn" };

  const ids = [classId, ...stageSiblingIds(classId)];
  const ph = ids.map(() => "?").join(",");
  const { trials, regular } = db
    .prepare(
      `SELECT SUM(CASE WHEN is_trial = 1 AND status = 'completed' THEN 1 ELSE 0 END) AS trials,
              SUM(CASE WHEN is_trial = 0 AND (status = 'completed' OR counts_as_used = 1) THEN 1 ELSE 0 END) AS regular
         FROM attendance WHERE class_id IN (${ph})`
    )
    .get(...ids) as { trials: number | null; regular: number | null };
  const eligible = TRIAL_STAGES.includes(cls.stage) || ((trials ?? 0) > 0 && !regular);
  if (!eligible) {
    return { error: "Khách đã học buổi chính thức — nhắn trung tâm để cho khách nghỉ nhé." };
  }

  const info = classStage("dropped");
  const update = db.prepare(
    "UPDATE classes SET stage = ?, status = ?, paused_until = NULL WHERE id = ? AND teacher_id = ?"
  );
  for (const id of ids) update.run(info.value, info.status, id, session.userId);
  logAudit(
    session,
    "lop_hoc",
    `Giáo viên gỡ lịch ${cls.student_name} (${cls.subject}) — học thử xong không học tiếp`
  );
  revalidateClassViews(classId);
  revalidatePath("/teacher", "layout");
  return {};
}

/**
 * Giáo viên xếp lịch theo tháng cho lớp linh động: thay toàn bộ buổi hẹn từ
 * hôm nay tới cuối tháng `month` (YYYY-MM) bằng danh sách mới. Buổi đã qua
 * giữ nguyên làm lịch sử. Buổi hẹn hiện ở "Hôm nay", nhắc lịch, trang khách,
 * và nhắc "quên điểm danh" nếu qua ngày mà chưa điểm danh.
 */
export async function savePlannedSessionsAction(
  classId: number,
  month: string,
  entries: { date: string; time: string }[]
): Promise<{ error?: string }> {
  const session = await assertRole([...MANAGE_ROLES, "teacher"]);
  const cls = getClass(classId);
  if (!cls || (session.role === "teacher" && cls.teacher_id !== session.userId)) {
    return { error: "Không tìm thấy lớp của bạn" };
  }
  if (cls.schedule_type !== "flexible") return { error: "Chỉ xếp lịch tháng cho lớp linh động" };
  if (!/^\d{4}-\d{2}$/.test(month)) return { error: "Tháng không hợp lệ" };

  const today = todayISO();
  const clean = new Map<string, string>();
  for (const e of entries) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date) || !e.date.startsWith(month) || e.date < today) continue;
    if (Number.isNaN(new Date(`${e.date}T00:00:00`).getTime())) continue;
    if (!/^\d{2}:\d{2}$/.test(e.time)) return { error: `Chọn giờ học cho ngày ${e.date.split("-").reverse().join("/")}` };
    clean.set(e.date, e.time);
  }

  db.transaction(() => {
    db.prepare(
      "DELETE FROM planned_sessions WHERE class_id = ? AND session_date LIKE ? AND session_date >= ?"
    ).run(classId, `${month}-%`, today);
    const ins = db.prepare("INSERT INTO planned_sessions (class_id, session_date, start_time) VALUES (?, ?, ?)");
    for (const [date, time] of clean) ins.run(classId, date, time);
  })();

  logAudit(session, "lop_hoc", `Xếp lịch tháng ${month.slice(5)}/${month.slice(0, 4)} cho ${cls.student_name}: ${clean.size} buổi`);
  revalidatePath("/teacher", "layout");
  revalidatePath("/admin");
  revalidatePath(`/admin/classes/${classId}`);
  revalidatePath("/student");
  return {};
}

/**
 * Đánh dấu tay "đã đóng tiền" (hoặc bỏ đánh dấu) — cho lớp cũ thu tiền ngoài
 * hệ thống. Áp cho mọi buổi trong tuần của cùng khách, cùng môn. Lớp đã đánh
 * dấu thôi bị nhắc "chưa đóng học phí" và rời trang Chăm khách.
 */
export async function markClassPaidAction(classId: number, paid: boolean): Promise<{ error?: string }> {
  const session = await assertRole(MANAGE_ROLES);
  const cls = getClass(classId);
  if (!cls) return { error: "Không tìm thấy lớp" };
  const ids = [classId, ...listSiblingClasses(cls).filter((s) => s.subject === cls.subject).map((s) => s.id)];
  const update = db.prepare("UPDATE classes SET paid_marked_at = ? WHERE id = ?");
  for (const id of ids) update.run(paid ? todayISO() : null, id);
  logAudit(
    session,
    "lop_hoc",
    `${paid ? "Đánh dấu đã đóng tiền" : "Bỏ đánh dấu đã đóng tiền"}: ${cls.student_name} (${cls.subject})`
  );
  revalidatePath("/admin/cham-khach");
  revalidatePath("/admin/classes");
  revalidatePath(`/admin/classes/${classId}`);
  revalidatePath("/admin", "layout");
  return {};
}

/**
 * Thực tập sinh tự đánh dấu khách học thử xong mà KHÔNG học / hẹn học sau,
 * ngay ở trang Lớp của tôi — không cần quyền "Được sửa lớp học". Chỉ với lớp
 * của chính mình và chỉ hai trạng thái này (các bước khác vẫn qua Quản lý hoặc
 * tự động khi thu tiền). Đổi luôn các buổi khác trong tuần của cùng khách.
 */
export async function coordinatorSetStageAction(
  classId: number,
  stage: "not_studying" | "study_later" | "paused" | "studying" | "done",
  pausedUntil?: string | null
): Promise<{ error?: string }> {
  const session = await assertSession();
  if (!["not_studying", "study_later", "paused", "studying", "done"].includes(stage)) return { error: "Trạng thái không hợp lệ" };
  const cls = getClass(classId);
  if (!cls) return { error: "Không tìm thấy lớp" };
  const own = session.role === "coordinator" && cls.coordinator_id === session.userId;
  if (!own && !canEditClass(session, classId)) return { error: "Bạn chỉ đổi được khách do chính mình đặt hẹn" };
  const info = classStage(stage);
  const ids = [classId, ...stageSiblingIds(classId)];
  const until = info.paused && pausedUntil && /^\d{4}-\d{2}-\d{2}$/.test(pausedUntil) ? pausedUntil : null;

  if (stage === "studying") {
    // Cho học lại: lớp phải có lịch cố định, không thì "đang học" mà không nằm
    // trong lịch dạy nào. Lịch chạy lại từ buổi kế tiếp — không tính quãng nghỉ
    // là buổi quên điểm danh.
    const rows = ids.map((id) => getClass(id)).filter((c) => !!c).map((c) => c!);
    const fixed = rows.filter((c) => c.schedule_type === "fixed" && c.day_of_week >= 0 && c.start_time);
    if (!fixed.length) {
      return { error: "Lớp chưa có lịch học — nhờ giáo viên vào Cập nhật lớp thêm lịch, hoặc báo quản lý xếp lịch" };
    }
    const up = db.prepare("UPDATE classes SET stage = 'studying', status = 'active', paused_until = NULL, start_date = ? WHERE id = ?");
    const today = todayISO();
    for (const c of fixed) {
      const next = toISODate(nextOccurrence(c.day_of_week));
      up.run(c.start_date && c.start_date > today ? c.start_date : next, c.id);
    }
  } else {
    // Tạm OFF / không học: chỉ đổi trạng thái — lớp rời lịch dạy, còn điểm
    // danh, học phí, gói học giữ nguyên để xem lại và học tiếp sau này.
    const update = db.prepare("UPDATE classes SET stage = ?, status = ?, paused_until = ? WHERE id = ?");
    for (const id of ids) update.run(info.value, info.status, until, id);
  }
  logAudit(
    session,
    "lop_hoc",
    `Đổi trạng thái ${cls.student_name} (${cls.subject}) → ${info.label}${until ? ` (dự kiến học lại ${until})` : ""}`
  );
  revalidatePath("/admin/lop-cua-toi");
  revalidatePath("/admin/classes");
  revalidatePath(`/admin/classes/${classId}`);
  revalidatePath("/teacher");
  revalidatePath("/teacher/schedule");
  revalidatePath("/student");
  return {};
}

/**
 * Giáo viên tự rà và cập nhật thông tin một khách của mình (trang "Cập nhật
 * lớp"), theo đúng các cột file Excel của trung tâm: mã HV, lịch 1–3 + giờ,
 * khóa thứ mấy, số tiết đăng ký / đã học, trạng thái (kể cả Tạm OFF), link
 * nhóm lớp. Mỗi lần lưu ghi nhật ký để quản lý đối chiếu.
 */
export async function teacherSaveClassInfoAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const session = await assertSession();
  const ids = formData
    .getAll("class_ids")
    .map(Number)
    .filter((n) => n > 0);
  if (!ids.length) return { error: "Dữ liệu không hợp lệ" };
  const rows = db
    .prepare(`SELECT * FROM classes WHERE id IN (${ids.map(() => "?").join(",")})`)
    .all(...ids) as ClassRow[];
  const isTeacher = session.role === "teacher";
  if (
    rows.length !== ids.length ||
    rows.some((r) => (isTeacher ? r.teacher_id !== session.userId : !canEditClass(session, r.id)))
  ) {
    return { error: "Bạn chỉ cập nhật được lớp mình phụ trách" };
  }
  const main = rows.find((r) => r.id === Number(formData.get("main_id"))) ?? rows[0];
  const changes: string[] = [];

  // --- Lịch học: sửa buổi có sẵn, bỏ buổi, thêm buổi ---
  const slotIds = formData.getAll("slot_id").map(String);
  const slotDays = formData.getAll("slot_day").map(Number);
  const slotTimes = formData.getAll("slot_time").map((t) => String(t).trim());
  const removeIds = formData
    .getAll("remove_id")
    .map(Number)
    .filter((id) => ids.includes(id));
  const wanted = slotIds.map((sid, i) => ({ sid, day: slotDays[i], time: slotTimes[i] }));
  if (wanted.some((w) => Number.isNaN(w.day) || w.day < 0 || w.day > 6 || !/^\d{2}:\d{2}$/.test(w.time))) {
    return { error: "Mỗi lịch cần chọn đủ thứ và giờ học" };
  }
  const keys = wanted.map((w) => `${w.day}|${w.time}`);
  if (new Set(keys).size !== keys.length) return { error: "Có hai lịch trùng thứ và giờ" };
  if (rows.some((r) => r.schedule_type === "fixed") && wanted.length === 0 && removeIds.length) {
    return { error: "Lớp phải còn ít nhất một lịch học (lớp nghỉ thì chọn trạng thái Tạm OFF / Không học)" };
  }

  // --- Gói học ---
  const totalRaw = String(formData.get("total_sessions") || "").trim();
  const usedRaw = String(formData.get("used_sessions") || "").trim();
  const courseRaw = String(formData.get("course_count") || "").trim();
  // Khóa, số tiết ĐK, đã học, tên, mã HV, link nhóm, link Facebook do trung tâm
  // cập nhật — giáo viên chỉ sửa lịch và trạng thái, gửi lên cũng bỏ qua.
  const total = isTeacher || totalRaw === "" ? null : Number(totalRaw);
  const used = isTeacher || usedRaw === "" ? null : Number(usedRaw);
  const course = isTeacher || courseRaw === "" ? null : Number(courseRaw);
  if (total !== null && (!Number.isInteger(total) || total < 1 || total > 500)) return { error: "Số tiết đăng ký không hợp lệ" };
  if (course !== null && (!Number.isInteger(course) || course < 1 || course > 50)) return { error: "Khóa học không hợp lệ" };
  if (used !== null && (!Number.isInteger(used) || used < 0)) return { error: "Số tiết đã học không hợp lệ" };

  const stage = String(formData.get("stage") || main.stage);
  if (!CLASS_STAGES.some((s) => s.value === stage)) return { error: "Trạng thái không hợp lệ" };
  if (isTeacher && stage !== main.stage && !TEACHER_STAGES.includes(stage)) {
    return { error: "Trạng thái này do trung tâm đặt — giáo viên chọn Đang học, Tạm OFF, Hẹn học sau, DONE hoặc Rớt lớp" };
  }
  // Lớp Tạm OFF nhập từ file thường chưa có lịch: cho học lại mà không xếp lịch
  // thì lớp không nằm trong lịch dạy nào, không ai điểm danh được.
  if (classStage(stage).status === "active" && classStage(main.stage).status !== "active" && wanted.length === 0) {
    return { error: "Lớp học lại cần có lịch — bấm “+ Thêm lịch” chọn thứ và giờ (hoặc giữ Tạm OFF)" };
  }
  // Lớp chưa có lịch cố định (linh động / Tạm OFF nhập từ file): lịch đầu tiên
  // giáo viên thêm sẽ gắn thẳng vào lớp đó, các lịch sau mới thành buổi mới.
  const keepsFixed = rows.some((r) => r.schedule_type === "fixed" && !removeIds.includes(r.id));
  const firstNew = keepsFixed ? undefined : wanted.find((w) => w.sid === "new");
  const converted = firstNew ? { day: firstNew.day, time: firstNew.time } : null;
  if (firstNew) firstNew.sid = "converted";
  const pausedUntil = String(formData.get("paused_until") || "").trim() || null;

  const linkRaw = String(formData.get("messenger_url") || "").trim().slice(0, 300);
  const link = linkRaw ? normalizeMeetingUrl(linkRaw) : null;
  if (linkRaw && !link) return { error: "Link nhóm chưa đúng — mở nhóm → Chia sẻ link → Sao chép rồi dán lại" };
  let code = String(formData.get("code") || "").trim().toUpperCase().slice(0, 30);
  // Để trống Mã HV thì tự cấp mã theo môn (VD P2612003) — không ai phải tự nghĩ mã.
  if (!isTeacher && formData.has("code") && !code) code = rows.find((r) => r.code)?.code || nextClassCode(main.subject);
  // Link Facebook cá nhân của khách (dán link hoặc gõ tên tài khoản Facebook).
  const personalRaw = String(formData.get("facebook_url") || "").trim().slice(0, 300);
  const personal = personalRaw ? normalizeFacebookUrl(personalRaw) : null;
  // Tên theo đúng quy ước file trung tâm: có tên bé thì tên bé là tên học viên,
  // "Tên HV / Phụ huynh" là phụ huynh; không có tên bé thì đó là tên học viên.
  const customer = String(formData.get("customer") || "").trim().slice(0, 120);
  const child = String(formData.get("child") || "").trim().slice(0, 120);
  const hasNames = !isTeacher && formData.has("customer");
  if (hasNames && !customer && !child) return { error: "Cần có tên học viên / phụ huynh" };
  const nextStudent = child || customer;
  const nextGuardian = child && customer && customer !== child ? customer : null;

  let scheduleChanged = false;
  db.transaction(() => {
    if (converted) {
      db.prepare(
        "UPDATE classes SET schedule_type = 'fixed', day_of_week = ?, start_time = ?, start_date = ? WHERE id = ?"
      ).run(converted.day, converted.time, toISODate(nextOccurrence(converted.day)), main.id);
      changes.push(`xếp lịch ${DAY_LABELS[converted.day]} ${converted.time}`);
      scheduleChanged = true;
    }
    // Sửa ngày / giờ các buổi đang có.
    for (const w of wanted) {
      if (w.sid === "new") continue;
      const r = rows.find((x) => x.id === Number(w.sid));
      if (!r) continue;
      if (r.schedule_type === "fixed" && r.day_of_week === w.day && r.start_time === w.time) continue;
      db.prepare("UPDATE classes SET schedule_type = 'fixed', day_of_week = ?, start_time = ? WHERE id = ?").run(
        w.day,
        w.time,
        r.id
      );
      restartScheduleIfDayChanged(r.id, r, { scheduleType: "fixed", dayOfWeek: w.day });
      changes.push(`lịch ${formatClassSchedule(r)} → ${DAY_LABELS[w.day]} ${w.time}`);
      scheduleChanged = true;
    }

    // Gói: lớp chưa có gói mà giáo viên ghi số tiết thì tạo gói chung cho mọi buổi.
    let packageId = main.package_id ?? rows.find((r) => r.package_id)?.package_id ?? null;
    if (!packageId && total) {
      const carried = looseUsedCounts([main]).get(main.id);
      packageId = Number(
        db
          .prepare("INSERT INTO packages (total_sessions, course_count, started_at) VALUES (?, ?, ?)")
          .run(total, course ?? 1, todayISO()).lastInsertRowid
      );
      const setPkg = db.prepare("UPDATE classes SET package_id = ? WHERE id = ?");
      for (const r of rows) setPkg.run(packageId, r.id);
      carryLooseUsed(packageId, carried);
      changes.push(`tạo gói ${total} tiết`);
    }
    if (packageId) {
      const pkg = db.prepare("SELECT total_sessions, course_count FROM packages WHERE id = ?").get(packageId) as {
        total_sessions: number;
        course_count: number;
      };
      if (total && total !== pkg.total_sessions) {
        db.prepare("UPDATE packages SET total_sessions = ? WHERE id = ?").run(total, packageId);
        changes.push(`số tiết ĐK ${pkg.total_sessions} → ${total}`);
      }
      if (course && course !== pkg.course_count) {
        db.prepare("UPDATE packages SET course_count = ? WHERE id = ?").run(course, packageId);
        changes.push(`khóa ${pkg.course_count} → ${course}`);
      }
      const counted = getPackageProgressBatch([packageId]).get(packageId)?.used ?? 0;
      if (used !== null && used !== counted) {
        db.prepare("UPDATE packages SET used_override = ?, used_override_set_at = datetime('now') WHERE id = ?").run(
          used,
          packageId
        );
        changes.push(`đã học ${counted} → ${used}`);
      }
    }

    const setAll = (sql: string, ...vals: (string | null)[]) => {
      const st = db.prepare(sql);
      for (const r of rows) st.run(...vals, r.id);
    };
    if (!isTeacher && formData.has("messenger_url") && (link ?? null) !== (main.messenger_url ?? null)) {
      setAll("UPDATE classes SET messenger_url = ? WHERE id = ?", link);
      changes.push(link ? "gắn link nhóm" : "gỡ link nhóm");
    }
    const oldPersonal = rows.find((r) => r.facebook_url)?.facebook_url ?? null;
    if (!isTeacher && formData.has("facebook_url") && (personal ?? null) !== oldPersonal) {
      setAll("UPDATE classes SET facebook_url = ? WHERE id = ?", personal);
      changes.push(personal ? "gắn link Facebook khách" : "gỡ link Facebook khách");
    }
    // Mã HV cũng là khoá khớp lớp khi nhập lại file Excel của trung tâm.
    const oldCode = rows.find((r) => r.code)?.code ?? null;
    if (!isTeacher && formData.has("code") && (code || null) !== oldCode) {
      setAll("UPDATE classes SET code = ? WHERE id = ?", code || null);
      changes.push(`mã HV ${oldCode ?? "(trống)"} → ${code || "(trống)"}`);
    }
    if (hasNames && (nextStudent !== main.student_name || nextGuardian !== (main.guardian_name ?? null))) {
      setAll("UPDATE classes SET student_name = ?, guardian_name = ? WHERE id = ?", nextStudent, nextGuardian);
      changes.push(
        `tên ${main.guardian_name ? `${main.guardian_name} / ` : ""}${main.student_name} → ${nextGuardian ? `${nextGuardian} / ` : ""}${nextStudent}`
      );
    }
  })();

  // Bỏ buổi: buổi đã từng điểm danh thì chỉ ngừng (giữ sổ sách), chưa thì xoá.
  for (const id of removeIds) {
    const attended = (db.prepare("SELECT COUNT(*) AS c FROM attendance WHERE class_id = ?").get(id) as { c: number }).c;
    const r = rows.find((x) => x.id === id)!;
    if (attended > 0) await endWeeklySlotAction(id, true);
    else await removeWeeklySlotAction(id);
    changes.push(`bỏ lịch ${formatClassSchedule(r)}`);
    scheduleChanged = true;
  }
  // Thêm buổi mới (chép thông tin từ buổi chính).
  const anchorId = converted
    ? main.id
    : rows.find((r) => r.schedule_type === "fixed" && !removeIds.includes(r.id))?.id;
  for (const w of wanted.filter((x) => x.sid === "new")) {
    if (!anchorId) break;
    const fd = new FormData();
    fd.set("class_id", String(anchorId));
    fd.set("day_of_week", String(w.day));
    fd.set("start_time", w.time);
    fd.set("duration_minutes", String(main.duration_minutes || 60));
    const res = await addWeeklySlotAction({}, fd);
    if (res.error) return { error: `${DAY_LABELS[w.day]} ${w.time}: ${res.error}` };
    changes.push(`thêm lịch ${DAY_LABELS[w.day]} ${w.time}`);
    scheduleChanged = true;
  }

  if (stage !== main.stage) {
    applyStage(main.id, stage, pausedUntil);
    // Mọi buổi trên thẻ là của cùng một khách: đổi trạng thái thì đổi hết, kể cả
    // buổi đang lệch trạng thái (VD một dòng Rớt lớp, một dòng Đang học).
    const info = classStage(stage);
    const setStage = db.prepare("UPDATE classes SET stage = ?, status = ?, paused_until = ? WHERE id = ? AND stage <> ?");
    for (const r of rows) {
      if (r.id !== main.id && !removeIds.includes(r.id)) setStage.run(info.value, info.status, info.paused ? pausedUntil : null, r.id, info.value);
    }
    changes.push(`trạng thái ${classStage(main.stage).label} → ${classStage(stage).label}`);
  } else if (classStage(stage).paused && pausedUntil !== (main.paused_until ?? null)) {
    db.prepare("UPDATE classes SET paused_until = ? WHERE id = ?").run(pausedUntil, main.id);
  }

  const mark = db.prepare(
    `UPDATE classes SET info_checked_at = datetime('now')${scheduleChanged ? ", schedule_fixed_at = datetime('now')" : ""}
      WHERE (id = ? OR (package_id IS NOT NULL AND package_id = (SELECT package_id FROM classes WHERE id = ?)))`
  );
  for (const r of rows) mark.run(r.id, r.id);

  logAudit(
    session,
    "lop_hoc",
    `GV cập nhật thông tin ${main.student_name} (${main.subject})${changes.length ? ": " + changes.join("; ") : " — xác nhận đúng"}`
  );
  autoStage(main.id);
  revalidateClassViews(main.id);
  revalidatePath("/teacher/cap-nhat");
  return { success: true };
}

/**
 * Gộp lớp `classId` vào khách của lớp `targetId`: hai dòng lớp đang ghi thành
 * hai khách (khác tên) nhưng thật ra là một khách học nhiều buổi/tuần. Lớp này
 * (và các buổi chung gói với nó) lấy thông tin khách, trạng thái và gói học
 * của lớp đích; điểm danh và học phí đã ghi vẫn nằm nguyên trên từng buổi.
 */
export async function mergeClassIntoAction(
  classId: number,
  targetId: number,
  /** Các buổi khác của cùng khách (khách chưa có gói thì không tự tìm ra được). */
  alsoIds: number[] = []
): Promise<{ error?: string }> {
  const session = await assertSession();
  if (classId === targetId) return { error: "Chọn một lớp khác" };
  const src = getClass(classId);
  const dst = getClass(targetId);
  if (!src || !dst) return { error: "Không tìm thấy lớp" };
  // Giáo viên gộp được các khách của chính mình (một khách bị ghi thành nhiều
  // thẻ); gộp khách của giáo viên khác là việc của quản lý.
  const isTeacher = session.role === "teacher";
  const mine = (c: ClassRow) => !isTeacher || c.teacher_id === session.userId;
  // Mọi buổi của khách này — chưa có gói thì nhận theo người + phụ huynh + môn (listPackageSlots).
  // Giáo viên chỉ kéo theo buổi của chính mình (khách trùng tên của giáo viên khác không đụng tới).
  const moving = [
    ...new Set([
      ...customerClassIds(classId).filter((id) => {
        const c = getClass(id);
        return !!c && mine(c);
      }),
      ...listPackageSlots(src).filter(mine).map((c) => c.id),
      ...alsoIds,
    ]),
  ];
  const targetIds = [...new Set([...customerClassIds(targetId), ...listPackageSlots(dst).filter(mine).map((c) => c.id)])];
  if (isTeacher) {
    const own = (id: number) => getClass(id)?.teacher_id === session.userId;
    if (![classId, targetId, ...moving].every(own)) return { error: "Chỉ gộp được khách của chính bạn" };
  } else if (!MANAGE_ROLES.includes(session.role) || !canEditClass(session, classId) || !canEditClass(session, targetId)) {
    return { error: "Chỉ quản lý được gộp lớp" };
  }
  if (targetIds.some((id) => moving.includes(id))) return { error: "Hai lớp này đã là một khách" };

  // Buổi trùng đúng thứ + giờ với một buổi khách đã có (cùng một lịch bị nhập
  // hai lần): gộp vào thì thẻ có hai lịch giống hệt, lưu bị báo trùng. Ngừng
  // buổi đó (giữ điểm danh / học phí đã ghi), lịch chỉ còn một.
  const slotKey = (c: ClassRow) => (c.schedule_type === "fixed" && c.status !== "ended" ? `${c.day_of_week}|${c.start_time}` : "");
  const taken = new Set(
    targetIds
      .map((id) => getClass(id))
      .map((c) => (c ? slotKey(c) : ""))
      .filter(Boolean)
  );
  const dupSlots: ClassRow[] = [];
  for (const id of moving) {
    const c = getClass(id);
    const k = c ? slotKey(c) : "";
    if (!c || !k) continue;
    if (taken.has(k)) dupSlots.push(c);
    else taken.add(k);
  }
  // Mã HV của thẻ bị gộp nhớ lại làm mã phụ — nhập lại file Excel có mã cũ vẫn khớp khách này.
  const aliases = [
    ...new Set(
      [dst.alias_codes, src.alias_codes, src.code]
        .flatMap((v) => (v || "").split(","))
        .map((v) => v.trim().toUpperCase())
        .filter((v) => v && v !== (dst.code ?? "").toUpperCase())
    ),
  ].join(",") || null;

  db.transaction(() => {
    // Gói: dùng gói của lớp đích; lớp đích chưa có gói mà lớp này có thì cả
    // khách dùng chung gói của lớp này.
    let packageId = dst.package_id;
    if (!packageId && src.package_id) {
      packageId = src.package_id;
      const setPkg = db.prepare("UPDATE classes SET package_id = ? WHERE id = ?");
      for (const id of targetIds) setPkg.run(packageId, id);
    }
    const up = db.prepare(
      `UPDATE classes SET student_name = ?, guardian_name = ?, student_phone = ?, facebook_url = ?, student_user_id = ?,
              code = ?, messenger_url = ?, coordinator_id = ?, country = ?, customer_channel = ?, customer_channel_note = ?,
              teacher_label = ?, package_id = ?,
              -- Buổi đã "Ngừng" của khách giữ nguyên là ngừng, không bị gộp bật lại.
              stage = CASE WHEN status = 'ended' THEN stage ELSE ? END,
              status = CASE WHEN status = 'ended' THEN status ELSE ? END,
              paused_until = CASE WHEN status = 'ended' THEN paused_until ELSE ? END
        WHERE id = ?`
    );
    for (const id of moving) {
      up.run(
        dst.student_name,
        dst.guardian_name,
        dst.student_phone ?? src.student_phone,
        dst.facebook_url ?? src.facebook_url,
        dst.student_user_id ?? src.student_user_id,
        dst.code ?? src.code,
        dst.messenger_url ?? src.messenger_url ?? null,
        dst.coordinator_id ?? src.coordinator_id,
        dst.country ?? src.country ?? null,
        dst.customer_channel ?? src.customer_channel ?? null,
        dst.customer_channel_note ?? src.customer_channel_note ?? null,
        dst.teacher_id === src.teacher_id ? dst.teacher_label : src.teacher_label,
        packageId,
        dst.stage,
        dst.status,
        dst.paused_until,
        id
      );
    }
    const setAlias = db.prepare("UPDATE classes SET alias_codes = ? WHERE id = ?");
    for (const id of new Set([...moving, ...targetIds])) setAlias.run(aliases, id);
    const endDup = db.prepare(
      "UPDATE classes SET stage = 'not_studying', status = 'ended', paused_until = NULL, merged_into = ? WHERE id = ?"
    );
    for (const c of dupSlots) endDup.run(targetId, c.id);
  })();

  logAudit(
    session,
    "lop_hoc",
    `Gộp lớp ${src.student_name} (${formatClassSchedule(src)}) vào khách ${dst.student_name} (${formatClassSchedule(dst)})` +
      (dupSlots.length ? ` — bỏ ${dupSlots.length} lịch trùng (${dupSlots.map((c) => formatClassSchedule(c)).join(", ")})` : "")
  );
  revalidateClassViews(classId);
  revalidateClassViews(targetId);
  revalidatePath("/admin/lop-cua-toi");
  return {};
}

/** Các dòng lớp giáo viên / người sửa lớp được đụng tới (giáo viên: chỉ lớp của mình). */
async function assertOwnClasses(ids: number[]) {
  const session = await assertSession();
  if (!ids.length) throw new ForbiddenError("Dữ liệu không hợp lệ");
  const rows = db
    .prepare(`SELECT * FROM classes WHERE id IN (${ids.map(() => "?").join(",")})`)
    .all(...ids) as ClassRow[];
  const ok =
    rows.length === ids.length &&
    rows.every((r) => (session.role === "teacher" ? r.teacher_id === session.userId : canEditClass(session, r.id)));
  if (!ok) throw new ForbiddenError("Bạn chỉ thao tác được với lớp mình phụ trách");
  return { session, rows };
}

/** Khôi phục khách đã xoá về đúng trạng thái trước khi xoá. */
export async function restoreCustomerAction(ids: number[]): Promise<{ error?: string }> {
  const { session, rows } = await assertOwnClasses(ids);
  const up = db.prepare(
    `UPDATE classes SET stage = ?, status = ?, start_date = ?, deleted_at = NULL, deleted_by = NULL, deleted_prev_stage = NULL
      WHERE id = ?`
  );
  const today = todayISO();
  for (const r of rows) {
    if (!r.deleted_at) continue;
    const info = classStage(r.deleted_prev_stage || "studying");
    // Lớp quay lại lịch thì chạy từ buổi kế tiếp — quãng đã xoá không tính là quên điểm danh.
    const start =
      info.status === "active" && r.schedule_type === "fixed" && r.day_of_week >= 0 && !(r.start_date && r.start_date > today)
        ? toISODate(nextOccurrence(r.day_of_week))
        : r.start_date;
    up.run(info.value, info.status, start, r.id);
  }
  logAudit(session, "lop_hoc", `Khôi phục khách ${rows[0].student_name} (${rows[0].subject})`);
  revalidateClassViews(rows[0].id);
  revalidatePath("/teacher/cap-nhat");
  revalidatePath("/teacher/hoc-vien");
  return {};
}

/** Bỏ khách khỏi lịch dạy (Tạm OFF): giữ nguyên mọi thứ, chọn lại Đang học là vào lịch. */
/**
 * Giáo viên bấm "Bỏ khỏi lịch": khách chuyển "Không học" và trả về trung tâm
 * (bỏ giáo viên khỏi lớp) — hết nằm trong lịch / danh sách của giáo viên. Lịch
 * sử điểm danh và tiền công đã dạy vẫn giữ (ghi theo từng buổi). Học lại thì
 * quản lý đổi trạng thái và giao lại giáo viên ở trang lớp.
 */
export async function teacherPauseCustomerAction(ids: number[]): Promise<{ error?: string }> {
  const { session, rows } = await assertOwnClasses(ids);
  const up = db.prepare("UPDATE classes SET stage = 'not_studying', status = 'ended', teacher_id = NULL WHERE id = ?");
  db.transaction(() => {
    for (const r of rows) up.run(r.id);
  })();
  logAudit(
    session,
    "lop_hoc",
    `GV ${session.name} bỏ khách ${rows[0].student_name} (${rows[0].subject}) khỏi lịch — chuyển "Không học", trả lớp về trung tâm`
  );
  revalidateClassViews(rows[0].id);
  revalidatePath("/teacher/cap-nhat");
  return {};
}

/**
 * Chốt mức lương giáo viên (mức 60 phút) cho lớp — bấm ở khung Gói học & học
 * phí. Áp cho mọi lịch trong tuần dùng chung gói. `rate60` null = bỏ chốt,
 * quay về mức chung của giáo viên. Buổi 45/30 phút tự tra bảng lương.
 */
export async function setClassTeacherRateAction(classId: number, rate60: number | null): Promise<{ error?: string }> {
  const session = await assertRole(MANAGE_ROLES);
  const rate = rate60 == null ? null : Math.round(rate60);
  if (rate != null && (rate < 10000 || rate > 5000000)) return { error: "Mức lương không hợp lệ" };
  const ids = customerClassIds(classId);
  if (!ids.length) return { error: "Không tìm thấy lớp" };
  const upd = db.prepare("UPDATE classes SET teacher_rate60 = ? WHERE id = ?");
  for (const id of ids) upd.run(rate, id);
  const c = db.prepare("SELECT student_name FROM classes WHERE id = ?").get(classId) as { student_name: string };
  logAudit(session, "luong", `Chốt lương GV lớp ${c.student_name}: ${rate == null ? "theo mức chung của GV" : `${rate.toLocaleString("vi-VN")}đ/60 phút`}`);
  revalidatePath(`/admin/classes/${classId}`);
  revalidatePath("/admin/payroll");
  revalidatePath("/teacher/earnings");
  return {};
}

export interface ClassExcelReport {
  error?: string;
  dryRun?: boolean;
  rows?: number;
  changes?: { sheet: string; row: number; id: number | null; name: string; items: string[] }[];
  errors?: { sheet: string; row: number; message: string }[];
  applied?: number;
}

/**
 * Nhập lại file Excel "Lớp của giáo viên" (lib/class-excel.ts) — mỗi học viên
 * một dòng. So từng dòng với dữ liệu hiện tại, liệt kê thay đổi (xem trước),
 * bấm "Cập nhật" mới ghi. Dòng có lỗi bỏ qua, các dòng khác vẫn ghi.
 *
 * Ô "Lịch học" là danh sách buổi: buổi trùng thứ + giờ giữ nguyên, buổi đổi
 * giờ thì sửa buổi cũ, ghi thêm thì thêm buổi, xoá đi thì ngừng buổi (giữ
 * lịch sử điểm danh), "Linh động" thì lớp hẹn từng buổi.
 */
export async function importTeacherClassesAction(_prev: ClassExcelReport, formData: FormData): Promise<ClassExcelReport> {
  const session = await assertRole(MANAGE_ROLES);
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Chọn file Excel (.xlsx) đã xuất từ trang Giáo viên" };
  const dryRun = formData.get("commit") !== "1";

  let rows: ClassXlsxRow[];
  try {
    rows = await readTeacherClassesXlsx(Buffer.from(await file.arrayBuffer()));
  } catch (e) {
    return { error: `Không đọc được file: ${e instanceof Error ? e.message : "lỗi lạ"}` };
  }
  if (!rows.length) return { error: "Không thấy dòng nào có cột “ID lớp” — dùng đúng file xuất từ trang Giáo viên" };

  const errors: NonNullable<ClassExcelReport["errors"]> = [];
  const changes: NonNullable<ClassExcelReport["changes"]> = [];
  const stageByLabel = new Map(CLASS_STAGES.map((s) => [s.label.toLowerCase(), s.value]));
  const intOrNull = (v: string) => (v.trim() === "" ? null : Number(v.replace(/[^\d-]/g, "")));
  const slotLabel = (s: { day: number; time: string }) => `${DAY_LABELS[s.day]} ${s.time}`;

  type Plan = {
    r: ClassXlsxRow;
    list: ClassRow[];
    main: ClassRow;
    items: string[];
    names: { student: string; guardian: string | null } | null;
    link: { value: string | null } | null;
    duration: number | null;
    stage: string | null;
    // Lịch: buổi giữ / đổi giờ / ngừng / thêm; flexible = chuyển cả khách sang hẹn từng buổi.
    slots: { update: { id: number; day: number; time: string }[]; stop: number[]; add: { day: number; time: string }[]; flexible: boolean } | null;
    pkg: { total: number; used: number; bonus: number; course: number; usedRaw: string } | null;
    mergeTo: number | null;
  };
  const plans: Plan[] = [];

  for (const r of rows) {
    const fail = (message: string) => errors.push({ sheet: r.sheet, row: r.row, message });
    const ids = r.id
      .split(/[,;\s]+/)
      .map(Number)
      .filter((n) => Number.isInteger(n) && n > 0);
    const list = ids.map((id) => getClass(id)).filter((c): c is NonNullable<typeof c> => !!c);
    if (!ids.length || list.length !== ids.length) {
      fail(`Không tìm thấy lớp ID ${r.id}`);
      continue;
    }
    const main = list.find((c) => c.status === "active") ?? list[0];
    const items: string[] = [];

    // Tên: Tên PH/Học viên bắt buộc; có tên học sinh (khác tên PH) thì bé là học viên.
    if (!r.customer) {
      fail("Thiếu Tên PH/Học viên");
      continue;
    }
    const student = r.child && r.child !== r.customer ? r.child : r.customer;
    const guardian = r.child && r.child !== r.customer ? r.customer : null;
    const nameChanged = list.some((c) => c.student_name !== student || (c.guardian_name ?? null) !== guardian);
    if (nameChanged) {
      const mainSame = main.student_name === student && (main.guardian_name ?? null) === guardian;
      items.push(
        mainSame
          ? `đồng bộ tên các buổi về ${guardian ? `${guardian} / ` : ""}${student}`
          : `tên ${main.guardian_name ? `${main.guardian_name} / ` : ""}${main.student_name} → ${guardian ? `${guardian} / ` : ""}${student}`
      );
    }

    // Lịch học — ô không đổi so với lúc xuất thì bỏ qua (kể cả lịch cũ đang lệch).
    const cur = scheduleCells(list);
    const norm = (v: string) => v.trim().replace(/\s+/g, " ").toUpperCase();
    const rowDays = [r.day1, r.day2, r.day3, r.day4];
    const scheduleUnchanged = rowDays.every((d, i) => norm(d) === norm(cur.days[i] ?? "")) && norm(r.time) === norm(cur.time);
    const parsed = scheduleUnchanged ? { slots: [] } : parseScheduleCells(rowDays, r.time);
    if ("error" in parsed) {
      fail(`Lịch học: ${parsed.error}`);
      continue;
    }
    const wanted = parsed.slots;
    const keys = wanted.map((w) => `${w.day}|${w.time}`);
    if (!scheduleUnchanged && new Set(keys).size !== keys.length) {
      fail("Lịch học có hai buổi trùng thứ và giờ");
      continue;
    }
    const fixed = list.filter((c) => c.schedule_type === "fixed");
    let slots: Plan["slots"] = null;
    const currentText = scheduleText(list);
    const wantedText = wanted.length ? wanted.map(slotLabel).join(", ") : "Linh động";
    const sameSchedule =
      scheduleUnchanged ||
      wanted.length === fixed.length && wanted.every((w) => fixed.some((c) => c.day_of_week === w.day && c.start_time === w.time));
    if (!sameSchedule) {
      if (!wanted.length) {
        // Linh động: lớp chính thành hẹn từng buổi, các buổi cố định khác ngừng.
        slots = { update: [], stop: list.filter((c) => c.id !== main.id).map((c) => c.id), add: [], flexible: true };
      } else {
        const keep = new Set<number>();
        const rest: { day: number; time: string }[] = [];
        for (const w of wanted) {
          const hit = fixed.find((c) => !keep.has(c.id) && c.day_of_week === w.day && c.start_time === w.time);
          if (hit) keep.add(hit.id);
          else rest.push(w);
        }
        // Buổi còn lại (cố định chưa khớp, rồi tới buổi linh động) được đổi sang lịch mới trước khi thêm buổi mới.
        const spare = [...fixed.filter((c) => !keep.has(c.id)), ...list.filter((c) => c.schedule_type !== "fixed")];
        const update: { id: number; day: number; time: string }[] = [];
        while (rest.length && spare.length) {
          const c = spare.shift()!;
          const w = rest.shift()!;
          update.push({ id: c.id, day: w.day, time: w.time });
        }
        slots = { update, stop: spare.map((c) => c.id), add: rest, flexible: false };
      }
      items.push(`lịch ${currentText} → ${wantedText}`);
    }

    // Thời lượng
    const durationRaw = intOrNull(r.duration);
    let duration: number | null = null;
    if (durationRaw !== null) {
      if (!Number.isInteger(durationRaw) || durationRaw < 15 || durationRaw > 240) {
        fail("Thời lượng (phút) không hợp lệ");
        continue;
      }
      if (list.some((c) => c.duration_minutes !== durationRaw)) {
        duration = durationRaw;
        items.push(`thời lượng ${main.duration_minutes}' → ${durationRaw}'`);
      }
    }

    // Link nhóm
    const linkRaw = r.link.trim();
    const linkVal = linkRaw ? normalizeMeetingUrl(linkRaw) : null;
    if (linkRaw && !linkVal) {
      fail("Link nhóm chưa đúng");
      continue;
    }
    let link: Plan["link"] = null;
    if (list.some((c) => (c.messenger_url ?? null) !== (linkVal ?? null))) {
      link = { value: linkVal };
      items.push(linkVal ? "đổi link nhóm" : "gỡ link nhóm");
    }

    // Trạng thái
    let stage: string | null = null;
    if (r.stage) {
      const v = stageByLabel.get(r.stage.toLowerCase());
      if (!v) {
        fail(`Trạng thái “${r.stage}” không có trong danh sách`);
        continue;
      }
      if (list.some((c) => c.stage !== v)) {
        stage = v;
        items.push(`trạng thái ${classStage(main.stage).label} → ${classStage(v).label}`);
      }
    }

    // Gói học
    let pkg: Plan["pkg"] = null;
    const total = intOrNull(r.total);
    if (total !== null) {
      const used = intOrNull(r.used) ?? 0;
      const bonus = intOrNull(r.bonus) ?? 0;
      const course = intOrNull(r.course) ?? 1;
      if (![total, used, bonus, course].every((n) => Number.isInteger(n) && n >= 0) || total < 1 || course < 1) {
        fail("Số buổi / đã học / tặng / số khóa phải là số nguyên (số buổi, số khóa từ 1)");
        continue;
      }
      const p = main.package_id ? getPackageProgressBatch([main.package_id]).get(main.package_id) : undefined;
      if (!p || p.registered !== total || p.bonus !== bonus || p.courseCount !== course || p.used !== used) {
        pkg = { total, used, bonus, course, usedRaw: r.used };
        items.push(
          p
            ? `gói ${p.registered}${p.bonus ? `+${p.bonus} tặng` : ""}, khóa ${p.courseCount}, đã học ${p.used} → ${total}${bonus ? `+${bonus} tặng` : ""}, khóa ${course}, đã học ${used}`
            : `tạo gói ${total} buổi${bonus ? ` + ${bonus} tặng` : ""}, khóa ${course}, đã học ${used}`
        );
      }
    }

    // Gộp
    const mergeTo = r.mergeTo ? Number(r.mergeTo) : null;
    if (mergeTo) {
      const t = getClass(mergeTo);
      if (!t || ids.includes(mergeTo)) {
        fail(`Gộp vào lớp ID ${r.mergeTo}: không có lớp này`);
        continue;
      }
      items.push(`gộp vào ${t.guardian_name || t.student_name} (ID ${mergeTo})`);
    }

    plans.push({
      r,
      list,
      main,
      items,
      names: nameChanged ? { student, guardian } : null,
      link,
      duration,
      stage,
      slots,
      pkg,
      mergeTo,
    });
    if (items.length) changes.push({ sheet: r.sheet, row: r.row, id: main.id, name: guardian || student, items });
  }

  if (dryRun) return { dryRun: true, rows: rows.length, changes, errors };

  // --- Ghi ---
  for (const pl of plans) {
    if (!pl.items.length) continue;
    const ids = pl.list.map((c) => c.id);
    const setAll = (sql: string, ...vals: (string | number | null)[]) => {
      const st = db.prepare(sql);
      for (const id of ids) st.run(...vals, id);
    };
    if (pl.names) setAll("UPDATE classes SET student_name = ?, guardian_name = ? WHERE id = ?", pl.names.student, pl.names.guardian);
    if (pl.link) setAll("UPDATE classes SET messenger_url = ? WHERE id = ?", pl.link.value);
    if (pl.duration) setAll("UPDATE classes SET duration_minutes = ? WHERE id = ?", pl.duration);
    if (pl.pkg) {
      const fresh = getClass(pl.main.id);
      db.transaction(() =>
        writePackageNumbers(
          pl.main.id,
          fresh?.package_id ?? null,
          { totalSessions: pl.pkg!.total, bonusSessions: pl.pkg!.bonus, courseCount: pl.pkg!.course, used: pl.pkg!.used, usedRaw: pl.pkg!.usedRaw },
          ids
        )
      )();
    }
    if (pl.slots) {
      if (pl.slots.flexible) {
        db.prepare("UPDATE classes SET schedule_type = 'flexible', day_of_week = -1, start_time = '' WHERE id = ?").run(pl.main.id);
      }
      for (const u of pl.slots.update) {
        const before = getClass(u.id);
        db.prepare("UPDATE classes SET schedule_type = 'fixed', day_of_week = ?, start_time = ? WHERE id = ?").run(u.day, u.time, u.id);
        if (before?.schedule_type !== "fixed") {
          db.prepare("UPDATE classes SET start_date = ? WHERE id = ?").run(toISODate(nextOccurrence(u.day)), u.id);
        }
        restartScheduleIfDayChanged(u.id, before, { scheduleType: "fixed", dayOfWeek: u.day });
      }
      for (const id of pl.slots.stop) await endWeeklySlotAction(id, true);
      const anchor = pl.slots.update[0]?.id ?? pl.list.find((c) => c.schedule_type === "fixed" && !pl.slots!.stop.includes(c.id))?.id;
      for (const a of pl.slots.add) {
        if (!anchor) break;
        const fd = new FormData();
        fd.set("class_id", String(anchor));
        fd.set("day_of_week", String(a.day));
        fd.set("start_time", a.time);
        fd.set("duration_minutes", String(pl.duration ?? pl.main.duration_minutes ?? 60));
        const res = await addWeeklySlotAction({}, fd);
        if (res.error) errors.push({ sheet: pl.r.sheet, row: pl.r.row, message: `Thêm buổi ${slotLabel(a)}: ${res.error}` });
      }
    }
    if (pl.stage) {
      applyStage(pl.main.id, pl.stage);
      const info = classStage(pl.stage);
      const st = db.prepare("UPDATE classes SET stage = ?, status = ? WHERE id = ? AND status <> 'ended'");
      for (const id of ids) if (!pl.slots?.stop.includes(id)) st.run(info.value, info.status, id);
    }
    if (pl.mergeTo) {
      const res = await mergeClassIntoAction(pl.main.id, pl.mergeTo, ids);
      if (res.error) errors.push({ sheet: pl.r.sheet, row: pl.r.row, message: `Gộp: ${res.error}` });
    }
    autoStage(pl.main.id);
  }
  for (const c of changes) {
    logAudit(session, "lop_hoc", `Nhập Excel lớp — ${c.name} (ID ${c.id}): ${c.items.join("; ")}`);
  }

  revalidatePath("/admin", "layout");
  revalidatePath("/teacher", "layout");
  return { dryRun: false, rows: rows.length, changes, errors, applied: changes.length };
}
