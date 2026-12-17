"use server";

import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { adminGuardError, assertRole } from "@/lib/guard";
import { MANAGE_ROLES, ROLE_LABELS, type Role } from "@/lib/types";
import { logAudit } from "@/lib/audit";
import { getUserByEmail, getUserById } from "@/lib/auth";

export interface FormState {
  error?: string;
  success?: boolean;
  /** Câu báo kết quả khi thao tác thành công nhưng cần người dùng biết thêm. */
  notice?: string;
  /** Thông tin đăng nhập vừa tạo — hiện ra để chép gửi cho giáo viên. */
  newTeacher?: { name: string; email: string; phone: string; password: string };
  /** Điểm danh: buổi thứ mấy + khóa thứ mấy của buổi vừa lưu (soạn tin gửi nhóm). */
  sessionNumber?: number;
  course?: number;
}

function formatSubjects(formData: FormData): string {
  const checked = formData.getAll("subjects").map(String);
  const other = String(formData.get("subjects_other") || "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  return Array.from(new Set([...checked, ...other])).join(",");
}

export async function createTeacherAction(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  await assertRole(MANAGE_ROLES);

  const name = String(formData.get("name") || "").trim();
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const phone = String(formData.get("phone") || "").trim();
  const password = String(formData.get("password") || "");
  const payPerSession = Number(formData.get("pay_per_session") || 0);
  const languages = formData.getAll("languages").join(",") || "vi";
  const subjects = formatSubjects(formData);

  if (!name || !email || !password) {
    return { error: "Vui lòng nhập đầy đủ tên, email, mật khẩu" };
  }
  if (password.length < 6) {
    return { error: "Mật khẩu cần tối thiểu 6 ký tự" };
  }
  if (getUserByEmail(email)) {
    return { error: "Email đã tồn tại trong hệ thống" };
  }

  db.prepare(
    `INSERT INTO users (name, email, password_hash, role, phone, pay_per_session, languages, subjects, active)
     VALUES (?, ?, ?, 'teacher', ?, ?, ?, ?, 1)`
  ).run(
    name,
    email,
    bcrypt.hashSync(password, 10),
    phone || null,
    payPerSession || null,
    languages,
    subjects
  );

  revalidatePath("/admin/teachers");
  return { success: true, newTeacher: { name, email, phone, password } };
}

export async function updateTeacherAction(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const session = await assertRole(MANAGE_ROLES);

  const id = Number(formData.get("id"));
  const name = String(formData.get("name") || "").trim();
  // Không có ô email (form cũ) thì giữ nguyên email đang dùng.
  const emailRaw = formData.get("email");
  const email = emailRaw === null ? null : String(emailRaw).trim().toLowerCase();
  const phone = String(formData.get("phone") || "").trim();
  const payPerSession = Number(formData.get("pay_per_session") || 0);
  const languages = formData.getAll("languages").join(",") || "vi";
  const subjects = formatSubjects(formData);

  if (!id || !name) return { error: "Thiếu thông tin" };

  const teacher = db
    .prepare("SELECT email FROM users WHERE id = ? AND role = 'teacher'")
    .get(id) as { email: string } | undefined;
  if (!teacher) return { error: "Không tìm thấy giáo viên này" };

  // Email là tên đăng nhập — gõ nhầm lúc tạo thì giáo viên không vào được,
  // nên phải sửa được ở đây.
  const newEmail = email ?? teacher.email;
  if (!newEmail || /\s/.test(newEmail)) {
    return { error: "Email đăng nhập không được để trống hay có khoảng trắng" };
  }
  if (newEmail !== teacher.email.toLowerCase()) {
    const taken = getUserByEmail(newEmail);
    if (taken && taken.id !== id) return { error: "Email này đã có người khác dùng" };
  }

  db.prepare(
    `UPDATE users SET name = ?, email = ?, phone = ?, pay_per_session = ?, languages = ?, subjects = ? WHERE id = ? AND role = 'teacher'`
  ).run(name, newEmail, phone || null, payPerSession || null, languages, subjects, id);
  if (formData.has("zalo_group_url")) {
    const raw = String(formData.get("zalo_group_url") || "").trim().slice(0, 300);
    const url = raw ? (/^https?:\/\//i.test(raw) ? raw : `https://${raw}`) : null;
    db.prepare("UPDATE users SET zalo_group_url = ? WHERE id = ? AND role = 'teacher'").run(url, id);
    revalidatePath("/admin/lien-he-giao-vien");
  }
  if (newEmail !== teacher.email) {
    logAudit(session, "tai_khoan", `Đổi email đăng nhập của ${name}: ${teacher.email} → ${newEmail}`);
  }

  revalidatePath("/admin/teachers");
  revalidatePath(`/admin/teachers/${id}`);
  return { success: true };
}

export async function toggleTeacherActiveAction(teacherId: number, active: boolean) {
  await assertRole(MANAGE_ROLES);
  db.prepare("UPDATE users SET active = ? WHERE id = ? AND role = 'teacher'").run(
    active ? 1 : 0,
    teacherId
  );
  revalidatePath("/admin/teachers");
}

/**
 * Xoá hẳn một giáo viên khỏi hệ thống.
 *
 * Chặn khi người đó đã có buổi điểm danh: xoá là mất luôn lịch sử dạy và cơ
 * sở tính lương của những tháng trước. Trường hợp đó dùng "Ngừng hoạt động" —
 * giáo viên không nhận lớp mới nữa nhưng sổ sách cũ còn nguyên.
 *
 * Xoá được thì các lớp người đó đang dạy quay về "Chưa xếp giáo viên" chứ
 * không mất lớp.
 */
export async function deleteTeacherAction(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const session = await assertRole(MANAGE_ROLES);

  const teacherId = Number(formData.get("teacher_id"));
  const teacher = db
    .prepare("SELECT name, active FROM users WHERE id = ? AND role = 'teacher'")
    .get(teacherId) as { name: string; active: number } | undefined;
  if (!teacher) return { error: "Không tìm thấy giáo viên này" };

  const { c: attended } = db
    .prepare("SELECT COUNT(*) as c FROM attendance WHERE teacher_id = ?")
    .get(teacherId) as { c: number };
  if (attended > 0 && !teacher.active) {
    // Đã nghỉ mà vẫn muốn xoá: ẩn hẳn khỏi mọi danh sách, nhưng giữ tài khoản
    // (đã khoá) để buổi đã dạy và bảng lương cũ còn tên người dạy.
    db.prepare("UPDATE users SET archived_at = datetime('now') WHERE id = ?").run(teacherId);
    logAudit(session, "tai_khoan", `Xoá hẳn giáo viên đã nghỉ ${teacher.name} (giữ ${attended} buổi dạy trong lịch sử)`);
    revalidatePath("/admin/teachers");
    return {
      success: true,
      notice: `Đã xoá ${teacher.name} khỏi danh sách. ${attended} buổi đã dạy vẫn giữ trong lịch sử và bảng lương cũ.`,
    };
  }
  if (attended > 0) {
    // Đã từng dạy: xoá hẳn là mất lịch sử dạy và bảng lương cũ. Thay vào đó
    // cho nghỉ — khoá đăng nhập, ẩn khỏi danh sách giao lớp, lớp đang dạy trả
    // về "Chưa xếp giáo viên" — còn buổi đã dạy và lương cũ giữ nguyên.
    const freed = db
      .prepare("UPDATE classes SET teacher_id = NULL WHERE teacher_id = ? AND status != 'ended'")
      .run(teacherId).changes;
    db.prepare("UPDATE users SET active = 0, session_version = session_version + 1 WHERE id = ?").run(teacherId);
    logAudit(
      session,
      "tai_khoan",
      `Cho nghỉ giáo viên ${teacher.name} (đã có ${attended} buổi dạy nên không xoá hẳn)${
        freed ? `; ${freed} lớp chuyển về Chưa xếp giáo viên` : ""
      }`
    );
    revalidatePath("/admin/teachers");
    revalidatePath("/admin/assign");
    revalidatePath("/admin/classes");
    return {
      success: true,
      notice: `Đã cho ${teacher.name} nghỉ và ẩn khỏi danh sách. ${attended} buổi đã dạy và bảng lương cũ vẫn giữ${
        freed ? `; ${freed} lớp đang dạy chuyển về "Chưa xếp giáo viên" — nhớ giao lại` : ""
      }.`,
    };
  }

  db.prepare("DELETE FROM users WHERE id = ? AND role = 'teacher'").run(teacherId);
  logAudit(session, "tai_khoan", `Xoá giáo viên ${teacher.name}`);

  revalidatePath("/admin/teachers");
  revalidatePath("/admin/assign");
  revalidatePath("/admin/classes");
  revalidatePath("/admin/payroll");
  return { success: true };
}

/** Vai trò nhân sự tạo/đổi được từ trang Nhân sự quản lý. */
const STAFF_ROLES: Role[] = ["admin", "manager", "coordinator"];

function readStaffRole(formData: FormData): Role | null {
  const raw = String(formData.get("role") || "coordinator");
  return (STAFF_ROLES as string[]).includes(raw) ? (raw as Role) : null;
}

/**
 * Tạo tài khoản nhân sự: giáo vụ hoặc quản lý.
 *
 * Quản lý tạo được tài khoản cho người khác, nhưng không tạo được tài khoản
 * chủ trung tâm — nếu không thì phân quyền vô nghĩa, chỉ cần tự tạo cho mình
 * một tài khoản chủ trung tâm là xem được doanh thu.
 */
export async function createStaffAction(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const session = await assertRole(MANAGE_ROLES);

  const name = String(formData.get("name") || "").trim();
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const password = String(formData.get("password") || "");
  const role = readStaffRole(formData);

  if (!name || !email || !password) {
    return { error: "Vui lòng nhập đầy đủ tên, email, mật khẩu" };
  }
  if (password.length < 6) {
    return { error: "Mật khẩu cần tối thiểu 6 ký tự" };
  }
  if (!role) return { error: "Vai trò không hợp lệ" };
  const deniedNew = adminGuardError(session, role);
  if (deniedNew) return { error: deniedNew };
  if (getUserByEmail(email)) {
    return { error: "Email đã tồn tại trong hệ thống" };
  }

  db.prepare(
    `INSERT INTO users (name, email, password_hash, role, active, can_edit_classes) VALUES (?, ?, ?, ?, 1, ?)`
  ).run(name, email, bcrypt.hashSync(password, 10), role, role === "coordinator" && formData.get("can_edit_classes") ? 1 : 0);

  logAudit(session, "tai_khoan", `Tạo tài khoản ${ROLE_LABELS[role]}: ${name} (${email})`);
  revalidatePath("/admin/staff");
  return { success: true };
}

/**
 * Đổi vai trò của một nhân sự — dùng để nâng giáo vụ lên quản lý.
 *
 * Hai chiều đều bị chặn với chủ trung tâm: không hạ được chủ trung tâm xuống,
 * và không nâng ai lên chủ trung tâm, trừ khi chính chủ trung tâm bấm.
 */
export async function changeStaffRoleAction(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const session = await assertRole(MANAGE_ROLES);

  const userId = Number(formData.get("user_id"));
  const role = readStaffRole(formData);
  if (!userId || !role) return { error: "Thiếu thông tin" };

  const target = getUserById(userId);
  if (!target) return { error: "Không tìm thấy tài khoản" };
  if (!(STAFF_ROLES as string[]).includes(target.role)) {
    return { error: "Chỉ đổi được vai trò của nhân sự quản lý" };
  }

  // Chặn cả hai chiều: không hạ được chủ trung tâm, không nâng ai lên chủ.
  const denied = adminGuardError(session, target.role) ?? adminGuardError(session, role);
  if (denied) return { error: denied };

  // Tự hạ quyền chính mình thì ngay lần tải trang sau là mất đường vào, mà
  // không ai khác sửa lại giúp được nếu đó là tài khoản chủ trung tâm cuối.
  if (userId === session.userId) {
    return { error: "Không tự đổi vai trò của chính mình được" };
  }
  if (target.role === "admin" && countAdmins() <= 1) {
    return { error: "Phải còn ít nhất một tài khoản chủ trung tâm" };
  }

  db.prepare("UPDATE users SET role = ? WHERE id = ?").run(role, userId);
  logAudit(
    session,
    "tai_khoan",
    `Đổi vai trò ${target.name}: ${ROLE_LABELS[target.role]} → ${ROLE_LABELS[role]}`
  );
  revalidatePath("/admin/staff");
  return { success: true };
}

/**
 * Bật / tắt quyền "Được sửa lớp học" cho một nhân viên đặt hẹn: xem danh sách
 * lớp, trang Giao lớp, sửa thông tin / lịch / giáo viên / trạng thái / gói học.
 * Vẫn không xoá lớp, không ghi học phí, không đổi người nhận thưởng.
 */
export async function setClassEditPermissionAction(userId: number, allowed: boolean): Promise<{ error?: string }> {
  const session = await assertRole(MANAGE_ROLES);
  const target = getUserById(userId);
  if (!target || target.role !== "coordinator") {
    return { error: "Chỉ cấp được cho nhân viên đặt hẹn — Quản lý vốn đã sửa được lớp" };
  }
  db.prepare("UPDATE users SET can_edit_classes = ? WHERE id = ?").run(allowed ? 1 : 0, userId);
  logAudit(session, "tai_khoan", `${allowed ? "Cấp" : "Bỏ"} quyền sửa lớp học cho ${target.name}`);
  revalidatePath("/admin/staff");
  revalidatePath("/admin", "layout");
  return {};
}

function countAdmins(): number {
  return (db.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND active = 1").get() as {
    c: number;
  }).c;
}

/**
 * Link nhóm nội bộ (Zalo / Messenger) giữa trung tâm và một giáo viên — điền
 * nhanh ở trang Sắp lớp & liên hệ giáo viên. Để trống là xoá.
 */
export async function setTeacherGroupLinkAction(teacherId: number, link: string): Promise<{ error?: string }> {
  await assertRole(MANAGE_ROLES);
  const raw = link.trim().slice(0, 300);
  const url = raw ? (/^https?:\/\//i.test(raw) ? raw : `https://${raw}`) : null;
  if (url) {
    try {
      new URL(url);
    } catch {
      return { error: "Link không hợp lệ" };
    }
  }
  const r = db.prepare("UPDATE users SET zalo_group_url = ? WHERE id = ? AND role = 'teacher'").run(url, teacherId);
  if (!r.changes) return { error: "Không tìm thấy giáo viên" };
  revalidatePath("/admin/lien-he-giao-vien");
  revalidatePath("/admin/teachers");
  revalidatePath(`/admin/teachers/${teacherId}`);
  revalidatePath("/admin/assign");
  return {};
}

/** Quản lý chấm điểm giáo viên (1–5 sao) + ghi chú + link nhóm Zalo. */
export async function setTeacherScoreAction(
  teacherId: number,
  data: { score: number | null; note: string; zaloGroupUrl?: string }
): Promise<{ error?: string }> {
  const session = await assertRole(MANAGE_ROLES);
  // Điểm chấm và ghi chú đánh giá: chỉ chủ trung tâm (admin). Quản lý khác chỉ
  // sửa được link nhóm Zalo.
  const canScore = session.role === "admin";
  const score = data.score == null ? null : Math.round(data.score);
  if (score != null && (score < 1 || score > 5)) return { error: "Điểm từ 1 đến 5 sao" };
  const t = db.prepare("SELECT name FROM users WHERE id = ? AND role = 'teacher'").get(teacherId) as
    | { name: string }
    | undefined;
  if (!t) return { error: "Không tìm thấy giáo viên" };
  // Link nhóm Zalo giờ điền ở form Thông tin giáo viên; vẫn nhận ở đây nếu gửi kèm.
  if (data.zaloGroupUrl !== undefined) {
    const raw = data.zaloGroupUrl.trim().slice(0, 300);
    const url = raw ? (/^https?:\/\//i.test(raw) ? raw : `https://${raw}`) : null;
    db.prepare("UPDATE users SET zalo_group_url = ? WHERE id = ?").run(url, teacherId);
  }
  if (canScore) {
    db.prepare("UPDATE users SET teacher_score = ?, score_note = ? WHERE id = ?").run(
      score,
      data.note.trim().slice(0, 300) || null,
      teacherId
    );
    logAudit(session, "tai_khoan", `Chấm điểm giáo viên ${t.name}: ${score ?? "bỏ chấm"} sao`);
  }
  revalidatePath("/admin/teachers");
  revalidatePath(`/admin/teachers/${teacherId}`);
  revalidatePath("/admin/assign");
  revalidatePath("/admin/lien-he-giao-vien");
  return {};
}

/** Chấm nhanh điểm giáo viên ngay trên bảng Giáo viên (chỉ đổi số sao). */
export async function setTeacherStarsAction(teacherId: number, score: number | null): Promise<{ error?: string }> {
  // Chỉ chủ trung tâm chấm điểm giáo viên.
  const session = await assertRole(["admin"]);
  const value = score == null ? null : Math.round(score);
  if (value != null && (value < 1 || value > 5)) return { error: "Điểm từ 1 đến 5 sao" };
  const t = db.prepare("SELECT name FROM users WHERE id = ? AND role = 'teacher'").get(teacherId) as
    | { name: string }
    | undefined;
  if (!t) return { error: "Không tìm thấy giáo viên" };
  db.prepare("UPDATE users SET teacher_score = ? WHERE id = ?").run(value, teacherId);
  logAudit(session, "tai_khoan", `Chấm điểm giáo viên ${t.name}: ${value ?? "bỏ chấm"} sao`);
  revalidatePath("/admin/teachers");
  revalidatePath(`/admin/teachers/${teacherId}`);
  revalidatePath("/admin/assign");
  revalidatePath("/admin/lien-he-giao-vien");
  return {};
}
