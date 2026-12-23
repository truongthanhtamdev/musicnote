import { CARE_CHECKIN_DUE, CARE_UNREACHED, RENEW_AT_REMAINING, type CareTodo } from "./care";
import { lateVerdictsFor } from "./late-rules";
import { db } from "./db";
import { addDays, endMinutesOfDay, nextOccurrence, mostRecentOccurrence, toISODate, toMinutesOfDay, todayISO, now, foldVietnamese, localFromSqlUtc } from "./format";
import {
  classStage,
  getSuggestedPackagePrice,
  parseLanguages,
  parseSubjects,
  LATE_CHECKIN_FREE_QUOTA,
  MISSED_CHECKIN_DAYS,
  PAUSE_RETURN_WARNING_DAYS,
  NEW_CLASS_DAYS,
  PAID_SESSION_SQL,
  formatClassSchedule,
  REMINDER_DAYS,
  TIME_SLOTS,
  TRIAL_SESSION_RATE,
  payForDuration,
  type AttendanceRow,
  type AttendanceStatus,
  type BusySlotRow,
  type ClassRow,
  type ExpenseRow,
  type NotificationRow,
  type PackageRow,
  type PaymentRow,
  type CenterContact,
  type RescheduleRequestRow,
  type RescheduleStatus,
  type TrialRequestRow,
  type TrialRequestStatus,
  type UserRow,
  scheduleStart,
  sessionPoolKey,
  personKey,
} from "./types";

export function listTeachers(includeInactive = true): UserRow[] {
  const sql = includeInactive
    ? "SELECT * FROM users WHERE role = 'teacher' ORDER BY name"
    : "SELECT * FROM users WHERE role = 'teacher' AND active = 1 ORDER BY name";
  return db.prepare(sql).all() as UserRow[];
}

export function listStaff(): UserRow[] {
  return db
    .prepare("SELECT * FROM users WHERE role IN ('admin','manager','coordinator') ORDER BY role, name")
    .all() as UserRow[];
}

export function getTeacher(id: number): UserRow | undefined {
  return db.prepare("SELECT * FROM users WHERE id = ? AND role = 'teacher'").get(id) as
    | UserRow
    | undefined;
}

export interface ClassWithTeacher extends ClassRow {
  teacher_name: string | null;
  /** 0 khi giáo viên của lớp đã nghỉ (tài khoản bị khoá) — lớp coi như chưa có giáo viên. */
  teacher_active?: number | null;
}

export function listClasses(filter?: {
  teacherId?: number | null;
  status?: string;
  unassignedOnly?: boolean;
}): ClassWithTeacher[] {
  const clauses: string[] = [];
  const params: Record<string, unknown> = {};

  if (filter?.teacherId !== undefined) {
    if (filter.teacherId === null) {
      clauses.push("c.teacher_id IS NULL");
    } else {
      clauses.push("c.teacher_id = @teacherId");
      params.teacherId = filter.teacherId;
    }
  }
  if (filter?.unassignedOnly) {
    // Giáo viên đã nghỉ (khoá tài khoản) hay đã bị xoá thì lớp cũng đang chờ
    // giao người mới — không thì lớp kẹt: không ai dạy mà cũng không hiện ở
    // trang Giao lớp.
    // Tài khoản gắn với lớp không còn là giáo viên (đổi vai trò, tài khoản
    // trùng...) cũng vậy — không giáo viên nào thấy lớp đó trong lịch dạy.
    clauses.push("(c.teacher_id IS NULL OR u.id IS NULL OR u.active = 0 OR u.role <> 'teacher')");
  }
  if (filter?.status) {
    clauses.push("c.status = @status");
    params.status = filter.status;
  }

  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const rows = db
    .prepare(
      `SELECT c.*, u.name as teacher_name,
              CASE WHEN u.role = 'teacher' THEN u.active ELSE 0 END as teacher_active
       FROM classes c
       LEFT JOIN users u ON u.id = c.teacher_id
       ${where}
       ORDER BY c.day_of_week, c.start_time`
    )
    .all(params) as ClassWithTeacher[];
  return rows;
}

export function getClass(id: number): ClassWithTeacher | undefined {
  return db
    .prepare(
      `SELECT c.*, u.name as teacher_name,
              CASE WHEN u.role = 'teacher' THEN u.active ELSE 0 END as teacher_active
       FROM classes c
       LEFT JOIN users u ON u.id = c.teacher_id WHERE c.id = ?`
    )
    .get(id) as ClassWithTeacher | undefined;
}

export function listClassesForTeacher(teacherId: number): ClassWithTeacher[] {
  return listClasses({ teacherId });
}

/** `onDate` (YYYY-MM-DD): bỏ lớp mà lịch chưa bắt đầu tới ngày đó. */
export function listClassesByDay(dayOfWeek: number, onDate?: string): ClassWithTeacher[] {
  const rows = db
    .prepare(
      `SELECT c.*, u.name as teacher_name
       FROM classes c LEFT JOIN users u ON u.id = c.teacher_id
       WHERE c.day_of_week = ? AND c.status = 'active'
       ORDER BY c.start_time`
    )
    .all(dayOfWeek) as ClassWithTeacher[];
  if (!onDate) return rows;
  // Có ngày cụ thể thì kèm luôn buổi hẹn của lớp linh động trong ngày đó.
  return [...rows.filter((c) => scheduleStart(c) <= onDate), ...plannedClassesOn(onDate)].sort((a, b) =>
    a.start_time.localeCompare(b.start_time)
  );
}

/** Một buổi học có thật trên lịch của một ngày cụ thể. */
export interface ScheduledSession {
  cls: ClassWithTeacher;
  date: string;
  time: string;
  /** Buổi được dời TỚI ngày này, không phải buổi cố định hằng tuần. */
  moved: boolean;
  /** Buổi hẹn trước của lớp linh động (giáo viên xếp theo tháng). */
  planned?: boolean;
}

/**
 * Lớp linh động có buổi hẹn trong ngày — trả về như lớp có giờ học đúng ngày
 * đó (start_time = giờ hẹn), để mọi chỗ đang xử lý lớp cố định dùng lại được.
 */
export function plannedClassesOn(dateISO: string, teacherId?: number): ClassWithTeacher[] {
  return db
    .prepare(
      `SELECT c.*, u.name AS teacher_name, p.start_time AS planned_time
         FROM planned_sessions p
         JOIN classes c ON c.id = p.class_id
         LEFT JOIN users u ON u.id = c.teacher_id
        WHERE p.session_date = ? AND c.status = 'active' AND c.schedule_type = 'flexible'
          ${teacherId ? "AND c.teacher_id = ?" : ""}`
    )
    .all(...(teacherId ? [dateISO, teacherId] : [dateISO]))
    .map((r) => {
      const { planned_time, ...cls } = r as ClassWithTeacher & { planned_time: string };
      return { ...cls, start_time: planned_time };
    });
}

/**
 * Buổi học bù dời TỚI ngày này (một buổi khác được ghi "Dời lịch" sang hôm
 * nay) — trả về như lớp có giờ học đúng ngày đó, để trang Hôm nay của giáo
 * viên hiện ra mà điểm danh. Không có phần này thì buổi học bù không nằm ở
 * đâu trên trang Hôm nay, giáo viên vào web không thấy lớp để điểm danh.
 */
export function movedClassesOn(dateISO: string, teacherId?: number): ClassWithTeacher[] {
  return (
    db
      .prepare(
        `SELECT c.*, u.name AS teacher_name, a.rescheduled_to_time AS moved_time
           FROM attendance a
           JOIN classes c ON c.id = a.class_id
           LEFT JOIN users u ON u.id = c.teacher_id
          WHERE a.status = 'rescheduled' AND a.rescheduled_to_date = ? AND c.status = 'active'
            ${teacherId ? "AND c.teacher_id = ?" : ""}`
      )
      .all(...(teacherId ? [dateISO, teacherId] : [dateISO])) as (ClassWithTeacher & { moved_time: string | null })[]
  ).map(({ moved_time, ...cls }) => ({ ...cls, start_time: moved_time || cls.start_time }));
}

/** Các buổi hẹn của một lớp trong khoảng ngày. */
export function listPlannedSessions(classId: number, from: string, to: string): { session_date: string; start_time: string }[] {
  return db
    .prepare(
      "SELECT session_date, start_time FROM planned_sessions WHERE class_id = ? AND session_date BETWEEN ? AND ? ORDER BY session_date"
    )
    .all(classId, from, to) as { session_date: string; start_time: string }[];
}

/**
 * Mọi buổi học dự kiến diễn ra trong một ngày, dùng cho lời nhắc tự động.
 *
 * Khác `listClassesByDay` ở chỗ đây là lịch THẬT của một ngày cụ thể chứ
 * không phải khuôn lịch hằng tuần: buổi đã điểm danh rồi thì bỏ ra (dạy xong
 * còn nhắc là phiền), buổi đã dời đi thì không nhắc ở ngày cũ mà nhắc ở ngày
 * mới. Lớp linh hoạt không có ngày cố định nên không đoán trước được, chỉ vào
 * đây khi có buổi dời tới.
 */
export function listSessionsOn(dateISO: string): ScheduledSession[] {
  const dayOfWeek = new Date(`${dateISO}T00:00:00`).getDay();

  const recurring = db
    .prepare(
      `SELECT c.*, u.name AS teacher_name
       FROM classes c LEFT JOIN users u ON u.id = c.teacher_id
       WHERE c.status = 'active' AND c.schedule_type = 'fixed'
         AND c.day_of_week = ? AND COALESCE(c.start_date, date(c.created_at)) <= ?`
    )
    .all(dayOfWeek, dateISO) as ClassWithTeacher[];

  // Có hàng điểm danh trên ngày này nghĩa là buổi đã được xử lý xong — dạy
  // xong, vắng, hoặc dời đi nơi khác. Cả ba trường hợp đều không nhắc nữa.
  const handled = new Set(
    (
      db.prepare("SELECT class_id FROM attendance WHERE session_date = ?").all(dateISO) as {
        class_id: number;
      }[]
    ).map((r) => r.class_id)
  );

  const sessions: ScheduledSession[] = recurring
    .filter((c) => !handled.has(c.id))
    .map((cls) => ({ cls, date: dateISO, time: cls.start_time, moved: false }));

  const movedIn = db
    .prepare(
      `SELECT c.*, u.name AS teacher_name, a.rescheduled_to_time AS moved_time
       FROM attendance a
       JOIN classes c ON c.id = a.class_id
       LEFT JOIN users u ON u.id = c.teacher_id
       WHERE a.status = 'rescheduled' AND a.rescheduled_to_date = ? AND c.status = 'active'`
    )
    .all(dateISO) as (ClassWithTeacher & { moved_time: string | null })[];

  for (const row of movedIn) {
    const { moved_time, ...cls } = row;
    sessions.push({ cls, date: dateISO, time: moved_time || cls.start_time, moved: true });
  }

  for (const cls of plannedClassesOn(dateISO)) {
    if (handled.has(cls.id)) continue;
    sessions.push({ cls, date: dateISO, time: cls.start_time, moved: false, planned: true });
  }

  return sessions.sort((a, b) => a.time.localeCompare(b.time));
}

export function teacherSpeaksLanguage(teacher: UserRow, language: string): boolean {
  return parseLanguages(teacher.languages).includes(language as "vi" | "en");
}

// Teachers created before the subjects field existed have it empty, which
// we treat as "not specified" rather than "teaches nothing" — otherwise
// every pre-existing teacher would suddenly look unfit for every class.
export function teacherTeachesSubject(teacher: UserRow, subject: string): boolean {
  const subjects = parseSubjects(teacher.subjects);
  if (subjects.length === 0) return true;
  // So khớp bỏ qua hoa/thường và dấu: giáo viên khai "piano" mà lớp ghi
  // "Piano" thì vẫn là một môn, không việc gì phải báo "chưa dạy".
  const wanted = foldVietnamese(subject);
  return subjects.some((s) => foldVietnamese(s) === wanted);
}

export function listStudents(): UserRow[] {
  return db.prepare("SELECT * FROM users WHERE role = 'student' ORDER BY name").all() as UserRow[];
}

export function getStudentUser(id: number): UserRow | undefined {
  return db.prepare("SELECT * FROM users WHERE id = ? AND role = 'student'").get(id) as
    | UserRow
    | undefined;
}

export function listClassesForStudent(studentUserId: number): ClassWithTeacher[] {
  return db
    .prepare(
      `SELECT c.*, u.name as teacher_name
       FROM classes c LEFT JOIN users u ON u.id = c.teacher_id
       WHERE c.student_user_id = ?
       ORDER BY c.day_of_week, c.start_time`
    )
    .all(studentUserId) as ClassWithTeacher[];
}

export interface PackageProgress {
  packageId: number;
  /** Tổng tiết được học = số buổi đã đăng ký + số buổi tặng. */
  total: number;
  /** Số buổi khách đăng ký (chưa cộng buổi tặng). */
  registered: number;
  /** Số buổi trung tâm tặng thêm. */
  bonus: number;
  /** Khách đã đăng ký tới khóa thứ mấy. */
  courseCount: number;
  used: number;
  remaining: number;
  startedAt: string;
  /** True when `used` came from a manual correction rather than counting attendance. */
  isManuallyAdjusted: boolean;
  /**
   * Other classes drawing from this same package pool, if any — either the
   * same student's other weekly slots, or a sibling the customer enrolled on
   * the one package.
   */
  sharedWith: { id: number; day_of_week: number; start_time: string; student_name: string; teacher_label: string | null }[];
  /** Khóa kế tiếp đã đăng ký (gồm buổi tặng), chờ học hết khóa này; 0 là chưa đăng ký. */
  queued: number;
}

/**
 * Học hết khóa đang học mà khách đã đăng ký sẵn khóa kế tiếp: chuyển sang khóa
 * mới, đếm lại từ buổi 1. Mốc tính là lúc ghi buổi cuối của khóa cũ, nên các
 * buổi điểm danh sau đó (kể cả đã ghi trước khi hàm này chạy) thuộc khóa mới.
 */
function rollOverPackage(packageId: number, total: number, override: number | null, setAt: string | null) {
  const need = total - (override ?? 0);
  const last = db
    .prepare(
      `SELECT a.created_at FROM attendance a JOIN classes c ON c.id = a.class_id
        JOIN packages p ON p.id = c.package_id
       WHERE c.package_id = ? AND (a.status = 'completed' OR a.counts_as_used = 1) AND a.is_trial = 0
         AND a.session_date >= p.started_at AND (? IS NULL OR a.created_at > ?)
       ORDER BY a.created_at, a.id LIMIT 1 OFFSET ?`
    )
    .get(packageId, setAt, setAt, Math.max(0, need - 1)) as { created_at: string } | undefined;
  const at = last?.created_at ?? setAt ?? new Date().toISOString().slice(0, 19).replace("T", " ");
  const pkg = db.prepare("SELECT override_history FROM packages WHERE id = ?").get(packageId) as {
    override_history: string | null;
  };
  let history: { value: number; at: string }[] = [];
  try {
    history = JSON.parse(pkg.override_history || "[]");
  } catch {
    history = [];
  }
  if (override != null && setAt) history.push({ value: override, at: setAt });
  // Không có mốc nào trước đó: buổi của khóa cũ đánh số 1..total như bình thường.
  if (override == null || !setAt) history.push({ value: 0, at: "0000-00-00 00:00:00" });
  db.prepare(
    `UPDATE packages SET total_sessions = next_sessions, bonus_sessions = next_bonus, next_sessions = 0, next_bonus = 0,
            used_override = 0, used_override_set_at = ?, override_history = ? WHERE id = ?`
  ).run(at, JSON.stringify(history), packageId);
}

export function getPackage(id: number): PackageRow | undefined {
  return db.prepare("SELECT * FROM packages WHERE id = ?").get(id) as PackageRow | undefined;
}

/**
 * Sessions used/remaining for a batch of packages in one query each (not one
 * per package) — `used` is a correlated subquery SQLite evaluates per row
 * server-side, still a single round-trip from the app's side. `sharedWith`
 * is left empty here; only `getPackageProgress` (below) fills it in, since
 * it's the only caller that renders it.
 */
export function getPackageProgressBatch(packageIds: number[]): Map<number, PackageProgress> {
  const map = new Map<number, PackageProgress>();
  if (packageIds.length === 0) return map;
  const placeholders = packageIds.map(() => "?").join(",");
  // computedUsed counts completed attendance since the package started —
  // excluding trials, since "buổi 0" is a taster that doesn't eat a paid
  // session, which is also how sessionNumberMap numbers them. It counts
  // only from after used_override_set_at when a baseline is set, so a
  // manually-entered baseline (e.g. backfilling an old class already at
  // session 15) keeps counting up from there instead of freezing. The cutoff
  // compares against a.created_at (insertion order), not a.session_date —
  // deliberately: it needs to count a same-day check-in made right after the
  // baseline was typed, which session_date alone can't distinguish from one
  // made earlier the same day. The tradeoff is a rare edge case the other
  // way: backfilling a session dated *before* the baseline was set, via
  // "Điểm danh buổi học bù", after that baseline already exists, still adds
  // to the count even though it may already be reflected in the baseline.
  const rows = db
    .prepare(
      `SELECT p.id as packageId, p.total_sessions as registered, p.bonus_sessions as bonus,
              p.course_count as courseCount, p.started_at as startedAt, p.used_override as usedOverride,
              p.used_override_set_at as setAt, p.next_sessions + p.next_bonus as queued,
              p.override_history as history,
        (SELECT COUNT(*) FROM attendance a JOIN classes c ON c.id = a.class_id
         WHERE c.package_id = p.id AND (a.status = 'completed' OR a.counts_as_used = 1) AND a.is_trial = 0
           AND a.session_date >= p.started_at
           AND (p.used_override_set_at IS NULL OR a.created_at > p.used_override_set_at)) as computedUsed
       FROM packages p WHERE p.id IN (${placeholders})`
    )
    .all(...packageIds) as {
    packageId: number;
    registered: number;
    bonus: number;
    courseCount: number;
    startedAt: string;
    usedOverride: number | null;
    setAt: string | null;
    queued: number;
    history: string | null;
    computedUsed: number;
  }[];
  for (const r of rows) {
    const used = r.usedOverride != null ? r.usedOverride + r.computedUsed : r.computedUsed;
    const total = r.registered + r.bonus;
    if (r.queued > 0 && total > 0 && used >= total) {
      // Học hết khóa này, đã có khóa kế tiếp: chuyển khóa rồi tính lại gói này.
      rollOverPackage(r.packageId, total, r.usedOverride, r.setAt);
      const again = getPackageProgressBatch([r.packageId]).get(r.packageId);
      if (again) map.set(r.packageId, again);
      continue;
    }
    map.set(r.packageId, {
      packageId: r.packageId,
      total,
      registered: r.registered,
      bonus: r.bonus,
      courseCount: r.courseCount,
      used,
      remaining: Math.max(0, total - used),
      startedAt: r.startedAt,
      // Mốc 0 do tự chuyển khóa không phải "chỉnh tay" — bấm tự tính lại sẽ cộng dồn cả khóa cũ.
      isManuallyAdjusted: r.usedOverride != null && !(r.history && r.usedOverride === 0),
      sharedWith: [],
      queued: r.queued,
    });
  }
  return map;
}

/**
 * A package is a pool of sessions ("tiết") a student bought, not tied to a
 * single weekly slot — a student who comes 2-3 times a week has several
 * `classes` rows (one per weekly day/time) all pointing at the same
 * `package_id`, and usage is counted across all of them together.
 * Sessions taught ("Đã dạy") since the package's start date count against it,
 * cùng với buổi học viên vắng không báo trước (counts_as_used).
 */
export function getPackageProgress(cls: ClassRow): PackageProgress | null {
  if (!cls.package_id) return null;
  const base = getPackageProgressBatch([cls.package_id]).get(cls.package_id);
  if (!base) return null;

  const sharedWith = db
    .prepare(
      "SELECT id, day_of_week, start_time, student_name, teacher_label FROM classes WHERE package_id = ? AND id != ?"
    )
    .all(cls.package_id, cls.id) as PackageProgress["sharedWith"];

  return { ...base, sharedWith };
}

/** Progress for every class in one batch (e.g. a teacher's whole schedule), without the per-package `sharedWith` query. */
export function getPackageProgressForClasses(classes: ClassRow[]): Map<number, PackageProgress> {
  const packageIds = [...new Set(classes.map((c) => c.package_id).filter((id): id is number => id != null))];
  return getPackageProgressBatch(packageIds);
}

/** Active students whose package is running low (remaining <= threshold), for the admin dashboard. */
export function listPackagesNearingCompletion(threshold = 3): (ClassWithTeacher & PackageProgress)[] {
  const classes = db
    .prepare(
      `SELECT c.*, u.name as teacher_name
       FROM classes c
       LEFT JOIN users u ON u.id = c.teacher_id
       WHERE c.package_id IS NOT NULL AND c.status = 'active'
         AND c.id = (SELECT MIN(id) FROM classes WHERE package_id = c.package_id AND status = 'active')`
    )
    .all() as ClassWithTeacher[];
  const progressByPackage = getPackageProgressBatch(
    classes.map((c) => c.package_id).filter((id): id is number => id != null)
  );

  return classes
    .map((cls) => {
      const progress = cls.package_id ? progressByPackage.get(cls.package_id) : undefined;
      return progress ? { ...cls, ...progress } : null;
    })
    // Đã đăng ký sẵn khóa mới thì không còn là "sắp hết buổi".
    .filter((row): row is ClassWithTeacher & PackageProgress => !!row && row.remaining <= threshold && !row.queued)
    .sort((a, b) => a.remaining - b.remaining);
}

/** Other classes (weekly slots) for the same student — used to offer "share this student's existing package". */
export function listSiblingClasses(cls: ClassRow): ClassWithTeacher[] {
  if (cls.student_user_id) {
    return db
      .prepare(
        `SELECT c.*, u.name as teacher_name FROM classes c
         LEFT JOIN users u ON u.id = c.teacher_id
         WHERE c.student_user_id = ? AND c.id != ?
         ORDER BY c.day_of_week, c.start_time`
      )
      .all(cls.student_user_id, cls.id) as ClassWithTeacher[];
  }
  return db
    .prepare(
      `SELECT c.*, u.name as teacher_name FROM classes c
       LEFT JOIN users u ON u.id = c.teacher_id
       WHERE c.student_name = ? AND c.id != ?
       ORDER BY c.day_of_week, c.start_time`
    )
    .all(cls.student_name, cls.id) as ClassWithTeacher[];
}

export interface TuitionStatus {
  /** Tổng học phí đã thu cho lớp này (gộp cả các lịch học dùng chung gói). */
  paid: number;
  /** Học phí đáng lẽ phải thu theo giá gói — null khi lớp không theo gói hoặc gói không có giá niêm yết. */
  expected: number | null;
  /** Còn thiếu bao nhiêu; 0 khi đã đủ hoặc không xác định được. */
  outstanding: number;
  /** Lớp đang học mà chưa thu đủ học phí — cần gọi khách hàng. */
  needsFollowUp: boolean;
  /** Giáo vụ đã đánh dấu tay "đã đóng tiền" (thu ngoài hệ thống). */
  markedPaid: boolean;
}

/**
 * Tình trạng học phí của từng lớp. Nhiều lịch học dùng chung một gói thì
 * khách hàng chỉ đóng một lần, khoản thu gắn vào một lớp bất kỳ trong nhóm —
 * nên tiền được cộng theo GÓI rồi mới chia về từng lớp, không thì các lịch
 * còn lại đều bị hiểu nhầm là chưa đóng.
 *
 * Lớp không theo gói không có giá để đối chiếu, nên chỉ nhắc khi hoàn toàn
 * chưa thu đồng nào và lớp còn mới (hoặc đang chờ buổi học thử) — tránh réo
 * hàng loạt lớp cũ vốn thu tiền ngoài hệ thống.
 */
export function getTuitionStatusForClasses(
  classes: ClassWithTeacher[]
): Map<number, TuitionStatus> {
  const result = new Map<number, TuitionStatus>();
  if (classes.length === 0) return result;

  const paidByClassId = new Map<number, number>();
  for (const row of db
    .prepare(
      "SELECT class_id, SUM(amount) as total FROM payments WHERE class_id IS NOT NULL GROUP BY class_id"
    )
    .all() as { class_id: number; total: number }[]) {
    paidByClassId.set(row.class_id, row.total);
  }

  // Gộp tiền theo gói: mọi lớp dùng chung một package_id chia nhau cùng một
  // số tiền đã thu.
  const paidByPackageId = new Map<number, number>();
  const totalsByPackageId = new Map<number, number>();
  for (const row of db
    .prepare("SELECT id, package_id FROM classes WHERE package_id IS NOT NULL")
    .all() as { id: number; package_id: number }[]) {
    paidByPackageId.set(
      row.package_id,
      (paidByPackageId.get(row.package_id) ?? 0) + (paidByClassId.get(row.id) ?? 0)
    );
  }
  for (const row of db
    .prepare("SELECT id, total_sessions FROM packages")
    .all() as { id: number; total_sessions: number }[]) {
    totalsByPackageId.set(row.id, row.total_sessions);
  }

  const newestAcceptableCreatedAt = new Date(now());
  newestAcceptableCreatedAt.setDate(newestAcceptableCreatedAt.getDate() - NEW_CLASS_DAYS);
  const newClassCutoff = toISODate(newestAcceptableCreatedAt);

  for (const cls of classes) {
    const paid = cls.package_id
      ? (paidByPackageId.get(cls.package_id) ?? 0)
      : (paidByClassId.get(cls.id) ?? 0);
    const packageTotal = cls.package_id ? totalsByPackageId.get(cls.package_id) : undefined;
    const expected = packageTotal ? getSuggestedPackagePrice(cls.subject, packageTotal) : null;
    const outstanding = expected ? Math.max(0, expected - paid) : 0;

    let needsFollowUp = false;
    const markedPaid = !!cls.paid_marked_at;
    if (cls.status === "active" && !markedPaid) {
      if (cls.package_id) {
        needsFollowUp = expected ? paid < expected : paid === 0;
      } else {
        needsFollowUp =
          paid === 0 && (cls.trial_pending === 1 || cls.created_at.slice(0, 10) >= newClassCutoff);
      }
    }

    result.set(cls.id, { paid, expected, outstanding: markedPaid ? 0 : outstanding, needsFollowUp, markedPaid });
  }
  return result;
}

export interface ClassWithSchedule extends ClassWithTeacher {
  nextSessionDate: string;
  /** True when the most recent weekly occurrence has already passed (not today) with no attendance recorded. */
  missedLastSession: boolean;
  lastDueDate: string;
}

export function annotateSchedule(classes: ClassWithTeacher[]): ClassWithSchedule[] {
  const today = now();
  const todayStr = todayISO();
  return classes.map((c) => {
    // Flexible classes have no fixed weekly day, so "next session" and
    // "missed last session" (both computed from weekly recurrence) don't
    // apply — every session is scheduled and checked in ad-hoc instead.
    if (c.schedule_type === "flexible") {
      return { ...c, nextSessionDate: "", missedLastSession: false, lastDueDate: "" };
    }
    const startDate = scheduleStart(c);
    const nextSessionDate =
      startDate > todayStr
        ? toISODate(nextOccurrence(c.day_of_week, new Date(`${startDate}T00:00:00`)))
        : toISODate(nextOccurrence(c.day_of_week, today));
    const lastDueDate = toISODate(mostRecentOccurrence(c.day_of_week, today));
    const createdDate = startDate;
    let missedLastSession = false;
    if (c.status === "active" && lastDueDate < todayStr && lastDueDate >= createdDate) {
      missedLastSession = !getAttendance(c.id, lastDueDate);
    }
    return { ...c, nextSessionDate, missedLastSession, lastDueDate };
  });
}

/**
 * "Buổi thứ mấy" cho từng lần điểm danh: đếm luỹ tiến các buổi đã dạy trong
 * cùng gói học (buổi học thử không tính, và không được đánh số). Lớp không
 * theo gói thì đếm riêng trong lớp đó. Luôn đếm từ đầu lịch sử, không phụ
 * thuộc khoảng ngày đang lọc, nên số buổi hiển thị ở mọi trang đều khớp nhau.
 *
 * Khi ai đó sửa tay số buổi (mốc `used_override` của gói), việc đánh số bám
 * theo mốc đó thay vì đếm lại từ 1: buổi cuối cùng trước lúc đặt mốc chính là
 * số vừa nhập, các buổi trước nó lùi dần, các buổi sau tăng tiếp — nhờ vậy
 * badge "Buổi N" ở bảng điểm danh luôn khớp với "đã học N/20" của gói học.
 */
export function sessionNumberMap(classIds: number[]): Map<number, number> {
  const out = new Map<number, number>();
  if (classIds.length === 0) return out;

  const pools = sessionPools(classIds);
  const ids = [...pools.classPool.keys()];
  const placeholders = ids.map(() => "?").join(",");
  const rows = db
    .prepare(
      `SELECT id, class_id, is_trial, status, counts_as_used, created_at
       FROM attendance WHERE class_id IN (${placeholders})
       ORDER BY session_date ASC, id ASC`
    )
    .all(...ids) as {
    id: number;
    class_id: number;
    is_trial: number;
    status: string;
    counts_as_used: number;
    created_at: string;
  }[];

  const byPool = new Map<string, typeof rows>();
  for (const r of rows) {
    // Đánh số đúng theo cách gói học đếm: buổi đã dạy, cộng buổi khách vắng
    // không báo trước (cũng trừ tiết), trừ buổi học thử.
    if ((r.status !== "completed" && !r.counts_as_used) || r.is_trial) continue;
    const pool = pools.classPool.get(r.class_id)!;
    const list = byPool.get(pool) ?? [];
    list.push(r);
    byPool.set(pool, list);
  }

  for (const [pool, counted] of byPool) {
    const base = pools.baseline.get(pool);
    if (!base) {
      counted.forEach((r, i) => out.set(r.id, i + 1));
      continue;
    }
    // Gói đã chuyển khóa: mỗi khóa đánh số từ mốc của nó (khóa mới từ buổi 1).
    const marks = [...(pools.history.get(pool) ?? []), base].sort((a, b) => a.at.localeCompare(b.at));
    if (marks.length > 1) {
      const first = marks[0];
      const head = counted.filter((r) => r.created_at <= first.at);
      head.forEach((r, i) => {
        const n = first.value - (head.length - 1 - i);
        if (n > 0) out.set(r.id, n);
      });
      marks.forEach((m, k) => {
        const next = marks[k + 1];
        counted
          .filter((r) => r.created_at > m.at && (!next || r.created_at <= next.at))
          .forEach((r, i) => out.set(r.id, m.value + i + 1));
      });
      continue;
    }
    const before = counted.filter((r) => r.created_at <= base.at);
    const after = counted.filter((r) => r.created_at > base.at);
    // The last session recorded before the correction is the number typed in;
    // earlier ones step back from it (skipping any that would land at 0 or
    // below, i.e. sessions the typed number doesn't account for).
    before.forEach((r, i) => {
      const n = base.value - (before.length - 1 - i);
      if (n > 0) out.set(r.id, n);
    });
    after.forEach((r, i) => out.set(r.id, base.value + i + 1));
  }
  return out;
}

/**
 * Mốc "đã học tới buổi mấy" cần ghi để buổi điểm danh `attendanceId` mang
 * đúng số `stated` — hoặc null nếu buổi đó đã đúng số / không được đánh số.
 *
 * Mốc luôn nói về BUỔI MỚI NHẤT của nhóm (theo ngày học). Trước đây số giáo
 * viên điền khi sửa một buổi cũ, hay khi điểm danh bù một ngày đã qua, bị
 * hiểu luôn là số của buổi mới nhất: sửa buổi 5 trong khi đã học tới buổi 8
 * là cả dãy lùi về 5, gói học cũng tụt về 5/20 — số buổi "nhảy tùm lum", sửa
 * chỗ này lệch chỗ khác. Giờ đổi số buổi được sửa thành số buổi mới nhất
 * bằng cách cộng thêm số buổi học SAU nó.
 */
export function baselineForStatedNumber(
  attendanceId: number,
  stated: number
): { packageId: number | null; classId: number; value: number } | null {
  const row = db
    .prepare("SELECT id, class_id, session_date, is_trial, status, counts_as_used FROM attendance WHERE id = ?")
    .get(attendanceId) as
    | { id: number; class_id: number; session_date: string; is_trial: number; status: string; counts_as_used: number }
    | undefined;
  if (!row || row.is_trial || (row.status !== "completed" && !row.counts_as_used)) return null;
  if (sessionNumberMap([row.class_id]).get(row.id) === stated) return null;

  const cls = getClass(row.class_id);
  if (!cls) return null;
  const ids = [...sessionPools([row.class_id]).classPool.keys()];
  const ph = ids.map(() => "?").join(",");
  // Cùng thứ tự sessionNumberMap đánh số: theo ngày học, rồi theo id.
  const { n } = db
    .prepare(
      `SELECT COUNT(*) AS n FROM attendance
        WHERE class_id IN (${ph}) AND is_trial = 0 AND (status = 'completed' OR counts_as_used = 1)
          AND (session_date > ? OR (session_date = ? AND id > ?))`
    )
    .get(...ids, row.session_date, row.session_date, row.id) as { n: number };
  return { packageId: cls.package_id, classId: cls.id, value: stated + n };
}

/** Các lớp cùng nhóm đếm buổi với lớp này (kể cả chính nó). */
export function sessionPoolClassIds(classId: number): number[] {
  return [...sessionPools([classId]).classPool.keys()];
}

/** "Cùng khách, cùng giờ học" — hai lớp chung khoá này là một buổi bị nhập hai lần. */
function slotKeyOf(c: { student_user_id?: number | null; student_name: string; start_time: string }): string {
  return `${personKey(c)}|${c.start_time}`;
}

/**
 * Các "khách|giờ|ngày" đã có điểm danh trong khoảng ngày — để không bắt giáo
 * viên điểm danh lần hai khi một khách bị nhập thành hai lớp trùng giờ (hay
 * gặp: lớp học thử và lớp khoá học, hoặc giáo viên tự thêm lại lớp trung tâm
 * đã giao). Điểm danh cả hai là một tiết bị tính thành hai.
 */
export function checkedInSlots(from: string, to: string): Set<string> {
  const rows = db
    .prepare(
      `SELECT c.student_user_id, c.student_name, c.start_time, a.session_date
         FROM attendance a JOIN classes c ON c.id = a.class_id
        WHERE a.session_date BETWEEN ? AND ?`
    )
    .all(from, to) as { student_user_id: number | null; student_name: string; start_time: string; session_date: string }[];
  return new Set(rows.map((r) => `${slotKeyOf(r)}|${r.session_date}`));
}

/** Buổi của khách này, cùng giờ, cùng ngày đã được điểm danh ở MỘT LỚP KHÁC chưa. */
export function findTwinCheckin(
  classId: number,
  date: string
): { class_id: number; teacher_name: string | null } | undefined {
  const cls = getClass(classId);
  if (!cls) return undefined;
  const key = slotKeyOf(cls);
  const twins = (
    db
      .prepare("SELECT id, student_user_id, student_name, start_time FROM classes WHERE id != ? AND start_time = ?")
      .all(classId, cls.start_time) as { id: number; student_user_id: number | null; student_name: string; start_time: string }[]
  ).filter((c) => slotKeyOf(c) === key);
  if (twins.length === 0) return undefined;
  const ph = twins.map(() => "?").join(",");
  return db
    .prepare(
      `SELECT a.class_id, u.name AS teacher_name FROM attendance a LEFT JOIN users u ON u.id = a.teacher_id
        WHERE a.session_date = ? AND a.class_id IN (${ph}) LIMIT 1`
    )
    .get(date, ...twins.map((t) => t.id)) as { class_id: number; teacher_name: string | null } | undefined;
}

/**
 * Gom các lớp cùng nhóm đếm buổi (cùng gói, hoặc cùng người khách nếu không
 * theo gói) với các lớp được hỏi, kèm mốc "đã học tới buổi mấy" của từng nhóm.
 */
/** Chuyển khóa (nếu đã học hết khóa và có khóa mới) trước khi đánh số buổi. */
function settleRollovers(classIds: number[]) {
  if (!classIds.length) return;
  const ids = (
    db
      .prepare(
        `SELECT DISTINCT p.id FROM classes c JOIN packages p ON p.id = c.package_id
          WHERE c.id IN (${classIds.map(() => "?").join(",")}) AND p.next_sessions + p.next_bonus > 0`
      )
      .all(...classIds) as { id: number }[]
  ).map((r) => r.id);
  if (ids.length) getPackageProgressBatch(ids);
}

function sessionPools(classIds: number[]): {
  classPool: Map<number, string>;
  baseline: Map<string, { value: number; at: string }>;
  /** Mốc của các khóa trước (gói đã chuyển khóa), cũ nhất trước. */
  history: Map<string, { value: number; at: string }[]>;
} {
  settleRollovers(classIds);
  const all = db
    .prepare(
      `SELECT c.id, c.package_id, c.student_user_id, c.student_name,
              c.used_override, c.used_override_set_at,
              p.used_override AS pkg_override, p.used_override_set_at AS pkg_override_at,
              p.override_history AS pkg_history
       FROM classes c LEFT JOIN packages p ON p.id = c.package_id`
    )
    .all() as {
    id: number;
    package_id: number | null;
    student_user_id: number | null;
    student_name: string;
    used_override: number | null;
    used_override_set_at: string | null;
    pkg_override: number | null;
    pkg_override_at: string | null;
    pkg_history: string | null;
  }[];
  const keyOf = new Map(all.map((c) => [c.id, sessionPoolKey(c)]));
  const wanted = new Set(classIds.map((id) => keyOf.get(id)).filter(Boolean) as string[]);

  const classPool = new Map<number, string>();
  const baseline = new Map<string, { value: number; at: string }>();
  const history = new Map<string, { value: number; at: string }[]>();
  for (const c of all) {
    const key = keyOf.get(c.id)!;
    if (!wanted.has(key)) continue;
    classPool.set(c.id, key);
    if (c.package_id && c.pkg_history && !history.has(key)) {
      try {
        history.set(key, JSON.parse(c.pkg_history));
      } catch {
        /* dữ liệu hỏng thì bỏ qua, đánh số như chưa chuyển khóa */
      }
    }
    const value = c.package_id ? c.pkg_override : c.used_override;
    const at = c.package_id ? c.pkg_override_at : c.used_override_set_at;
    if (value == null || !at) continue;
    // Nhiều lớp cùng nhóm cùng có mốc: lấy mốc ghi sau cùng.
    const prev = baseline.get(key);
    if (!prev || at > prev.at) baseline.set(key, { value, at });
  }
  return { classPool, baseline, history };
}

/**
 * Số buổi đã học (không tính buổi thử) của các lớp CHƯA có gói: mốc giáo viên
 * điền lần trước + số buổi đã dạy sau đó; chưa từng điền thì đếm hết. Các buổi
 * trong tuần của cùng khách đếm chung một bộ. Lớp có gói không có trong kết quả.
 */
export function looseUsedCounts(classes: Pick<ClassRow, "id" | "package_id">[]): Map<number, number> {
  const out = new Map<number, number>();
  const loose = classes.filter((c) => !c.package_id);
  if (!loose.length) return out;
  const pools = sessionPools(loose.map((c) => c.id));
  const byKey = new Map<string, number>();
  for (const c of loose) {
    const key = pools.classPool.get(c.id);
    if (!key) continue;
    if (!byKey.has(key)) {
      const ids = [...pools.classPool].filter(([, k]) => k === key).map(([id]) => id);
      const base = pools.baseline.get(key);
      const { n } = db
        .prepare(
          `SELECT COUNT(*) AS n FROM attendance
            WHERE class_id IN (${ids.map(() => "?").join(",")}) AND is_trial = 0
              AND (status = 'completed' OR counts_as_used = 1)
              ${base ? "AND created_at > ?" : ""}`
        )
        .get(...ids, ...(base ? [base.at] : [])) as { n: number };
      byKey.set(key, (base?.value ?? 0) + n);
    }
    out.set(c.id, byKey.get(key)!);
  }
  return out;
}

/**
 * Lớp chưa có gói vừa được gắn gói mới: gói đếm từ ngày tạo, nên ghi mốc bằng
 * số buổi khách đã học trước đó để không bị đếm lại từ 0. `carried` lấy bằng
 * looseUsedCounts TRƯỚC khi gắn gói. Gói đã có mốc thì giữ nguyên.
 */
export function carryLooseUsed(packageId: number, carried: number | undefined) {
  if (!carried) return;
  db.prepare(
    "UPDATE packages SET used_override = ?, used_override_set_at = datetime('now') WHERE id = ? AND used_override IS NULL"
  ).run(carried, packageId);
}

/**
 * Số gợi ý cho ô "Buổi thứ mấy" của buổi sắp điểm danh, theo từng lớp.
 *
 * - Lớp đang chờ học thử: 0.
 * - Lớp theo gói: số buổi gói đã dùng + 1.
 * - Lớp không theo gói: số buổi đã học (looseUsedCounts) + 1.
 */
export function nextSessionNumbers(classes: ClassRow[]): Map<number, number> {
  const out = new Map<number, number>();
  const progressByPackage = getPackageProgressForClasses(classes);
  const looseUsed = looseUsedCounts(classes.filter((c) => !c.trial_pending));
  for (const c of classes) {
    if (c.trial_pending) {
      out.set(c.id, 0);
    } else if (c.package_id) {
      const used = progressByPackage.get(c.package_id)?.used;
      if (used !== undefined) out.set(c.id, used + 1);
    } else {
      const used = looseUsed.get(c.id);
      if (used !== undefined) out.set(c.id, used + 1);
    }
  }
  return out;
}

/** Half-hour blocks the teacher has marked BUSY — everything not listed here defaults to free. */
export function listBusySlots(teacherId: number): BusySlotRow[] {
  return db
    .prepare(
      "SELECT * FROM availability WHERE teacher_id = ? ORDER BY day_of_week, start_time"
    )
    .all(teacherId) as BusySlotRow[];
}

/**
 * Hai khoảng thời gian (tính bằng phút từ 00:00) có đè lên nhau không.
 * Nhận số chứ không nhận "HH:MM": lớp tối muộn kết thúc lúc 24:00 hoặc qua
 * nửa đêm, chuỗi giờ đã vòng về "00:00" thì so sánh ra sai.
 */
function rangesOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && aEnd > bStart;
}

/**
 * Mọi thứ giáo viên đã chiếm chỗ trong tuần: khung tự đánh dấu bận + lớp đang
 * dạy. Đọc một lần rồi kiểm tra trong bộ nhớ, để quét cả lưới ngày×giờ (hàng
 * trăm ô, như lúc gợi ý giờ dời lớp) không thành hàng trăm truy vấn.
 */
function loadTeacherBusyRanges(
  teacherId: number,
  excludeClassId?: number
): Map<number, { start: number; end: number }[]> {
  const byDay = new Map<number, { start: number; end: number }[]>();
  const push = (day: number, startTime: string, durationMinutes: number) => {
    const range = {
      start: toMinutesOfDay(startTime),
      end: endMinutesOfDay(startTime, durationMinutes),
    };
    const list = byDay.get(day);
    if (list) list.push(range);
    else byDay.set(day, [range]);
  };

  // Ô bận luôn là một khối 30 phút (toggleBusySlotAction ghi vậy), nên tính lại
  // giờ kết thúc từ giờ bắt đầu thay vì đọc end_time đã lưu — ô 23:30 lưu
  // end_time là "00:00", đọc thẳng sẽ thành khoảng âm.
  for (const slot of listBusySlots(teacherId)) {
    push(slot.day_of_week, slot.start_time, 30);
  }

  const existingClasses = db
    .prepare(
      `SELECT day_of_week, start_time, duration_minutes FROM classes
       WHERE teacher_id = ? AND schedule_type = 'fixed' AND status = 'active' AND id != ?`
    )
    .all(teacherId, excludeClassId ?? -1) as {
    day_of_week: number;
    start_time: string;
    duration_minutes: number;
  }[];
  for (const c of existingClasses) {
    push(c.day_of_week, c.start_time, c.duration_minutes);
  }
  return byDay;
}

function isRangeFree(
  busyByDay: Map<number, { start: number; end: number }[]>,
  dayOfWeek: number,
  startTime: string,
  durationMinutes: number
): boolean {
  const start = toMinutesOfDay(startTime);
  const end = endMinutesOfDay(startTime, durationMinutes);
  const busy = busyByDay.get(dayOfWeek);
  return !busy?.some((b) => rangesOverlap(start, end, b.start, b.end));
}

/**
 * Free unless the requested time range overlaps a slot the teacher marked
 * busy, or a class they already teach. `excludeClassId` leaves out one
 * class from the "already teaching" check — pass the class being edited so
 * its own currently-assigned teacher doesn't show as unavailable for it.
 */
export function isTeacherAvailable(
  teacherId: number,
  dayOfWeek: number,
  startTime: string,
  durationMinutes: number,
  excludeClassId?: number
): boolean {
  const busyByDay = loadTeacherBusyRanges(teacherId, excludeClassId);
  return isRangeFree(busyByDay, dayOfWeek, startTime, durationMinutes);
}

export interface FreeSlotOption {
  /** YYYY-MM-DD */
  date: string;
  /** HH:MM */
  time: string;
  dayOfWeek: number;
}

/**
 * Những khung giờ trong `days` ngày tới mà giáo viên còn trống, để học viên
 * chọn khi xin dời buổi — khách chỉ thấy giờ giáo viên dạy được, khỏi hẹn tới
 * hẹn lui. Bỏ qua giờ đã qua trong hôm nay và giờ quá sát (dưới `minLeadHours`
 * tiếng nữa), vì giáo viên cũng cần thời gian sắp xếp.
 */
export function listTeacherFreeSlots(opts: {
  teacherId: number;
  durationMinutes: number;
  days: number;
  excludeClassId?: number;
  minLeadHours?: number;
}): FreeSlotOption[] {
  const { teacherId, durationMinutes, days, excludeClassId, minLeadHours = 2 } = opts;
  const busyByDay = loadTeacherBusyRanges(teacherId, excludeClassId);
  const from = now();
  const earliest = new Date(from.getTime() + minLeadHours * 60 * 60 * 1000);
  const out: FreeSlotOption[] = [];

  for (let i = 0; i < days; i++) {
    const date = addDays(from, i);
    const dayOfWeek = date.getDay();
    const iso = toISODate(date);
    for (const time of TIME_SLOTS) {
      const [h, m] = time.split(":").map(Number);
      const at = new Date(date.getFullYear(), date.getMonth(), date.getDate(), h, m);
      if (at < earliest) continue;
      if (isRangeFree(busyByDay, dayOfWeek, time, durationMinutes)) {
        out.push({ date: iso, time, dayOfWeek });
      }
    }
  }
  return out;
}

/** Một buổi sắp tới của giáo viên, gom theo khách để dời cả cụm cho gọn. */
export interface TeacherUpcomingSession {
  cls: ClassRow;
  /** YYYY-MM-DD */
  date: string;
  /** HH:MM */
  time: string;
  daysAway: number;
  /** Buổi đã ghi vào sổ (dời, nghỉ, GV vắng) — hiện để biết chứ không dời tiếp. */
  recorded: { status: AttendanceStatus; toDate: string | null; toTime: string | null } | null;
  /** Đơn học viên xin dời buổi này đang chờ duyệt. */
  pendingRequest: boolean;
}

/**
 * Buổi sắp tới của tất cả lớp giáo viên đang phụ trách.
 *
 * Gom theo khách chứ không theo lớp: một khách học thứ 2 và thứ 5 là hai dòng
 * `classes` khác nhau, mà lúc khách xin dời thì thường xin dời cả tuần — để
 * cạnh nhau thì giáo viên dời hai buổi trong một chỗ, khỏi đi tìm hai lớp.
 */
export function listUpcomingSessionsForTeacher(
  teacherId: number,
  days = REMINDER_DAYS
): { customer: string; phone: string | null; sessions: TeacherUpcomingSession[] }[] {
  const classes = db
    .prepare(
      "SELECT * FROM classes WHERE teacher_id = ? AND status = 'active' AND schedule_type = 'fixed'"
    )
    .all(teacherId) as ClassRow[];
  if (classes.length === 0) return [];

  const ids = classes.map((c) => c.id);
  const ph = ids.map(() => "?").join(",");
  const today = now();
  const todayStr = toISODate(today);

  const recorded = new Map<string, { status: AttendanceStatus; toDate: string | null; toTime: string | null }>();
  for (const a of db
    .prepare(
      `SELECT class_id, session_date, status, rescheduled_to_date, rescheduled_to_time
       FROM attendance WHERE class_id IN (${ph}) AND session_date >= ?`
    )
    .all(...ids, todayStr) as {
    class_id: number;
    session_date: string;
    status: AttendanceStatus;
    rescheduled_to_date: string | null;
    rescheduled_to_time: string | null;
  }[]) {
    recorded.set(`${a.class_id}|${a.session_date}`, {
      status: a.status,
      toDate: a.rescheduled_to_date,
      toTime: a.rescheduled_to_time,
    });
  }

  const pending = new Set<string>();
  for (const r of db
    .prepare(`SELECT class_id, session_date FROM reschedule_requests WHERE class_id IN (${ph}) AND status = 'pending'`)
    .all(...ids) as { class_id: number; session_date: string }[]) {
    pending.add(`${r.class_id}|${r.session_date}`);
  }

  const groups = new Map<string, { customer: string; phone: string | null; sessions: TeacherUpcomingSession[] }>();
  for (const cls of classes) {
    for (let i = 0; i < days; i++) {
      const date = addDays(today, i);
      if (date.getDay() !== cls.day_of_week) continue;
      const iso = toISODate(date);
      if (iso < scheduleStart(cls)) continue;
      const key = `${cls.id}|${iso}`;
      const rec = recorded.get(key) ?? null;
      // Buổi đã dạy xong thì thôi hiện; buổi đã ghi khác thì vẫn hiện để biết.
      if (rec?.status === "completed") continue;
      // Gom theo người đứng tên: phụ huynh nếu có, không thì tên học viên.
      const customer = cls.guardian_name?.trim() || cls.student_name;
      const gk = `${customer}|${cls.student_phone ?? ""}`;
      let g = groups.get(gk);
      if (!g) {
        g = { customer, phone: cls.student_phone ?? null, sessions: [] };
        groups.set(gk, g);
      }
      g.sessions.push({
        cls,
        date: iso,
        time: cls.start_time,
        daysAway: i,
        recorded: rec,
        pendingRequest: pending.has(key),
      });
    }
  }

  for (const g of groups.values()) {
    g.sessions.sort((a, b) => (a.date === b.date ? a.time.localeCompare(b.time) : a.date.localeCompare(b.date)));
  }
  return [...groups.values()].sort((a, b) =>
    a.sessions[0].date.localeCompare(b.sessions[0].date)
  );
}

export function getAttendance(classId: number, sessionDate: string): AttendanceRow | undefined {
  return db
    .prepare("SELECT * FROM attendance WHERE class_id = ? AND session_date = ?")
    .get(classId, sessionDate) as AttendanceRow | undefined;
}

export interface AttendanceWithContext extends AttendanceRow {
  student_name: string;
  teacher_label: string | null;
  student_user_id: number | null;
  /** Nhóm Messenger của lớp — để gửi bản sao điểm danh khi sửa lại. */
  class_messenger_url?: string | null;
  /** Thời lượng lớp (phút) — lương buổi tính theo bảng 60/45/30 phút. */
  class_duration_minutes?: number | null;
  /** Mức lương GV (60 phút) chốt riêng cho lớp, nếu có. */
  class_teacher_rate60?: number | null;
  /** Giờ học cố định của lớp — xét lớp khuya được sửa điểm danh tới trưa hôm sau. */
  class_start_time?: string | null;
  teacher_name: string;
  /** Số sao khách đã chấm cho buổi này, null nếu chưa chấm. */
  rating_stars: number | null;
}

export function listAttendance(filter?: {
  teacherId?: number;
  from?: string;
  to?: string;
  classId?: number;
  /** Nhiều lớp cùng lúc (vd. các buổi trong tuần dùng chung một gói). */
  classIds?: number[];
}): AttendanceWithContext[] {
  const clauses: string[] = [];
  const params: Record<string, unknown> = {};
  if (filter?.classIds?.length) {
    const ids = filter.classIds.filter((n) => Number.isInteger(n));
    clauses.push(`a.class_id IN (${ids.join(",") || "0"})`);
  }
  if (filter?.teacherId) {
    clauses.push("a.teacher_id = @teacherId");
    params.teacherId = filter.teacherId;
  }
  if (filter?.classId) {
    clauses.push("a.class_id = @classId");
    params.classId = filter.classId;
  }
  if (filter?.from) {
    clauses.push("a.session_date >= @from");
    params.from = filter.from;
  }
  if (filter?.to) {
    clauses.push("a.session_date <= @to");
    params.to = filter.to;
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  return db
    .prepare(
      `SELECT a.*, c.student_name as student_name, c.teacher_label, c.student_user_id, c.messenger_url AS class_messenger_url, c.duration_minutes AS class_duration_minutes, c.teacher_rate60 AS class_teacher_rate60, c.start_time AS class_start_time, u.name as teacher_name,
              r.stars as rating_stars
       FROM attendance a
       JOIN classes c ON c.id = a.class_id
       JOIN users u ON u.id = a.teacher_id
       LEFT JOIN session_ratings r
         ON r.class_id = a.class_id AND r.session_date = a.session_date
       ${where}
       ORDER BY a.session_date DESC, a.check_in_time DESC`
    )
    .all(params) as AttendanceWithContext[];
}

export interface PayrollRow {
  teacher_id: number;
  teacher_name: string;
  pay_per_session: number | null;
  completed_sessions: number;
  trial_sessions: number;
  /** Số buổi đã dạy nhưng điểm danh bù (ghi sau ngày học). */
  late_sessions: number;
  /** Trong số đó, bao nhiêu buổi vượt hạn mức được tha nên không tính công. */
  unpaid_late_sessions: number;
  /** Tiền bị trừ vì các buổi không tính công ở trên. */
  late_deduction: number;
  /** Tiền công các buổi thường (đã tính theo thời lượng lớp 60/45/30 phút). */
  session_pay: number;
  /** Số buổi theo thời lượng: [{ minutes: 45, count: 8, unit: 100000 }, …]. */
  by_duration: { minutes: number; count: number; unit: number }[];
  /** Thưởng, tip, phụ cấp cộng thêm (hoặc trừ bớt, khi âm) trong kỳ. */
  adjustment_total: number;
  adjustments: PayrollAdjustmentRow[];
  total_pay: number;
}

export interface PayrollAdjustmentRow {
  id: number;
  teacher_id: number;
  amount: number;
  reason: string | null;
  adjustment_date: string;
}

/** Thưởng/phụ cấp trong kỳ, gom theo giáo viên. */
export function listPayrollAdjustments(from: string, to: string): PayrollAdjustmentRow[] {
  return db
    .prepare(
      `SELECT id, teacher_id, amount, reason, adjustment_date
       FROM payroll_adjustments
       WHERE adjustment_date >= ? AND adjustment_date <= ?
       ORDER BY adjustment_date, id`
    )
    .all(from, to) as PayrollAdjustmentRow[];
}

/**
 * Lương = số buổi "Đã dạy" × đơn giá, cộng buổi học thử theo giá riêng, trừ
 * các buổi điểm danh bù vượt hạn mức.
 *
 * Quy định điểm danh bù: mỗi kỳ tính lương, `quota` lần đầu vẫn được tính công
 * bình thường; từ lần kế tiếp trở đi buổi đó không tính công, vì điểm danh và
 * ghi nội dung bài học đúng buổi là việc bắt buộc — khách hàng đọc phần nội
 * dung đó trong trang học viên. Buổi học thử không nằm trong diện trừ.
 */
export function computePayroll(from: string, to: string, quota?: number): PayrollRow[] {
  const freeQuota = quota ?? getLateCheckinQuota();
  const rows = db
    .prepare(
      `SELECT u.id as teacher_id, u.name as teacher_name, u.pay_per_session as pay_per_session,
              SUM(CASE WHEN a.id IS NOT NULL AND a.is_trial = 0 THEN 1 ELSE 0 END) as completed_sessions,
              SUM(CASE WHEN a.id IS NOT NULL AND a.is_trial = 1 THEN 1 ELSE 0 END) as trial_sessions,
              SUM(CASE WHEN a.id IS NOT NULL AND a.is_trial = 0 AND a.late_checkin = 1 THEN 1 ELSE 0 END) as late_sessions
       FROM users u
       LEFT JOIN attendance a ON a.teacher_id = u.id
         AND ${PAID_SESSION_SQL} AND a.session_date >= ? AND a.session_date <= ?
       WHERE u.role = 'teacher'
       GROUP BY u.id
       ORDER BY u.name`
    )
    .all(from, to) as Omit<
    PayrollRow,
    "total_pay" | "unpaid_late_sessions" | "late_deduction" | "adjustment_total" | "adjustments" | "session_pay" | "by_duration"
  >[];

  // Buổi thường theo thời lượng lớp — lương mỗi buổi tra bảng 60/45/30 phút.
  const durRows = db
    .prepare(
      `SELECT a.teacher_id, COALESCE(c.duration_minutes, 60) AS minutes, c.teacher_rate60 AS class_rate, COUNT(*) AS n
         FROM attendance a JOIN classes c ON c.id = a.class_id
        WHERE a.is_trial = 0 AND ${PAID_SESSION_SQL} AND a.session_date >= ? AND a.session_date <= ?
        GROUP BY a.teacher_id, minutes, class_rate`
    )
    .all(from, to) as { teacher_id: number; minutes: number; class_rate: number | null; n: number }[];
  const durByTeacher = new Map<number, { minutes: number; class_rate: number | null; n: number }[]>();
  for (const d of durRows) durByTeacher.set(d.teacher_id, [...(durByTeacher.get(d.teacher_id) ?? []), d]);

  const adjustmentsByTeacher = new Map<number, PayrollAdjustmentRow[]>();
  for (const a of listPayrollAdjustments(from, to)) {
    const list = adjustmentsByTeacher.get(a.teacher_id) ?? [];
    list.push(a);
    adjustmentsByTeacher.set(a.teacher_id, list);
  }

  // Buổi điểm danh bù không tính công: quá 48h, hoặc vượt hạn mức tháng (lib/late-rules.ts).
  const lateRows = db
    .prepare(
      `SELECT a.id, a.teacher_id, a.session_date, COALESCE(c.duration_minutes, 60) AS minutes, c.teacher_rate60 AS class_rate
         FROM attendance a JOIN classes c ON c.id = a.class_id
        WHERE a.late_checkin = 1 AND a.is_trial = 0 AND ${PAID_SESSION_SQL} AND a.session_date >= ? AND a.session_date <= ?`
    )
    .all(from, to) as { id: number; teacher_id: number; session_date: string; minutes: number; class_rate: number | null }[];
  const verdicts = lateVerdictsFor(lateRows, freeQuota);
  const unpaidByTeacher = new Map<number, number>();
  const unpaidMinutes = new Map<number, { minutes: number; class_rate: number | null }[]>();
  for (const l of lateRows) {
    const v = verdicts.get(l.id);
    if (v && v.verdict !== "free") {
      unpaidByTeacher.set(l.teacher_id, (unpaidByTeacher.get(l.teacher_id) ?? 0) + 1);
      unpaidMinutes.set(l.teacher_id, [...(unpaidMinutes.get(l.teacher_id) ?? []), l]);
    }
  }

  return rows.map((r) => {
    const unpaid = unpaidByTeacher.get(r.teacher_id) ?? 0;
    const rate = r.pay_per_session || 0;
    // Lớp đã chốt mức lương riêng lúc đăng ký thì dùng mức đó, không thì mức chung của GV.
    const deduction = (unpaidMinutes.get(r.teacher_id) ?? []).reduce(
      (s, m) => s + payForDuration(m.class_rate || rate, m.minutes),
      0
    );
    const merged = new Map<string, { minutes: number; count: number; unit: number }>();
    for (const d of durByTeacher.get(r.teacher_id) ?? []) {
      const unit = payForDuration(d.class_rate || rate, d.minutes);
      const k = `${d.minutes}|${unit}`;
      const cur = merged.get(k) ?? { minutes: d.minutes, count: 0, unit };
      cur.count += d.n;
      merged.set(k, cur);
    }
    const byDuration = [...merged.values()].sort((a, b) => b.minutes - a.minutes || b.unit - a.unit);
    const sessionPay = byDuration.reduce((s, d) => s + d.count * d.unit, 0);
    const adjustments = adjustmentsByTeacher.get(r.teacher_id) ?? [];
    const adjustmentTotal = adjustments.reduce((sum, a) => sum + a.amount, 0);
    return {
      ...r,
      unpaid_late_sessions: unpaid,
      late_deduction: deduction,
      session_pay: sessionPay,
      by_duration: byDuration,
      adjustment_total: adjustmentTotal,
      adjustments,
      total_pay:
        sessionPay +
        TRIAL_SESSION_RATE * r.trial_sessions -
        deduction +
        adjustmentTotal,
    };
  });
}

export function listPayments(
  from: string,
  to: string
): (PaymentRow & { student_name: string | null; guardian_name: string | null })[] {
  return db
    .prepare(
      `SELECT p.*, c.student_name as student_name, c.guardian_name as guardian_name
       FROM payments p
       LEFT JOIN classes c ON c.id = p.class_id
       WHERE p.paid_at >= ? AND p.paid_at <= ?
       ORDER BY p.paid_at DESC, p.id DESC`
    )
    .all(from, to) as (PaymentRow & {
    student_name: string | null;
    guardian_name: string | null;
  })[];
}

export function listExpenses(from: string, to: string): ExpenseRow[] {
  return db
    .prepare(
      `SELECT * FROM expenses WHERE expense_date >= ? AND expense_date <= ?
       ORDER BY expense_date DESC, id DESC`
    )
    .all(from, to) as ExpenseRow[];
}

export interface RevenueSummary {
  totalRevenue: number;
  totalPayroll: number;
  totalExpenses: number;
  profit: number;
}

export function getRevenueSummary(from: string, to: string): RevenueSummary {
  const totalRevenue = (
    db
      .prepare("SELECT COALESCE(SUM(amount), 0) as s FROM payments WHERE paid_at >= ? AND paid_at <= ?")
      .get(from, to) as { s: number }
  ).s;
  const totalExpenses = (
    db
      .prepare(
        "SELECT COALESCE(SUM(amount), 0) as s FROM expenses WHERE expense_date >= ? AND expense_date <= ?"
      )
      .get(from, to) as { s: number }
  ).s;
  const totalPayroll = computePayroll(from, to).reduce((sum, r) => sum + r.total_pay, 0);
  return {
    totalRevenue,
    totalPayroll,
    totalExpenses,
    profit: totalRevenue - totalPayroll - totalExpenses,
  };
}

export function listUnreadNotifications(userId: number): NotificationRow[] {
  return db
    .prepare(
      "SELECT * FROM notifications WHERE user_id = ? AND read_at IS NULL ORDER BY created_at DESC"
    )
    .all(userId) as NotificationRow[];
}

export function notifyUser(userId: number, message: string, classId: number | null = null) {
  db.prepare("INSERT INTO notifications (user_id, message, class_id) VALUES (?, ?, ?)").run(
    userId,
    message,
    classId
  );

  // Ai đã nối Telegram thì nhận luôn trên điện thoại, khỏi phải vào web mới
  // thấy. Nạp động để queries.ts không kéo theo phần Telegram khi chưa bật,
  // và để hai tệp không tham chiếu vòng lẫn nhau.
  void import("./telegram")
    .then((m) => m.pushNotification(userId, message))
    .catch(() => {});
}

/** Đăng ký học thử từ trang chủ, mới nhất lên đầu. */
export function listTrialRequests(status?: TrialRequestStatus): TrialRequestRow[] {
  const sql = status
    ? "SELECT * FROM trial_requests WHERE status = ? ORDER BY created_at DESC, id DESC"
    : "SELECT * FROM trial_requests ORDER BY created_at DESC, id DESC";
  return (status ? db.prepare(sql).all(status) : db.prepare(sql).all()) as TrialRequestRow[];
}

export function getTrialRequest(id: number): TrialRequestRow | undefined {
  return db.prepare("SELECT * FROM trial_requests WHERE id = ?").get(id) as
    | TrialRequestRow
    | undefined;
}

/** Số đăng ký học thử chưa ai đụng tới — hiện thành badge ở menu admin. */
export function countNewTrialRequests(): number {
  return (
    db.prepare("SELECT COUNT(*) as c FROM trial_requests WHERE status = 'new'").get() as {
      c: number;
    }
  ).c;
}

// ---------------------------------------------------------------------------
// Cấu hình trung tâm (bảng settings)
// ---------------------------------------------------------------------------

export function getSetting(key: string): string | null {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as
    | { value: string }
    | undefined;
  return row?.value ?? null;
}

export function setSetting(key: string, value: string) {
  db.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  ).run(key, value);
}

export const CONTACT_KEYS = { facebook: "contact_facebook", zalo: "contact_zalo" } as const;

export const LATE_CHECKIN_QUOTA_KEY = "late_checkin_free_quota";

/** Số lần điểm danh bù được tha mỗi kỳ lương — lấy từ Cài đặt, chưa khai thì dùng mặc định. */
export function getLateCheckinQuota(): number {
  // Quy định đổi từ "2 lần/kỳ" sang "4 tiết/tháng, bù trong 48h": chuyển một lần
  // giá trị cũ còn để mặc định (2) sang 4; quản lý vẫn đổi lại được trong Cài đặt.
  if (getSetting("late_quota_month_v1") == null) {
    if (getSetting(LATE_CHECKIN_QUOTA_KEY) === "2") setSetting(LATE_CHECKIN_QUOTA_KEY, String(LATE_CHECKIN_FREE_QUOTA));
    setSetting("late_quota_month_v1", "1");
  }
  const raw = getSetting(LATE_CHECKIN_QUOTA_KEY);
  const n = raw == null ? NaN : Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : LATE_CHECKIN_FREE_QUOTA;
}

/**
 * Facebook + Zalo của trung tâm, dùng cho nút liên hệ ở trang chủ và trang học
 * viên. Chưa khai thì trả null và nút tương ứng không hiện — thà thiếu một nút
 * còn hơn dẫn khách tới link sai.
 */
export function getCenterContact(): CenterContact {
  return {
    facebook: getSetting(CONTACT_KEYS.facebook) || null,
    zalo: getSetting(CONTACT_KEYS.zalo) || null,
  };
}

// ---------------------------------------------------------------------------
// Nhắc lịch + xin dời buổi
// ---------------------------------------------------------------------------

export interface UpcomingSession {
  cls: ClassWithTeacher;
  /** YYYY-MM-DD */
  date: string;
  /** HH:MM */
  time: string;
  /** 0 = hôm nay, 1 = ngày mai... */
  daysAway: number;
  /** Buổi bù đã chốt từ một buổi bị dời trước đó. */
  isMakeup: boolean;
  /** Đơn xin dời buổi này đang chờ duyệt, nếu có. */
  pendingRequest: RescheduleRequestRow | null;
  /** Học viên đã bấm "Xác nhận tham gia" cho buổi này. */
  confirmed: boolean;
  /**
   * Buổi đã có trong sổ điểm danh nhưng chưa dạy (xin nghỉ, dời lịch, GV vắng)
   * — vẫn hiện để học viên thấy kết quả yêu cầu của mình, chỉ là hết thao tác
   * được. `null` là buổi bình thường chưa ghi gì.
   */
  recorded: { status: AttendanceStatus; countsAsUsed: boolean } | null;
}

/**
 * Các buổi sắp tới của học viên trong `days` ngày tới, để nhắc lịch ngay đầu
 * trang. Gồm buổi cố định hàng tuần (trừ những buổi đã điểm danh rồi) và buổi
 * học bù đã chốt. Lớp linh động không có lịch cố định nên không nhắc được.
 */
export function listUpcomingSessionsForStudent(
  studentUserId: number,
  days = REMINDER_DAYS
): UpcomingSession[] {
  const classes = listClassesForStudent(studentUserId).filter((c) => c.status === "active");
  if (classes.length === 0) return [];

  const classIds = classes.map((c) => c.id);
  const placeholders = classIds.map(() => "?").join(",");
  const today = now();
  const todayStr = toISODate(today);
  const lastStr = toISODate(addDays(today, days - 1));

  // Buổi đã dạy xong thì thôi nhắc; buổi đã ghi nhưng chưa dạy (xin nghỉ, dời
  // lịch) vẫn hiện kèm trạng thái, để học viên thấy yêu cầu của mình đã vào sổ.
  const recordedByKey = new Map<string, { status: AttendanceStatus; countsAsUsed: boolean }>();
  const doneKeys = new Set<string>();
  for (const a of db
    .prepare(
      `SELECT class_id, session_date, status, counts_as_used FROM attendance
       WHERE class_id IN (${placeholders}) AND session_date >= ?`
    )
    .all(...classIds, todayStr) as {
    class_id: number;
    session_date: string;
    status: AttendanceStatus;
    counts_as_used: number;
  }[]) {
    const key = `${a.class_id}|${a.session_date}`;
    if (a.status === "completed") doneKeys.add(key);
    else recordedByKey.set(key, { status: a.status, countsAsUsed: !!a.counts_as_used });
  }

  const confirmed = listConfirmedSessions(classIds, todayStr);

  const pendingByKey = new Map<string, RescheduleRequestRow>();
  for (const r of db
    .prepare(
      `SELECT * FROM reschedule_requests
       WHERE class_id IN (${placeholders}) AND status = 'pending'`
    )
    .all(...classIds) as RescheduleRequestRow[]) {
    pendingByKey.set(`${r.class_id}|${r.session_date}`, r);
  }

  const out: UpcomingSession[] = [];

  for (const cls of classes) {
    if (cls.schedule_type !== "fixed") continue;
    for (let i = 0; i < days; i++) {
      const date = addDays(today, i);
      if (date.getDay() !== cls.day_of_week) continue;
      const iso = toISODate(date);
      if (iso < scheduleStart(cls)) continue;
      const key = `${cls.id}|${iso}`;
      if (doneKeys.has(key)) continue;
      out.push({
        cls,
        date: iso,
        time: cls.start_time,
        daysAway: i,
        isMakeup: false,
        pendingRequest: pendingByKey.get(key) ?? null,
        confirmed: confirmed.has(key),
        recorded: recordedByKey.get(key) ?? null,
      });
    }
  }

  // Buổi hẹn của lớp linh động.
  for (const p of db
    .prepare(
      `SELECT class_id, session_date, start_time FROM planned_sessions
        WHERE class_id IN (${placeholders}) AND session_date >= ? AND session_date <= ?`
    )
    .all(...classIds, todayStr, lastStr) as { class_id: number; session_date: string; start_time: string }[]) {
    const cls = classes.find((c) => c.id === p.class_id);
    if (!cls || cls.schedule_type !== "flexible") continue;
    const key = `${p.class_id}|${p.session_date}`;
    if (doneKeys.has(key)) continue;
    out.push({
      cls,
      date: p.session_date,
      time: p.start_time,
      daysAway: Math.round(
        (new Date(`${p.session_date}T00:00:00`).getTime() - new Date(`${todayStr}T00:00:00`).getTime()) / 86_400_000
      ),
      isMakeup: false,
      pendingRequest: pendingByKey.get(key) ?? null,
      confirmed: confirmed.has(key),
      recorded: recordedByKey.get(key) ?? null,
    });
  }

  // Buổi bù đã chốt: nằm trong chính bản ghi điểm danh của buổi bị dời.
  const makeups = db
    .prepare(
      `SELECT class_id, rescheduled_to_date as date, rescheduled_to_time as time FROM attendance
       WHERE class_id IN (${placeholders}) AND rescheduled_to_date IS NOT NULL
         AND rescheduled_to_date >= ? AND rescheduled_to_date <= ?`
    )
    .all(...classIds, todayStr, lastStr) as {
    class_id: number;
    date: string;
    time: string | null;
  }[];
  const byId = new Map(classes.map((c) => [c.id, c]));
  for (const m of makeups) {
    const cls = byId.get(m.class_id);
    if (!cls) continue;
    out.push({
      cls,
      date: m.date,
      time: m.time || cls.start_time,
      daysAway: Math.round(
        (new Date(`${m.date}T00:00:00`).getTime() -
          new Date(`${todayStr}T00:00:00`).getTime()) /
          86400000
      ),
      isMakeup: true,
      pendingRequest: null,
      confirmed: confirmed.has(`${cls.id}|${m.date}`),
      recorded: null,
    });
  }

  return out.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
}

export interface RescheduleRequestWithContext extends RescheduleRequestRow {
  student_name: string;
  teacher_label: string | null;
  guardian_name: string | null;
  subject: string;
  teacher_id: number | null;
  teacher_name: string | null;
  duration_minutes: number;
  requester_name: string;
}

export function listRescheduleRequests(filter?: {
  teacherId?: number;
  studentUserId?: number;
  status?: RescheduleStatus;
  limit?: number;
}): RescheduleRequestWithContext[] {
  const clauses: string[] = [];
  const params: Record<string, unknown> = {};
  if (filter?.teacherId) {
    clauses.push("c.teacher_id = @teacherId");
    params.teacherId = filter.teacherId;
  }
  if (filter?.studentUserId) {
    clauses.push("r.requested_by = @studentUserId");
    params.studentUserId = filter.studentUserId;
  }
  if (filter?.status) {
    clauses.push("r.status = @status");
    params.status = filter.status;
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const limit = filter?.limit ? `LIMIT ${Number(filter.limit)}` : "";
  return db
    .prepare(
      `SELECT r.*, c.student_name, c.teacher_label, c.guardian_name, c.subject, c.teacher_id, c.duration_minutes,
              t.name as teacher_name, u.name as requester_name
       FROM reschedule_requests r
       JOIN classes c ON c.id = r.class_id
       LEFT JOIN users t ON t.id = c.teacher_id
       JOIN users u ON u.id = r.requested_by
       ${where}
       ORDER BY r.status = 'pending' DESC, r.created_at DESC ${limit}`
    )
    .all(params) as RescheduleRequestWithContext[];
}

/** Số đơn xin dời buổi đang chờ duyệt — hiện thành badge ở menu. */
export function countPendingRescheduleRequests(teacherId?: number): number {
  const sql = teacherId
    ? `SELECT COUNT(*) as c FROM reschedule_requests r JOIN classes c ON c.id = r.class_id
       WHERE r.status = 'pending' AND c.teacher_id = ?`
    : "SELECT COUNT(*) as c FROM reschedule_requests WHERE status = 'pending'";
  return (
    (teacherId ? db.prepare(sql).get(teacherId) : db.prepare(sql).get()) as { c: number }
  ).c;
}

/**
 * Khoá "classId|ngày" của những buổi học viên đã xác nhận tham gia, từ `from`
 * trở đi. Trả về Set để trang nào cũng tra được bằng một truy vấn.
 */
export function listConfirmedSessions(classIds: number[], from?: string): Set<string> {
  if (classIds.length === 0) return new Set();
  const placeholders = classIds.map(() => "?").join(",");
  const sql = `SELECT class_id, session_date FROM session_confirmations
     WHERE class_id IN (${placeholders})${from ? " AND session_date >= ?" : ""}`;
  const params = from ? [...classIds, from] : classIds;
  const rows = db.prepare(sql).all(...params) as { class_id: number; session_date: string }[];
  return new Set(rows.map((r) => `${r.class_id}|${r.session_date}`));
}

/** Lớp nào đã được học viên xác nhận tham gia trong đúng một ngày — dùng cho trang "Hôm nay". */
export function listConfirmedClassIdsOn(sessionDate: string): Set<number> {
  const rows = db
    .prepare("SELECT class_id FROM session_confirmations WHERE session_date = ?")
    .all(sessionDate) as { class_id: number }[];
  return new Set(rows.map((r) => r.class_id));
}

// ---------------------------------------------------------------------------
// Quên điểm danh / điểm danh bù
// ---------------------------------------------------------------------------

export interface MissedCheckin {
  cls: ClassWithTeacher;
  /** YYYY-MM-DD của buổi đã qua mà chưa có bản ghi điểm danh. */
  date: string;
  /** Đã trễ bao nhiêu ngày so với hôm nay. */
  daysLate: number;
}

/**
 * Buổi học cố định đã qua giờ mà chưa ai điểm danh — giáo viên còn nợ cả điểm
 * danh lẫn nội dung bài học cho khách. Chỉ tính từ ngày lớp được tạo trở đi và
 * trong `days` ngày gần nhất, để lớp mới nhập không kéo theo một đống buổi cũ
 * chưa từng tồn tại.
 */
export function listMissedCheckins(opts?: {
  teacherId?: number;
  days?: number;
}): MissedCheckin[] {
  const days = opts?.days ?? MISSED_CHECKIN_DAYS;
  const today = now();
  const fromStr = toISODate(addDays(today, -days));

  const classes = (
    opts?.teacherId ? listClassesForTeacher(opts.teacherId) : listClasses()
  ).filter((c) => c.status === "active" && c.schedule_type === "fixed" && c.teacher_id);
  // Không return sớm khi không có lớp cố định: lớp linh động có buổi hẹn vẫn
  // phải được nhắc quên điểm danh (xem phần planned_sessions bên dưới).

  const classIds = classes.map((c) => c.id);
  const placeholders = classIds.map(() => "?").join(",");
  const marked = new Set(
    classIds.length === 0
      ? []
      : (
          db
            .prepare(
              `SELECT class_id, session_date FROM attendance
               WHERE class_id IN (${placeholders}) AND session_date >= ?`
            )
            .all(...classIds, fromStr) as { class_id: number; session_date: string }[]
        ).map((a) => `${a.class_id}|${a.session_date}`)
  );

  // Khách bị nhập thành hai lớp trùng giờ: một lớp đã điểm danh là đủ.
  const slotsDone = checkedInSlots(fromStr, todayISO());
  // Buổi giáo viên đã báo "hôm đó không có buổi học".
  const dismissed = new Set(
    (
      db.prepare("SELECT class_id, session_date FROM missed_dismissals WHERE session_date >= ?").all(fromStr) as {
        class_id: number;
        session_date: string;
      }[]
    ).map((d) => `${d.class_id}|${d.session_date}`)
  );

  const out: MissedCheckin[] = [];
  // Buổi hẹn của lớp linh động đã qua ngày mà chưa điểm danh.
  const flexIds = (opts?.teacherId ? listClassesForTeacher(opts.teacherId) : listClasses())
    .filter((c) => c.status === "active" && c.schedule_type === "flexible" && c.teacher_id)
    .map((c) => [c.id, c] as const);
  if (flexIds.length) {
    const byId = new Map(flexIds);
    const todayStr = todayISO();
    const rows = db
      .prepare(
        `SELECT p.class_id, p.session_date, p.start_time FROM planned_sessions p
          WHERE p.class_id IN (${flexIds.map(() => "?").join(",")})
            AND p.session_date >= ? AND p.session_date < ?
            AND NOT EXISTS (SELECT 1 FROM attendance a WHERE a.class_id = p.class_id AND a.session_date = p.session_date)`
      )
      .all(...flexIds.map(([id]) => id), fromStr, todayStr) as { class_id: number; session_date: string; start_time: string }[];
    for (const r of rows) {
      if (dismissed.has(`${r.class_id}|${r.session_date}`)) continue;
      const cls = { ...byId.get(r.class_id)!, start_time: r.start_time };
      const daysLate = Math.round(
        (new Date(`${todayStr}T00:00:00`).getTime() - new Date(`${r.session_date}T00:00:00`).getTime()) / 86_400_000
      );
      out.push({ cls, date: r.session_date, daysLate });
    }
  }
  for (const cls of classes) {
    const createdDate = scheduleStart(cls);
    for (let i = 1; i <= days; i++) {
      const date = addDays(today, -i);
      if (date.getDay() !== cls.day_of_week) continue;
      const iso = toISODate(date);
      if (iso < fromStr || iso < createdDate) continue;
      if (marked.has(`${cls.id}|${iso}`) || dismissed.has(`${cls.id}|${iso}`)) continue;
      if (slotsDone.has(`${slotKeyOf(cls)}|${iso}`)) continue;
      out.push({ cls, date: iso, daysLate: i });
    }
    // Buổi hôm nay chưa tính là quên: tiết ngày nào điểm danh trong ngày đó là
    // đủ, không bắt phải ngay lúc hết giờ học.
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || a.cls.start_time.localeCompare(b.cls.start_time));
}

/** Số buổi quên điểm danh của từng giáo viên — dùng cho bảng lương và trang giáo vụ. */
export function countMissedCheckinsByTeacher(days?: number): Map<number, number> {
  const counts = new Map<number, number>();
  for (const m of listMissedCheckins({ days })) {
    if (m.cls.teacher_id == null) continue;
    counts.set(m.cls.teacher_id, (counts.get(m.cls.teacher_id) ?? 0) + 1);
  }
  return counts;
}

export interface PausedClassDue extends ClassWithTeacher {
  /** Còn bao nhiêu ngày tới ngày hẹn học lại; số âm là đã quá hạn. */
  daysUntilReturn: number;
}

/**
 * Lớp đang Tạm OFF mà ngày hẹn học lại đã tới gần (hoặc đã qua) — giáo vụ cần
 * gọi khách chốt lịch trước khi lớp rơi vào quên lãng. Lớp Tạm OFF chưa khai
 * ngày học lại thì không nhắc được, nên không tính vào đây.
 */
export function listPausedClassesDue(withinDays = PAUSE_RETURN_WARNING_DAYS): PausedClassDue[] {
  const today = now();
  const todayStr = toISODate(today);
  const limit = toISODate(addDays(today, withinDays));

  const rows = db
    .prepare(
      `SELECT c.*, u.name as teacher_name
       FROM classes c LEFT JOIN users u ON u.id = c.teacher_id
       WHERE c.status = 'paused' AND c.paused_until IS NOT NULL AND c.paused_until != ''
         AND c.paused_until <= ?
       ORDER BY c.paused_until`
    )
    .all(limit) as ClassWithTeacher[];

  return rows.map((c) => ({
    ...c,
    daysUntilReturn: Math.round(
      (new Date(`${c.paused_until}T00:00:00`).getTime() -
        new Date(`${todayStr}T00:00:00`).getTime()) /
        86400000
    ),
  }));
}

/**
 * Các buổi trong tuần của cùng một lớp — mọi dòng `classes` dùng chung
 * `package_id`, kể cả chính nó. Lớp chưa đăng ký gói thì chỉ có một buổi, vì
 * chưa có gì để nhóm chúng lại.
 */
export function listPackageSlots(cls: ClassRow): ClassRow[] {
  // Chưa có gói (VD gộp hai lớp đều chưa ghi số tiết): các buổi của cùng khách
  // nhận ra theo người + môn, giống trang Cập nhật lớp của giáo viên.
  const rows = cls.package_id
    ? (db.prepare("SELECT * FROM classes WHERE package_id = ? ORDER BY day_of_week, start_time").all(cls.package_id) as ClassRow[])
    : (
        db
          .prepare(
            "SELECT * FROM classes WHERE package_id IS NULL AND subject = ? AND deleted_at IS NULL ORDER BY day_of_week, start_time"
          )
          .all(cls.subject) as ClassRow[]
      ).filter(
        // Cùng bé và cùng phụ huynh — hai bé trùng tên khác nhà không bị coi là một khách.
        (c) =>
          personKey(c) === personKey(cls) &&
          foldVietnamese((c.guardian_name ?? "").trim().toLowerCase()) === foldVietnamese((cls.guardian_name ?? "").trim().toLowerCase())
      );
  // Buổi trùng thứ + giờ đã ngừng khi gộp lớp thì không hiện nữa.
  const shown = rows.filter((c) => !c.merged_into || c.id === cls.id);
  return shown.length ? shown : [cls];
}

// ---------------------------------------------------------------------------
// Tra cứu học viên (chăm sóc khách hàng)
// ---------------------------------------------------------------------------

export interface StudentProfile {
  /** Khoá gom nhóm: tài khoản học viên nếu có, không thì tên đã chuẩn hoá. */
  key: string;
  studentName: string;
  guardianName: string | null;
  phone: string | null;
  facebookUrl: string | null;
  /** Mọi lớp của người này, kể cả lớp đã kết thúc. */
  classes: ClassWithTeacher[];
  subjects: string[];
  teachers: string[];
  /** Gộp theo gói để hai buổi/tuần dùng chung gói không bị đếm hai lần. */
  totalSessions: number;
  usedSessions: number;
  remainingSessions: number;
  paid: number;
  outstanding: number;
  lastSession: { date: string; status: AttendanceStatus; lessonContent: string | null } | null;
  attendedCount: number;
  createdAt: string;
}

/**
 * Gộp toàn bộ dữ liệu của một học viên để chăm sóc khách hàng: một người có
 * thể học nhiều buổi/tuần, nhiều bộ môn, nhiều giáo viên — nhìn từng lớp rời
 * rạc thì không nắm được tình hình.
 *
 * Gom theo tài khoản học viên nếu lớp đã gắn tài khoản; còn lại gom theo tên,
 * đúng cách listSiblingClasses đang làm.
 */
export function listStudentProfiles(): StudentProfile[] {
  const classes = listClasses();
  if (classes.length === 0) return [];

  const progressByPackage = getPackageProgressForClasses(classes);
  const tuition = getTuitionStatusForClasses(classes);

  const lastByClass = new Map<
    number,
    { date: string; status: AttendanceStatus; lessonContent: string | null }
  >();
  const attendedByClass = new Map<number, number>();
  for (const a of db
    .prepare(
      `SELECT class_id, session_date, status, lesson_content,
              (SELECT COUNT(*) FROM attendance x
               WHERE x.class_id = a.class_id AND (x.status = 'completed' OR x.counts_as_used = 1)) as attended
       FROM attendance a
       WHERE a.id = (SELECT MAX(id) FROM attendance y WHERE y.class_id = a.class_id)`
    )
    .all() as {
    class_id: number;
    session_date: string;
    status: AttendanceStatus;
    lesson_content: string | null;
    attended: number;
  }[]) {
    lastByClass.set(a.class_id, {
      date: a.session_date,
      status: a.status,
      lessonContent: a.lesson_content,
    });
    attendedByClass.set(a.class_id, a.attended);
  }

  const groups = new Map<string, ClassWithTeacher[]>();
  for (const cls of classes) {
    const key = cls.student_user_id
      ? `u${cls.student_user_id}`
      : `n${cls.student_name.trim().toLowerCase()}`;
    const list = groups.get(key) ?? [];
    list.push(cls);
    groups.set(key, list);
  }

  const out: StudentProfile[] = [];
  for (const [key, list] of groups) {
    const seenPackages = new Set<number>();
    let total = 0;
    let used = 0;
    let remaining = 0;
    let paid = 0;
    let outstanding = 0;
    for (const cls of list) {
      if (cls.package_id && !seenPackages.has(cls.package_id)) {
        seenPackages.add(cls.package_id);
        const p = progressByPackage.get(cls.package_id);
        if (p) {
          total += p.total;
          used += p.used;
          remaining += p.remaining;
        }
        const t = tuition.get(cls.id);
        if (t) {
          paid += t.paid;
          outstanding += t.outstanding;
        }
      } else if (!cls.package_id) {
        const t = tuition.get(cls.id);
        if (t) paid += t.paid;
      }
    }

    // Buổi gần nhất trong tất cả các lớp của người này.
    let last: StudentProfile["lastSession"] = null;
    let attended = 0;
    for (const cls of list) {
      attended += attendedByClass.get(cls.id) ?? 0;
      const l = lastByClass.get(cls.id);
      if (l && (!last || l.date > last.date)) last = l;
    }

    const withInfo = list.find((c) => c.student_phone || c.facebook_url || c.guardian_name);
    out.push({
      key,
      studentName: list[0].student_name,
      guardianName: withInfo?.guardian_name ?? null,
      phone: withInfo?.student_phone ?? null,
      facebookUrl: withInfo?.facebook_url ?? null,
      classes: list.sort((a, b) => a.day_of_week - b.day_of_week),
      subjects: [...new Set(list.map((c) => c.subject))],
      teachers: [...new Set(list.map((c) => c.teacher_name).filter((n): n is string => !!n))],
      totalSessions: total,
      usedSessions: used,
      remainingSessions: remaining,
      paid,
      outstanding,
      lastSession: last,
      attendedCount: attended,
      createdAt: list.reduce((min, c) => (c.created_at < min ? c.created_at : min), list[0].created_at),
    });
  }

  return out.sort((a, b) => a.studentName.localeCompare(b.studentName, "vi"));
}

export interface CustomerProfile {
  key: string;
  /** Tên người đóng tiền: tên khách hàng nếu có, không thì chính học viên. */
  customerName: string;
  phones: string[];
  facebookUrl: string | null;
  /** Các học viên của khách này — phụ huynh hay đăng ký cho nhiều con. */
  students: StudentProfile[];
  classCount: number;
  totalSessions: number;
  usedSessions: number;
  remainingSessions: number;
  paid: number;
  outstanding: number;
  lastSession: StudentProfile["lastSession"];
}

/**
 * Gom học viên theo khách hàng. Một phụ huynh thường đăng ký nhiều lớp — cho
 * một bé học hai bộ môn, hoặc cho hai ba anh em cùng học — nên khi chăm sóc
 * phải nhìn cả nhà một lượt: còn bao nhiêu tiết, thiếu bao nhiêu học phí, gọi
 * số nào.
 *
 * Gom theo cột "TÊN KHÁCH HÀNG" vì đó chính là cách trung tâm nhận diện một
 * khách trong bảng của họ.
 */
export function listCustomerProfiles(): CustomerProfile[] {
  const groups = new Map<string, StudentProfile[]>();
  for (const p of listStudentProfiles()) {
    // Khoá là tên khách hàng viết thường: dòng nào không ghi khách hàng thì
    // học viên tự là khách. Nhờ vậy mẹ đăng ký lớp cho chính mình và lớp cho
    // con vẫn nằm chung một hồ sơ (bảng ghi tên mẹ ở cột khách hàng của con).
    const key = (p.guardianName ?? p.studentName).trim().toLowerCase();
    const list = groups.get(key) ?? [];
    list.push(p);
    groups.set(key, list);
  }

  const out: CustomerProfile[] = [];
  for (const [key, students] of groups) {
    let last: StudentProfile["lastSession"] = null;
    for (const s of students) {
      if (s.lastSession && (!last || s.lastSession.date > last.date)) last = s.lastSession;
    }
    const sum = (pick: (s: StudentProfile) => number) => students.reduce((n, s) => n + pick(s), 0);
    out.push({
      key,
      customerName: students[0].guardianName ?? students[0].studentName,
      phones: [...new Set(students.map((s) => s.phone).filter((v): v is string => !!v))],
      facebookUrl: students.find((s) => s.facebookUrl)?.facebookUrl ?? null,
      students,
      classCount: sum((s) => s.classes.length),
      totalSessions: sum((s) => s.totalSessions),
      usedSessions: sum((s) => s.usedSessions),
      remainingSessions: sum((s) => s.remainingSessions),
      paid: sum((s) => s.paid),
      outstanding: sum((s) => s.outstanding),
      lastSession: last,
    });
  }

  return out.sort((a, b) => a.customerName.localeCompare(b.customerName, "vi"));
}


/* ---------------------- Khách chấm sao buổi học ---------------------- */

export interface SessionRatingRow {
  id: number;
  class_id: number;
  teacher_id: number | null;
  session_date: string;
  stars: number;
  comment: string | null;
  created_at: string;
}

export interface RatingInvite {
  classId: number;
  sessionDate: string;
  teacherId: number;
  teacherName: string;
  studentName: string;
  subject: string;
  /** Điểm đã chấm, null nghĩa là khách chưa chấm. */
  rating: SessionRatingRow | null;
}

/** Tìm buổi học theo mã trong link chấm sao gửi cho khách. */
export function getRatingInvite(token: string): RatingInvite | undefined {
  const row = db
    .prepare(
      `SELECT a.class_id, a.session_date, a.teacher_id, u.name as teacher_name,
              c.student_name, c.subject
       FROM attendance a
       JOIN classes c ON c.id = a.class_id
       LEFT JOIN users u ON u.id = a.teacher_id
       WHERE a.rating_token = ? AND a.status = 'completed'`
    )
    .get(token) as
    | {
        class_id: number;
        session_date: string;
        teacher_id: number;
        teacher_name: string | null;
        student_name: string;
        subject: string;
      }
    | undefined;
  if (!row) return undefined;

  return {
    classId: row.class_id,
    sessionDate: row.session_date,
    teacherId: row.teacher_id,
    teacherName: row.teacher_name || "giáo viên",
    studentName: row.student_name,
    subject: row.subject,
    rating: getSessionRating(row.class_id, row.session_date) ?? null,
  };
}

export function getSessionRating(
  classId: number,
  sessionDate: string
): SessionRatingRow | undefined {
  return db
    .prepare("SELECT * FROM session_ratings WHERE class_id = ? AND session_date = ?")
    .get(classId, sessionDate) as SessionRatingRow | undefined;
}

export interface TeacherRating {
  count: number;
  average: number;
  /** Số buổi bị chấm 1–2 sao, cần xem lại. */
  low: number;
}

/** Điểm trung bình của từng giáo viên trong khoảng ngày. */
export function ratingsByTeacher(from?: string, to?: string): Map<number, TeacherRating> {
  const where = from && to ? "WHERE r.session_date >= ? AND r.session_date <= ?" : "";
  const rows = db
    .prepare(
      `SELECT teacher_id, COUNT(*) as count, AVG(stars) as average,
              SUM(CASE WHEN stars <= 2 THEN 1 ELSE 0 END) as low
       FROM session_ratings r ${where}
       GROUP BY teacher_id`
    )
    .all(...(from && to ? [from, to] : [])) as {
    teacher_id: number | null;
    count: number;
    average: number;
    low: number;
  }[];

  const out = new Map<number, TeacherRating>();
  for (const r of rows) {
    if (r.teacher_id === null) continue;
    out.set(r.teacher_id, {
      count: r.count,
      average: Math.round(r.average * 10) / 10,
      low: r.low,
    });
  }
  return out;
}

export interface RatingWithContext extends SessionRatingRow {
  student_name: string;
  teacher_label: string | null;
  teacher_name: string | null;
  subject: string;
}

/** Đánh giá gần đây, để giáo vụ đọc nhận xét của khách. */
export function listRecentRatings(limit = 30, teacherId?: number): RatingWithContext[] {
  return db
    .prepare(
      `SELECT r.*, c.student_name, c.teacher_label, c.subject, u.name as teacher_name
       FROM session_ratings r
       JOIN classes c ON c.id = r.class_id
       LEFT JOIN users u ON u.id = r.teacher_id
       ${teacherId ? "WHERE r.teacher_id = ?" : ""}
       ORDER BY r.id DESC LIMIT ?`
    )
    .all(...(teacherId ? [teacherId, limit] : [limit])) as RatingWithContext[];
}

export interface RatingSummary {
  count: number;
  average: number;
  low: number;
  /** Số buổi đã dạy trong kỳ, để biết bao nhiêu phần trăm khách chịu chấm. */
  sessions: number;
}

/** Tổng quan đánh giá toàn trung tâm trong một khoảng ngày. */
export function ratingSummary(from: string, to: string): RatingSummary {
  const r = db
    .prepare(
      `SELECT COUNT(*) as count, COALESCE(AVG(stars), 0) as average,
              SUM(CASE WHEN stars <= 2 THEN 1 ELSE 0 END) as low
         FROM session_ratings WHERE session_date >= ? AND session_date <= ?`
    )
    .get(from, to) as { count: number; average: number; low: number };
  const s = db
    .prepare(
      `SELECT COUNT(*) as n FROM attendance
        WHERE status = 'completed' AND session_date >= ? AND session_date <= ?`
    )
    .get(from, to) as { n: number };
  return {
    count: r.count,
    average: Math.round(r.average * 10) / 10,
    low: r.low ?? 0,
    sessions: s.n,
  };
}

/**
 * Đánh giá của khách trong một khoảng ngày, mới nhất trước.
 *
 * `maxStars` để lọc riêng những buổi bị chấm thấp — đó là thứ chủ trung tâm
 * cần đọc trước, trước khi khách bỏ học mà không nói gì.
 */
export function listRatings(opts: {
  from: string;
  to: string;
  maxStars?: number;
  teacherId?: number;
  limit?: number;
}): RatingWithContext[] {
  const clauses = ["r.session_date >= @from", "r.session_date <= @to"];
  if (opts.maxStars) clauses.push("r.stars <= @maxStars");
  if (opts.teacherId) clauses.push("r.teacher_id = @teacherId");
  return db
    .prepare(
      `SELECT r.*, c.student_name, c.teacher_label, c.subject, u.name as teacher_name
         FROM session_ratings r
         JOIN classes c ON c.id = r.class_id
         LEFT JOIN users u ON u.id = r.teacher_id
        WHERE ${clauses.join(" AND ")}
        ORDER BY r.id DESC LIMIT @limit`
    )
    .all({
      from: opts.from,
      to: opts.to,
      maxStars: opts.maxStars ?? null,
      teacherId: opts.teacherId ?? null,
      limit: opts.limit ?? 100,
    }) as RatingWithContext[];
}

/* ------------------ Tạo tài khoản học viên hàng loạt ------------------ */

export type AccountCandidateStatus = "ok" | "no_phone" | "link_existing" | "duplicate_phone";

export interface AccountCandidate {
  /** Khoá khách hàng, chính là khoá của listCustomerProfiles. */
  key: string;
  customerName: string;
  /** Số điện thoại dùng làm tên đăng nhập, đã chuẩn hoá. */
  login: string | null;
  studentNames: string[];
  subjects: string[];
  /** Lớp sẽ được gắn vào tài khoản. */
  classIds: number[];
  status: AccountCandidateStatus;
  /** Tài khoản học viên đã dùng số này — gắn lớp vào đây thay vì tạo mới. */
  existingAccount?: { id: number; name: string };
}

/**
 * Số điện thoại làm tên đăng nhập: bỏ khoảng trắng, dấu chấm, gạch nối và
 * ngoặc mà bảng Excel hay có, giữ lại dấu + của số nước ngoài.
 */
export function normalizeLoginPhone(raw: string): string {
  const cleaned = raw.replace(/[\s.()-]/g, "");
  return /^\+?\d{8,15}$/.test(cleaned) ? cleaned : "";
}

/**
 * Mã lớp của từng tài khoản học viên.
 *
 * Khách đăng nhập được bằng mã lớp, nên giáo vụ cần nhìn thấy mã ngay ở dòng
 * của khách để đọc cho họ, khỏi phải mở từng lớp ra tra.
 */
export function listClassCodesByStudent(): Map<number, string[]> {
  const rows = db
    .prepare(
      `SELECT student_user_id AS userId, code FROM classes
        WHERE student_user_id IS NOT NULL AND code IS NOT NULL AND code != ''
        ORDER BY code`
    )
    .all() as { userId: number; code: string }[];
  const out = new Map<number, string[]>();
  for (const r of rows) {
    const list = out.get(r.userId) ?? [];
    if (!list.includes(r.code)) list.push(r.code);
    out.set(r.userId, list);
  }
  return out;
}

/** Tài khoản học viên theo tên đăng nhập (số điện thoại) → tên chủ tài khoản. */
export function listStudentAccountsByLogin(): Map<string, string> {
  const rows = db
    .prepare("SELECT name, email FROM users WHERE role = 'student'")
    .all() as { name: string; email: string }[];
  return new Map(rows.map((r) => [r.email.toLowerCase(), r.name]));
}

/**
 * Khách đang học mà chưa có tài khoản đăng nhập.
 *
 * Dữ liệu cũ nhập từ Excel nên chỉ có lớp chứ không có tài khoản nào — tạo
 * tay từng cái cho hàng trăm lớp thì không ai làm, mà không có tài khoản thì
 * khách không xem được lịch, không chấm sao, không xin dời buổi.
 *
 * Gom theo khách hàng (mẹ đăng ký cho hai con vẫn là một tài khoản) và chỉ
 * lấy người còn lớp đang học — người nghỉ lâu rồi mà tạo tài khoản chỉ làm
 * rác danh sách.
 */
export function listAccountCandidates(): AccountCandidate[] {
  const accountsByLogin = new Map<string, { id: number; name: string; role: string }>();
  // Hai khách khác nhau khai cùng một số điện thoại (chép nhầm trong Excel,
  // hoặc hai nhà chung số): chỉ người đầu được tạo, người sau phải để giáo vụ
  // sửa số trước — gộp bừa là hai nhà nhìn thấy lớp của nhau.
  const claimedInThisBatch = new Set<string>();
  for (const u of db.prepare("SELECT id, name, email, role FROM users").all() as {
    id: number;
    name: string;
    email: string;
    role: string;
  }[]) {
    accountsByLogin.set(u.email.toLowerCase(), { id: u.id, name: u.name, role: u.role });
  }

  const out: AccountCandidate[] = [];
  for (const customer of listCustomerProfiles()) {
    const classes = customer.students
      .flatMap((s) => s.classes)
      .filter((c) => !c.student_user_id && classStage(c.stage).status !== "ended");
    if (classes.length === 0) continue;

    const login = customer.phones.map(normalizeLoginPhone).find(Boolean) ?? null;
    const existing = login ? accountsByLogin.get(login.toLowerCase()) : undefined;

    let status: AccountCandidateStatus;
    if (!login) {
      status = "no_phone";
    } else if (claimedInThisBatch.has(login.toLowerCase())) {
      status = "duplicate_phone";
    } else if (existing) {
      // Số này đã có tài khoản rồi — khách đăng ký thêm lớp chẳng hạn. Tạo
      // tài khoản thứ hai cùng số là không đăng nhập được, nên gắn lớp vào
      // tài khoản cũ. Chỉ gắn vào tài khoản học viên, và để giáo vụ tự tick
      // sau khi nhìn tên: hai gia đình dùng chung một số thì gắn nhầm là lộ
      // lớp của nhà người ta.
      status = existing.role === "student" ? "link_existing" : "no_phone";
    } else {
      status = "ok";
      claimedInThisBatch.add(login.toLowerCase());
    }

    out.push({
      key: customer.key,
      customerName: customer.customerName,
      login,
      studentNames: [...new Set(customer.students.map((s) => s.studentName))],
      subjects: [...new Set(classes.map((c) => c.subject))],
      classIds: classes.map((c) => c.id),
      status,
      existingAccount:
        status === "link_existing" && existing ? { id: existing.id, name: existing.name } : undefined,
    });
  }

  // Tạo được thì xếp lên trước, để giáo vụ bấm một phát là xong phần làm được.
  const rank = { ok: 0, link_existing: 1, duplicate_phone: 2, no_phone: 3 };
  return out.sort(
    (a, b) => rank[a.status] - rank[b.status] || a.customerName.localeCompare(b.customerName, "vi")
  );
}

export type FollowUpKind = "trial_done" | "trial_upcoming" | "unpaid" | "not_studying";

export interface PaymentFollowUp {
  kind: FollowUpKind;
  /** Lớp đại diện để mở trang khách. */
  classId: number;
  name: string;
  guardian: string | null;
  phone: string | null;
  facebook: string | null;
  subject: string;
  stage: string;
  teacherName: string | null;
  coordinatorName: string | null;
  schedule: string;
  /** Ngày học thử đã dạy (trial_done) hoặc buổi học thử sắp tới (trial_upcoming). */
  trialDate: string | null;
  /** Buổi tới; riêng mục "Khách không học" là ngày học / hoạt động cuối cùng. */
  nextDate: string | null;
  createdAt: string;
  /** Số buổi chính thức đã học. */
  regularSessions: number;
  paid: number;
  expected: number | null;
}

const TRIAL_STAGE_VALUES = ["trial", "trial_awaiting_fee"];
/** Trạng thái nói thẳng là khách còn nợ / sắp phải đóng học phí. */
const UNPAID_STAGE_VALUES = ["studying_unpaid", "studying_partial", "new_course_announced", "new_course_awaiting"];

/**
 * Khách cần chăm để đóng học phí: đã học thử chờ chốt, sắp học thử, và lớp
 * mới / đang ở trạng thái nợ học phí mà chưa đóng đủ. Gộp các buổi trong tuần
 * của cùng khách, cùng môn thành một dòng.
 *
 * Lớp cũ chưa ghi khoản thu nào trong hệ thống (dữ liệu nhập từ Excel, thu
 * tiền ngoài) không bị kéo vào — chỉ lớp tạo trong NEW_CLASS_DAYS ngày, hoặc
 * lớp có trạng thái nợ học phí rõ ràng.
 */
export function listPaymentFollowUps(): PaymentFollowUp[] {
  const active = listClasses({ status: "active" });
  if (active.length === 0) return [];
  const tuition = getTuitionStatusForClasses(active);
  const scheduled = new Map(annotateSchedule(active).map((c) => [c.id, c]));
  const ids = active.map((c) => c.id);
  const ph = ids.map(() => "?").join(",");
  const att = new Map(
    (
      db
        .prepare(
          `SELECT class_id,
                  MAX(CASE WHEN is_trial = 1 AND status = 'completed' THEN session_date END) AS trial_date,
                  SUM(CASE WHEN is_trial = 0 AND (status = 'completed' OR counts_as_used = 1) THEN 1 ELSE 0 END) AS regular
             FROM attendance WHERE class_id IN (${ph}) GROUP BY class_id`
        )
        .all(...ids) as { class_id: number; trial_date: string | null; regular: number }[]
    ).map((r) => [r.class_id, r])
  );
  const coordinators = new Map(
    (db.prepare("SELECT id, name FROM users WHERE role != 'student'").all() as { id: number; name: string }[]).map(
      (u) => [u.id, u.name]
    )
  );
  const cutoff = toISODate(addDays(now(), -NEW_CLASS_DAYS));

  const groups = new Map<
    string,
    PaymentFollowUp & { slots: string[]; needsPay: boolean; trialStage: boolean; markedPaid: boolean }
  >();
  for (const c of active) {
    const key = `${personKey(c)}|${c.subject}`;
    const a = att.get(c.id);
    const t = tuition.get(c.id);
    const next = scheduled.get(c.id)?.nextSessionDate || null;
    const g =
      groups.get(key) ??
      {
        kind: "unpaid" as FollowUpKind,
        classId: c.id,
        name: c.student_name,
        guardian: c.guardian_name,
        phone: c.student_phone,
        facebook: c.facebook_url,
        subject: c.subject,
        stage: c.stage,
        teacherName: c.teacher_name,
        coordinatorName: c.coordinator_id ? (coordinators.get(c.coordinator_id) ?? null) : null,
        schedule: "",
        trialDate: null,
        nextDate: null,
        createdAt: c.created_at,
        regularSessions: 0,
        paid: 0,
        expected: null,
        slots: [],
        needsPay: false,
        trialStage: false,
        markedPaid: false,
      };
    g.markedPaid ||= !!c.paid_marked_at;
    g.slots.push(formatClassSchedule(c));
    g.phone ||= c.student_phone;
    g.guardian ||= c.guardian_name;
    g.facebook ||= c.facebook_url;
    if (c.created_at < g.createdAt) g.createdAt = c.created_at;
    if (a?.trial_date && (!g.trialDate || a.trial_date > g.trialDate)) g.trialDate = a.trial_date;
    g.regularSessions += a?.regular ?? 0;
    if (next && (!g.nextDate || next < g.nextDate)) g.nextDate = next;
    // Tiền đã thu tính theo gói — các buổi cùng gói thấy cùng một số, lấy lớn nhất.
    if (t) {
      g.paid = Math.max(g.paid, t.paid);
      if (t.expected != null) g.expected = Math.max(g.expected ?? 0, t.expected);
    }
    if (TRIAL_STAGE_VALUES.includes(c.stage)) {
      g.trialStage = true;
      g.stage = c.stage;
    } else if (UNPAID_STAGE_VALUES.includes(c.stage) && !g.trialStage) {
      g.stage = c.stage;
    }
    const isNew = c.created_at.slice(0, 10) >= cutoff;
    if (UNPAID_STAGE_VALUES.includes(c.stage) || (isNew && t?.needsFollowUp)) g.needsPay = true;
    groups.set(key, g);
  }

  const out: PaymentFollowUp[] = [];
  for (const g of groups.values()) {
    const fullyPaid = g.markedPaid || (g.expected != null ? g.paid >= g.expected : g.paid > 0);
    let kind: FollowUpKind | null = null;
    if (g.trialStage && fullyPaid) kind = null;
    else if (g.trialStage) kind = g.trialDate ? "trial_done" : "trial_upcoming";
    else if (g.trialDate && g.regularSessions === 0 && g.paid === 0) kind = "trial_done";
    else if (g.needsPay && !fullyPaid) kind = "unpaid";
    if (!kind) continue;
    const { slots, needsPay: _n, trialStage: _t, markedPaid: _m, ...rest } = g;
    void _n;
    void _t;
    void _m;
    out.push({ ...rest, kind, schedule: slots.join(" · ") });
  }
  // Ngày học thử gần hôm nay nhất lên đầu, xa dần xuống dưới: học thử xong
  // thì buổi vừa học trước, học thử sắp tới thì buổi sắp tới trước, lớp mới
  // thì lớp vừa tạo (hay vừa học thử) trước.
  const order: Record<FollowUpKind, number> = { trial_done: 0, trial_upcoming: 1, unpaid: 2, not_studying: 3 };
  return out.sort((a, b) => {
    if (a.kind !== b.kind) return order[a.kind] - order[b.kind];
    if (a.kind === "trial_done") return (b.trialDate ?? "").localeCompare(a.trialDate ?? "");
    if (a.kind === "trial_upcoming") return (a.nextDate ?? "9").localeCompare(b.nextDate ?? "9");
    return (b.trialDate ?? b.createdAt).localeCompare(a.trialDate ?? a.createdAt);
  });
}

/** Số khách cần chăm đóng phí — cho badge ở menu. */
export function countPaymentFollowUps(): number {
  return listPaymentFollowUps().filter((f) => f.kind !== "trial_upcoming").length;
}

/** Trạng thái "khách không học" — học thử xong không theo, hoặc bỏ học. */
const NOT_STUDYING_STAGES = ["not_studying", "dropped"];

/**
 * Khách không học (Không học / Rớt lớp) trong `days` ngày gần đây — giữ lại
 * một chỗ để sau này chăm lại (mở lớp mới, ưu đãi...). Khách vẫn còn lớp
 * đang học cùng môn (chỉ bỏ một buổi trong tuần) thì không tính.
 */
export function listNotStudyingCustomers(days = 90): PaymentFollowUp[] {
  const since = toISODate(addDays(now(), -days));
  const rows = db
    .prepare(
      `SELECT c.*, u.name AS teacher_name,
              (SELECT MAX(a.session_date) FROM attendance a WHERE a.class_id = c.id AND a.is_trial = 1) AS trial_date,
              (SELECT MAX(a.session_date) FROM attendance a WHERE a.class_id = c.id) AS last_date,
              (SELECT COUNT(*) FROM attendance a WHERE a.class_id = c.id AND a.is_trial = 0 AND a.status = 'completed') AS regular
         FROM classes c LEFT JOIN users u ON u.id = c.teacher_id
        WHERE c.stage IN (${NOT_STUDYING_STAGES.map(() => "?").join(",")})`
    )
    .all(...NOT_STUDYING_STAGES) as (ClassWithTeacher & {
    trial_date: string | null;
    last_date: string | null;
    regular: number;
  })[];
  const activeKeys = new Set(
    listClasses({ status: "active" }).map((c) => `${personKey(c)}|${c.subject}`)
  );

  const groups = new Map<string, PaymentFollowUp & { slots: string[]; last: string }>();
  for (const c of rows) {
    const key = `${personKey(c)}|${c.subject}`;
    if (activeKeys.has(key)) continue;
    const last = c.last_date ?? c.created_at.slice(0, 10);
    const g =
      groups.get(key) ??
      {
        kind: "not_studying" as FollowUpKind,
        classId: c.id,
        name: c.student_name,
        guardian: c.guardian_name,
        phone: c.student_phone,
        facebook: c.facebook_url,
        subject: c.subject,
        stage: c.stage,
        teacherName: c.teacher_name,
        coordinatorName: null,
        schedule: "",
        trialDate: null,
        nextDate: null,
        createdAt: c.created_at,
        regularSessions: 0,
        paid: 0,
        expected: null,
        slots: [],
        last,
      };
    g.slots.push(formatClassSchedule(c));
    g.phone ||= c.student_phone;
    g.facebook ||= c.facebook_url;
    g.regularSessions += c.regular;
    if (c.trial_date && (!g.trialDate || c.trial_date > g.trialDate)) g.trialDate = c.trial_date;
    if (last > g.last) {
      g.last = last;
      g.classId = c.id;
    }
    groups.set(key, g);
  }
  return [...groups.values()]
    .filter((g) => g.last >= since)
    .sort((a, b) => b.last.localeCompare(a.last))
    .map(({ slots, last, ...rest }) => ({ ...rest, schedule: slots.join(" · "), nextDate: last }));
}

export type CoordinatorGroup = "trial_upcoming" | "trial_done" | "studying" | "paused" | "ended";

export interface CoordinatorClass {
  classId: number;
  name: string;
  guardian: string | null;
  phone: string | null;
  subject: string;
  stage: string;
  group: CoordinatorGroup;
  teacherName: string | null;
  schedule: string;
  createdAt: string;
  /** Khách đến từ kênh nào, kèm ghi rõ thêm nếu có. */
  channel: string | null;
  /** Link nhóm Messenger / Zalo của lớp; null là chưa gắn. */
  groupUrl: string | null;
  /** Link Facebook cá nhân của khách (nhắn riêng); null là chưa có. */
  facebookUrl: string | null;
  /** Khách đang ở nước nào. */
  country: string | null;
  /** Buổi học thử đã dạy gần nhất. */
  trialDate: string | null;
  /** Buổi tới (lớp đang chạy lịch cố định). */
  nextDate: string | null;
  lastDate: string | null;
  regularSessions: number;
  paid: boolean;
  pausedUntil: string | null;
  /** Thưởng đã ghi cho nhân viên này từ khách này. */
  bonusTrial: boolean;
  bonusConversion: boolean;
  /** Tổng tiền khách này đã đóng (mọi buổi trong tuần, mọi gói). */
  paidAmount: number;
  /** Các lần đóng tiền, mới nhất trước — để nhân viên tự đối chiếu với khách. */
  payments: { id: number; amount: number; paidAt: string; note: string | null; hasBill: boolean }[];
  /** Số buổi của gói đang học, để form thu tiền gợi ý giá. */
  packageTotal: number | null;
  /** Đã có tài khoản đăng nhập của khách chưa. */
  hasAccount: boolean;
  /** SĐT dùng làm tên đăng nhập; null khi chưa có số hợp lệ. */
  loginPhone: string | null;
  /** Tên tài khoản khác đang dùng số này (nếu có). */
  existingAccountName: string | null;
  /** Gói đang học: đã học / tổng / còn lại. null khi lớp chưa gắn gói. */
  pkg: { used: number; total: number; remaining: number; queued: number } | null;
  /** Nhật ký chăm sóc gần nhất, mới nhất trước. */
  careLogs: { id: number; kind: string; result: string | null; note: string | null; sessionNo: number; date: string; staff: string | null }[];
  /** Số buổi khách đã học: buổi điểm danh, hoặc số buổi của gói nếu lớn hơn (gói nhập tay buổi cũ). */
  sessionsDone: number;
  /** Học thêm bao nhiêu buổi từ lần hỏi thăm (liên lạc được) gần nhất. */
  sinceCheckin: number;
  /** Đã nhắc gia hạn cho gói hiện tại chưa (sau lần đóng tiền gần nhất). */
  renewalReminded: boolean;
  /** Việc cần làm với khách này, gấp nhất trước. */
  todos: CareTodo[];
}

/**
 * Các khách một nhân viên đặt hẹn đã đặt (classes.coordinator_id), gộp các buổi
 * trong tuần của cùng khách, cùng môn — kèm tình trạng để nhân viên tự theo
 * dõi: đã học thử chưa, có chốt không, đã đóng tiền chưa, đã có thưởng chưa.
 */
export function listCoordinatorClasses(staffId: number): CoordinatorClass[] {
  const classes = db
    .prepare(
      `SELECT c.*, u.name AS teacher_name FROM classes c LEFT JOIN users u ON u.id = c.teacher_id
        WHERE c.coordinator_id = ? ORDER BY c.created_at DESC`
    )
    .all(staffId) as ClassWithTeacher[];
  if (classes.length === 0) return [];
  const ids = classes.map((c) => c.id);
  const ph = ids.map(() => "?").join(",");
  const att = new Map(
    (
      db
        .prepare(
          `SELECT class_id,
                  MAX(CASE WHEN is_trial = 1 AND status = 'completed' THEN session_date END) AS trial_date,
                  MAX(CASE WHEN status = 'completed' OR counts_as_used = 1 THEN session_date END) AS last_date,
                  SUM(CASE WHEN is_trial = 0 AND (status = 'completed' OR counts_as_used = 1) THEN 1 ELSE 0 END) AS regular
             FROM attendance WHERE class_id IN (${ph}) GROUP BY class_id`
        )
        .all(...ids) as { class_id: number; trial_date: string | null; last_date: string | null; regular: number }[]
    ).map((r) => [r.class_id, r])
  );
  const tuition = getTuitionStatusForClasses(classes);
  const scheduled = new Map(annotateSchedule(classes.filter((c) => c.status === "active")).map((c) => [c.id, c]));

  // Thưởng của nhân viên này, quy về lớp (học thử: theo buổi điểm danh; chốt lớp: theo gói / lớp).
  const bonusRows = db
    .prepare(
      `SELECT b.kind,
              CASE b.ref_type
                WHEN 'attendance' THEN (SELECT a.class_id FROM attendance a WHERE a.id = b.ref_id)
                WHEN 'class' THEN b.ref_id
                WHEN 'package' THEN (SELECT MIN(c2.id) FROM classes c2 WHERE c2.package_id = b.ref_id)
              END AS class_id,
              CASE b.ref_type WHEN 'package' THEN b.ref_id END AS package_id
         FROM staff_bonuses b WHERE b.staff_id = ?`
    )
    .all(staffId) as { kind: string; class_id: number | null; package_id: number | null }[];

  // Tiền khách đã đóng, gói đang học và tài khoản — để nhân viên tự thu tiền khách của mình.
  const paymentsByClass = new Map<number, CoordinatorClass["payments"]>();
  for (const p of db
    .prepare(`SELECT id, class_id, amount, paid_at, note, bill_photo FROM payments WHERE class_id IN (${ph})`)
    .all(...ids) as {
    id: number;
    class_id: number;
    amount: number;
    paid_at: string;
    note: string | null;
    bill_photo: string | null;
  }[]) {
    if (!paymentsByClass.has(p.class_id)) paymentsByClass.set(p.class_id, []);
    paymentsByClass
      .get(p.class_id)!
      .push({ id: p.id, amount: p.amount, paidAt: p.paid_at, note: p.note, hasBill: !!p.bill_photo });
  }
  const pkgIds = [...new Set(classes.map((c) => c.package_id).filter((x): x is number => x != null))];
  const packageTotals = new Map(
    pkgIds.length
      ? (
          db
            .prepare(`SELECT id, total_sessions FROM packages WHERE id IN (${pkgIds.map(() => "?").join(",")})`)
            .all(...pkgIds) as { id: number; total_sessions: number }[]
        ).map((p) => [p.id, p.total_sessions])
      : []
  );
  const accounts = listStudentAccountsByLogin();
  const careByClass = new Map<number, CoordinatorClass["careLogs"]>();
  for (const l of db
    .prepare(
      `SELECT l.id, l.class_id, l.kind, l.result, l.note, l.session_no, l.created_at, u.name AS staff
         FROM care_logs l LEFT JOIN users u ON u.id = l.staff_id
        WHERE l.class_id IN (${ph}) ORDER BY l.created_at DESC, l.id DESC`
    )
    .all(...ids) as {
    id: number;
    class_id: number;
    kind: string;
    result: string | null;
    note: string | null;
    session_no: number;
    created_at: string;
    staff: string | null;
  }[]) {
    if (!careByClass.has(l.class_id)) careByClass.set(l.class_id, []);
    careByClass.get(l.class_id)!.push({
      id: l.id,
      kind: l.kind,
      result: l.result,
      note: l.note,
      sessionNo: l.session_no,
      date: localFromSqlUtc(l.created_at).slice(0, 10),
      staff: l.staff,
    });
  }
  const pkgOfGroup = new Map<string, number>();

  const rank: Record<CoordinatorGroup, number> = { trial_done: 4, trial_upcoming: 3, studying: 2, paused: 1, ended: 0 };
  const groups = new Map<string, CoordinatorClass>();
  for (const c of classes) {
    const key = `${personKey(c)}|${c.subject}`;
    const a = att.get(c.id);
    const isTrialStage = c.stage === "trial" || c.stage === "trial_awaiting_fee";
    const group: CoordinatorGroup =
      c.status === "ended"
        ? "ended"
        : c.status === "paused"
          ? "paused"
          : isTrialStage
            ? a?.trial_date
              ? "trial_done"
              : "trial_upcoming"
            : "studying";
    const g =
      groups.get(key) ??
      ({
        classId: c.id,
        name: c.student_name,
        guardian: c.guardian_name,
        phone: c.student_phone,
        subject: c.subject,
        stage: c.stage,
        group,
        teacherName: c.teacher_name,
        schedule: "",
        createdAt: c.created_at,
        channel: c.customer_channel
          ? `${c.customer_channel}${c.customer_channel_note ? ` · ${c.customer_channel_note}` : ""}`
          : null,
        groupUrl: null,
        facebookUrl: null,
        country: null,
        trialDate: null,
        nextDate: null,
        lastDate: null,
        regularSessions: 0,
        paid: false,
        pausedUntil: null,
        bonusTrial: false,
        bonusConversion: false,
        paidAmount: 0,
        payments: [],
        packageTotal: null,
        hasAccount: false,
        loginPhone: null,
        existingAccountName: null,
        pkg: null,
        careLogs: [],
        sessionsDone: 0,
        sinceCheckin: 0,
        renewalReminded: false,
        todos: [],
      } satisfies CoordinatorClass);
    if (rank[group] > rank[g.group] || groups.get(key) === undefined) {
      g.group = group;
      g.stage = c.stage;
      g.classId = c.id;
    }
    if (c.package_id && c.status !== "ended" && !pkgOfGroup.has(key)) pkgOfGroup.set(key, c.package_id);
    for (const l of careByClass.get(c.id) ?? []) g.careLogs.push(l);
    const slot = c.schedule_type === "flexible" ? "Linh động" : c.start_time ? formatClassSchedule(c) : "";
    if (slot && c.status !== "ended") g.schedule = g.schedule ? `${g.schedule} · ${slot}` : slot;
    g.phone ||= c.student_phone;
    g.guardian ||= c.guardian_name;
    g.teacherName ||= c.teacher_name;
    g.groupUrl ||= c.messenger_url ?? null;
    g.facebookUrl ||= c.facebook_url ?? null;
    g.country ||= c.country ?? null;
    if (c.created_at < g.createdAt) g.createdAt = c.created_at;
    if (a?.trial_date && (!g.trialDate || a.trial_date > g.trialDate)) g.trialDate = a.trial_date;
    if (a?.last_date && (!g.lastDate || a.last_date > g.lastDate)) g.lastDate = a.last_date;
    g.regularSessions += a?.regular ?? 0;
    const t = tuition.get(c.id);
    if (t && (t.paid > 0 || t.markedPaid)) g.paid = true;
    if (c.paused_until) g.pausedUntil = c.paused_until;
    const next = scheduled.get(c.id)?.nextSessionDate;
    if (next && c.status === "active" && (!g.nextDate || next < g.nextDate)) g.nextDate = next;
    for (const b of bonusRows) {
      const hit = b.class_id === c.id || (b.package_id != null && b.package_id === c.package_id);
      if (!hit) continue;
      if (b.kind === "trial") g.bonusTrial = true;
      if (b.kind === "conversion") g.bonusConversion = true;
    }
    if (c.student_user_id) g.hasAccount = true;
    g.loginPhone ||= normalizeLoginPhone(c.student_phone ?? "") || null;
    if (c.package_id && c.status !== "ended") g.packageTotal ??= packageTotals.get(c.package_id) ?? null;
    for (const p of paymentsByClass.get(c.id) ?? []) g.payments.push(p);
    groups.set(key, g);
  }
  const progress = getPackageProgressBatch([...new Set(pkgOfGroup.values())]);
  const today = todayISO();
  const tomorrow = toISODate(addDays(now(), 1));
  for (const [key, g] of groups) {
    g.payments.sort((a, b) => b.paidAt.localeCompare(a.paidAt));
    g.paidAmount = g.payments.reduce((s, p) => s + p.amount, 0);
    g.existingAccountName = g.loginPhone ? (accounts.get(g.loginPhone) ?? null) : null;

    const pid = pkgOfGroup.get(key);
    const p = pid != null ? progress.get(pid) : undefined;
    g.pkg = p ? { used: p.used, total: p.total, remaining: p.remaining, queued: p.queued } : null;

    g.careLogs.sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
    const lastCheckin = g.careLogs.find((l) => l.kind === "checkin" && l.result !== CARE_UNREACHED);
    g.sessionsDone = Math.max(g.regularSessions, g.pkg?.used ?? 0);
    g.sinceCheckin = Math.max(0, g.sessionsDone - (lastCheckin?.sessionNo ?? 0));
    const lastPaid = g.payments[0]?.paidAt ?? "";
    g.renewalReminded = g.careLogs.some(
      (l) => l.kind === "renewal" && l.result !== CARE_UNREACHED && l.date >= lastPaid
    );
    g.careLogs = g.careLogs.slice(0, 5);

    const todos: CareTodo[] = [];
    if (g.group === "trial_done") todos.push("close");
    if (g.group === "studying" && !g.paid) todos.push("collect");
    if (g.group === "studying" && g.pkg && g.pkg.remaining <= RENEW_AT_REMAINING && !g.pkg.queued && !g.renewalReminded)
      todos.push("renew");
    if (g.group === "studying" && g.paid && g.sinceCheckin >= CARE_CHECKIN_DUE) todos.push("checkin");
    if (g.group === "trial_upcoming" && g.nextDate && (g.nextDate === today || g.nextDate === tomorrow))
      todos.push("remind_trial");
    g.todos = todos;
  }
  return [...groups.values()];
}

/** Khóa đang học (packages.course_count) của từng lớp — để ghi "Khóa N" trong tin điểm danh. */
export function courseByClass(classIds: number[]): Map<number, number> {
  const map = new Map<number, number>();
  if (classIds.length === 0) return map;
  const rows = db
    .prepare(
      `SELECT c.id AS classId, p.course_count AS course FROM classes c JOIN packages p ON p.id = c.package_id
        WHERE c.id IN (${classIds.map(() => "?").join(",")})`
    )
    .all(...classIds) as { classId: number; course: number | null }[];
  for (const r of rows) if (r.course) map.set(r.classId, r.course);
  return map;
}

/**
 * Giáo viên tự sửa / xoá điểm danh của mình sau ngày học. Trả về null nếu
 * được sửa, hoặc lý do bị khoá: buổi từ tháng trước nữa (công đã chốt), hay
 * giáo viên đã bấm "Công đúng" cho tháng của buổi đó. Trong ngày học thì
 * teacherCanEditAttendance (lib/format) luôn cho sửa, không cần hỏi hàm này.
 */
export function teacherAttendanceLock(teacherId: number, sessionDate: string): string | null {
  const period = sessionDate.slice(0, 7);
  const label = `${period.slice(5, 7)}/${period.slice(0, 4)}`;
  const t = now();
  const prev = new Date(t.getFullYear(), t.getMonth() - 1, 1);
  const prevPeriod = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, "0")}`;
  if (period < prevPeriod) return `Buổi tháng ${label} đã chốt công — nhắn quản lý để sửa giúp.`;
  const conf = db
    .prepare("SELECT status FROM payroll_confirmations WHERE teacher_id = ? AND period = ? ORDER BY id DESC LIMIT 1")
    .get(teacherId, period) as { status: string } | undefined;
  if (conf?.status === "ok") return `Bạn đã xác nhận Công đúng tháng ${label} — nhắn quản lý để sửa giúp.`;
  return null;
}
