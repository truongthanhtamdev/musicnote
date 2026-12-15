import { db } from "./db";
import { getSetting, listCoordinatorClasses, notifyUser, setSetting, type CoordinatorClass } from "./queries";
import { addDays, localFromSqlUtc, normalizeFacebookUrl, now, startOfWeekMonday, toISODate, todayISO } from "./format";
import { CARE_TODO_TEXT } from "./care";

/**
 * Báo cáo tình trạng khách theo tuần (thứ 2 → chủ nhật) cho từng giáo vụ:
 * khách đặt hẹn trong tuần giờ ra sao (chốt / chưa chốt / không học), khách
 * chốt (đóng tiền lần đầu) trong tuần, và danh sách khách chưa chốt cần nhắc.
 * Sáng thứ 2 hằng tuần hệ thống tự gửi báo cáo tuần trước cho quản lý và nhắc
 * từng giáo vụ (xem startWeeklyReport).
 */

export type CustomerStatus = "won" | "studying_unpaid" | "trial_done" | "trial_upcoming" | "lost";

export const STATUS_TEXT: Record<CustomerStatus, { label: string; className: string }> = {
  won: { label: "Đã chốt", className: "bg-mint-50 text-mint-700" },
  studying_unpaid: { label: "Đang học · chưa đóng tiền", className: "bg-amber-100 text-amber-800" },
  trial_done: { label: "Học thử xong · chưa chốt", className: "bg-coral-50 text-coral-700" },
  trial_upcoming: { label: "Chờ học thử", className: "bg-navy-50 text-navy-700" },
  lost: { label: "Không học / hẹn sau", className: "bg-ivory-200 text-ink-600" },
};

export function statusOf(r: CoordinatorClass): CustomerStatus {
  if (r.paid) return "won";
  if (r.group === "studying") return "studying_unpaid";
  if (r.group === "trial_done") return "trial_done";
  if (r.group === "trial_upcoming") return "trial_upcoming";
  return "lost";
}

/** Chỉ nhận link http(s) — link nhập tay có thể là chữ bất kỳ. */
function httpUrl(url: string | null | undefined): string | null {
  const v = url?.trim();
  return v && /^https?:\/\//i.test(v) ? v : null;
}

export interface PendingCustomer {
  classId: number;
  name: string;
  guardian: string | null;
  subject: string;
  /** Link nhóm Messenger/Zalo của lớp và link cá nhân của khách, để bấm nhắn ngay. */
  groupUrl: string | null;
  personalUrl: string | null;
  status: CustomerStatus;
  /** Ngày đặt hẹn (giờ VN). */
  booked: string;
  trialDate: string | null;
  /** Số ngày kể từ buổi học thử (hoặc đặt hẹn nếu chưa học thử). */
  days: number;
  /** Lần chăm khách gần nhất (nhật ký chăm sóc), null là chưa ghi lần nào. */
  lastCare: string | null;
  todos: string[];
}

export interface StaffWeek {
  staffId: number;
  name: string;
  booked: number;
  /** Trong số khách đặt hẹn tuần này: tình trạng hiện tại. */
  cohort: Record<CustomerStatus, number>;
  tried: number;
  /** Khách đóng tiền lần đầu trong tuần (có thể đặt hẹn từ tuần trước). */
  wonThisWeek: number;
  /** Tất cả khách đang chưa chốt của bạn này (không riêng tuần) — việc cần nhắc. */
  pending: PendingCustomer[];
}

export interface WeeklyReport {
  from: string;
  to: string;
  staff: StaffWeek[];
  team: { booked: number; tried: number; won: number; wonThisWeek: number; pending: number; rate: number };
}

/** Thứ 2 đầu tuần chứa ngày `iso` (hoặc tuần này). */
export function weekStart(iso?: string): string {
  const base = iso && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T00:00:00`) : now();
  return toISODate(startOfWeekMonday(base));
}

const daysBetween = (a: string, b: string) =>
  Math.round((new Date(`${b}T00:00:00`).getTime() - new Date(`${a}T00:00:00`).getTime()) / 86_400_000);

export function buildWeeklyReport(monday: string, onlyStaffId?: number): WeeklyReport {
  const from = monday;
  const to = toISODate(addDays(new Date(`${monday}T00:00:00`), 6));
  const today = todayISO();
  const staffRows = db
    .prepare(
      `SELECT DISTINCT u.id, u.name FROM users u
        WHERE u.active = 1 AND (u.role = 'coordinator'
           OR u.id IN (SELECT coordinator_id FROM classes WHERE coordinator_id IS NOT NULL AND source = 'center'))
        ORDER BY u.name`
    )
    .all() as { id: number; name: string }[];

  const staff: StaffWeek[] = [];
  for (const s of staffRows) {
    if (onlyStaffId && s.id !== onlyStaffId) continue;
    const rows = listCoordinatorClasses(s.id);
    const cohort: Record<CustomerStatus, number> = { won: 0, studying_unpaid: 0, trial_done: 0, trial_upcoming: 0, lost: 0 };
    let booked = 0;
    let tried = 0;
    let wonThisWeek = 0;
    const pending: PendingCustomer[] = [];
    for (const r of rows) {
      const bookedDate = localFromSqlUtc(r.createdAt).slice(0, 10);
      const st = statusOf(r);
      if (bookedDate >= from && bookedDate <= to) {
        booked++;
        cohort[st]++;
        if (r.trialDate || st === "won" || st === "studying_unpaid") tried++;
      }
      const firstPaid = r.payments.length ? r.payments[r.payments.length - 1].paidAt : null;
      if (firstPaid && firstPaid >= from && firstPaid <= to) wonThisWeek++;
      if (st === "trial_done" || st === "studying_unpaid" || (st === "trial_upcoming" && bookedDate <= to)) {
        const since = r.trialDate ?? bookedDate;
        pending.push({
          classId: r.classId,
          name: r.name,
          guardian: r.guardian,
          subject: r.subject,
          groupUrl: httpUrl(r.groupUrl),
          personalUrl: r.facebookUrl ? httpUrl(normalizeFacebookUrl(r.facebookUrl)) : null,
          status: st,
          booked: bookedDate,
          trialDate: r.trialDate,
          days: Math.max(0, daysBetween(since, today)),
          lastCare: r.careLogs[0]?.date ?? null,
          todos: r.todos.map((t) => CARE_TODO_TEXT[t].label),
        });
      }
    }
    const order: CustomerStatus[] = ["trial_done", "studying_unpaid", "trial_upcoming"];
    pending.sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || b.days - a.days);
    if (!booked && !pending.length && !wonThisWeek && !onlyStaffId) continue;
    staff.push({ staffId: s.id, name: s.name, booked, cohort, tried, wonThisWeek, pending });
  }
  const sum = (f: (x: StaffWeek) => number) => staff.reduce((a, x) => a + f(x), 0);
  const tried = sum((x) => x.tried);
  const won = sum((x) => x.cohort.won + x.cohort.studying_unpaid);
  return {
    from,
    to,
    staff,
    team: {
      booked: sum((x) => x.booked),
      tried,
      won,
      wonThisWeek: sum((x) => x.wonThisWeek),
      pending: sum((x) => x.pending.filter((p) => p.status !== "trial_upcoming").length),
      rate: tried ? Math.round((won / tried) * 100) : 0,
    },
  };
}

const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** Tin nhắc một giáo vụ: các khách chưa chốt cần liên hệ. */
export function reminderText(s: StaffWeek): string {
  const list = s.pending.filter((p) => p.status !== "trial_upcoming");
  if (!list.length) return `Tuần này bạn không còn khách chưa chốt — tuyệt vời! 🎉`;
  const lines = list
    .slice(0, 10)
    .map(
      (p) =>
        `• ${p.name}${p.guardian && p.guardian !== p.name ? ` (PH ${p.guardian})` : ""} — ${STATUS_TEXT[p.status].label}, ${p.days} ngày${
          p.lastCare ? `, liên hệ lần cuối ${dm(p.lastCare)}` : ", chưa ghi lần liên hệ nào"
        }`
    );
  return `Bạn còn ${list.length} khách chưa chốt cần nhắc:\n${lines.join("\n")}${
    list.length > 10 ? `\n… và ${list.length - 10} khách khác — xem ở Lớp của tôi.` : ""
  }`;
}

/** Gửi nhắc cho một giáo vụ (thông báo trong web + Telegram nếu đã nối). */
export function remindStaff(s: StaffWeek, header: string) {
  notifyUser(s.staffId, `${header}\n${reminderText(s)}`);
}

/* ---------------------- Tự chạy mỗi 7 ngày (sáng thứ 2) ---------------------- */

const LAST_KEY = "weekly_report_last";
const SNAP_KEY = (monday: string) => `weekly_report_${monday}`;

declare global {
  var __musicnoteWeeklyReport: boolean | undefined;
}

/** Thứ 2 từ 8 giờ sáng: chốt báo cáo tuần trước, lưu lại và gửi đi (mỗi tuần một lần). */
export function runWeeklyReportIfDue(force = false) {
  const n = now();
  if (!force && (n.getDay() !== 1 || n.getHours() < 8)) return;
  const thisMonday = weekStart();
  if (!force && getSetting(LAST_KEY) === thisMonday) return;
  const lastMonday = toISODate(addDays(new Date(`${thisMonday}T00:00:00`), -7));
  const report = buildWeeklyReport(lastMonday);
  setSetting(SNAP_KEY(lastMonday), JSON.stringify({ at: toISODate(n), team: report.team, staff: report.staff.map((s) => ({
    staffId: s.staffId, name: s.name, booked: s.booked, tried: s.tried, cohort: s.cohort, wonThisWeek: s.wonThisWeek,
    pending: s.pending.filter((p) => p.status !== "trial_upcoming").length,
  })) }));
  setSetting(LAST_KEY, thisMonday);

  const label = `${dm(report.from)}–${dm(report.to)}`;
  for (const s of report.staff)
    remindStaff(
      s,
      `📊 Báo cáo tuần ${label}: bạn đặt hẹn ${s.booked} khách, chốt ${s.wonThisWeek} khách. Nhớ vào "Báo cáo tuần" điền tình hình khách và nộp báo cáo nhé.`
    );
  const admins = db.prepare("SELECT id FROM users WHERE active = 1 AND role IN ('admin', 'manager')").all() as { id: number }[];
  const t = report.team;
  const summary = `📊 Báo cáo khách tuần ${label}: đặt hẹn ${t.booked} · học thử ${t.tried} · chốt ${t.won} (${t.rate}%) · khách đóng tiền trong tuần ${t.wonThisWeek} · còn ${t.pending} khách chưa chốt.\n${report.staff
    .map((s) => `• ${s.name}: hẹn ${s.booked}, chốt ${s.wonThisWeek}, chưa chốt ${s.pending.filter((p) => p.status !== "trial_upcoming").length}`)
    .join("\n")}\nXem chi tiết: Báo cáo tuần.`;
  for (const a of admins) notifyUser(a.id, summary);
}

/** Số liệu đã chốt lúc gửi báo cáo của tuần `monday` (nếu đã chạy). */
export function weeklySnapshot(monday: string): { at: string; team: WeeklyReport["team"] } | null {
  const raw = getSetting(SNAP_KEY(monday));
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function startWeeklyReport() {
  if (globalThis.__musicnoteWeeklyReport) return;
  globalThis.__musicnoteWeeklyReport = true;
  const tick = () => {
    try {
      runWeeklyReportIfDue();
    } catch (e) {
      console.error("[bao-cao-tuan] lỗi:", e);
    }
  };
  setTimeout(tick, 60_000).unref();
  setInterval(tick, 30 * 60 * 1000).unref();
}

/* ---------------------- Báo cáo giáo vụ tự điền ---------------------- */

export interface SubmissionItem {
  classId: number;
  name: string;
  note: string;
  /** Ngày hẹn liên hệ lại (YYYY-MM-DD), có thể trống. */
  next: string | null;
}

export interface Submission {
  staffId: number;
  weekStart: string;
  summary: string | null;
  problems: string | null;
  plan: string | null;
  items: SubmissionItem[];
  /** "YYYY-MM-DD HH:MM" giờ VN. */
  submittedAt: string;
}

export function getSubmissions(monday: string): Map<number, Submission> {
  const rows = db
    .prepare("SELECT * FROM weekly_submissions WHERE week_start = ?")
    .all(monday) as {
    staff_id: number;
    week_start: string;
    summary: string | null;
    problems: string | null;
    plan: string | null;
    items: string;
    submitted_at: string;
  }[];
  const out = new Map<number, Submission>();
  for (const r of rows) {
    let items: SubmissionItem[] = [];
    try {
      items = JSON.parse(r.items);
    } catch {
      items = [];
    }
    out.set(r.staff_id, {
      staffId: r.staff_id,
      weekStart: r.week_start,
      summary: r.summary,
      problems: r.problems,
      plan: r.plan,
      items,
      submittedAt: localFromSqlUtc(r.submitted_at),
    });
  }
  return out;
}
