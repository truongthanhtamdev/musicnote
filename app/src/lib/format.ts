/** Giờ của trung tâm. Đổi bằng biến môi trường APP_TIME_ZONE nếu cần. */
export const APP_TIME_ZONE = process.env.APP_TIME_ZONE || "Asia/Ho_Chi_Minh";

const ZONED_PARTS = new Intl.DateTimeFormat("en-US", {
  timeZone: APP_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

/**
 * "Bây giờ" theo giờ trung tâm, không phụ thuộc múi giờ của máy chủ (VPS
 * đang chạy UTC). Trả về Date mà các hàm .getHours()/.getDay()/... đọc ra
 * đúng giờ Việt Nam, nên mọi chỗ tính ngày/giờ chỉ cần đổi `new Date()`
 * thành `now()` là khớp thực tế.
 */
export function now(): Date {
  const parts = ZONED_PARTS.formatToParts(new Date());
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return new Date(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour") % 24,
    get("minute"),
    get("second")
  );
}

/**
 * Mốc thời gian SQLite (datetime('now') — giờ UTC, dạng "YYYY-MM-DD HH:MM:SS")
 * đổi sang giờ trung tâm, trả "YYYY-MM-DD HH:MM". Không đổi thì lớp tạo lúc
 * 6h sáng bị ghi sang ngày hôm trước.
 */
export function localFromSqlUtc(value: string): string {
  const d = new Date(`${value.replace(" ", "T")}Z`);
  if (Number.isNaN(d.getTime())) return value.slice(0, 16);
  const parts = ZONED_PARTS.formatToParts(d);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  const hour = String(Number(get("hour")) % 24).padStart(2, "0");
  return `${get("year")}-${get("month")}-${get("day")} ${hour}:${get("minute")}`;
}

export function formatVND(amount: number): string {
  return amount.toLocaleString("vi-VN") + "đ";
}

/** "HH:MM" thành số phút tính từ 00:00. */
export function toMinutesOfDay(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

/**
 * Giờ kết thúc tính từ 00:00, KHÔNG vòng qua nửa đêm — lớp 23:00 dài 60 phút
 * trả về 1440. Dùng cho mọi phép so trùng giờ, vì giờ đã vòng ("00:00") so
 * sánh ra sai với giờ bắt đầu buổi tối.
 */
export function endMinutesOfDay(startTime: string, durationMinutes: number): number {
  return toMinutesOfDay(startTime) + durationMinutes;
}

export function formatTimeRange(startTime: string, durationMinutes: number): string {
  const total = endMinutesOfDay(startTime, durationMinutes);
  // Kết thúc đúng nửa đêm ghi "24:00" cho dễ đọc với lớp tối muộn; qua nửa đêm
  // thì ghi giờ thật của ngày hôm sau.
  const endStr =
    total === 1440
      ? "24:00"
      : `${String(Math.floor(total / 60) % 24).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
  return `${startTime} - ${endStr}`;
}

/** "2026-12-18" → "18/12/2026" (ngày/tháng/năm). */
export function vnDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

/**
 * Lớp khuya (kết thúc từ 22h00 trở đi, vd 23:00–24:00): học xong đã quá nửa
 * đêm hoặc sát nửa đêm, nên được điểm danh tới 12h trưa hôm sau mà KHÔNG tính
 * là điểm danh bù.
 */
export const NIGHT_CLASS_END_MINUTES = 22 * 60;
export const NIGHT_GRACE_UNTIL = "12:00";

export function isNightClass(startTime: string | null | undefined, durationMinutes: number): boolean {
  return !!startTime && /^\d{1,2}:\d{2}$/.test(startTime) && endMinutesOfDay(startTime, durationMinutes) >= NIGHT_CLASS_END_MINUTES;
}

/** Buổi `sessionDate` của lớp khuya còn trong giờ cho phép điểm danh (trước 12h trưa hôm sau). */
export function inNightGrace(
  sessionDate: string,
  startTime: string | null | undefined,
  durationMinutes: number,
  at: Date = now()
): boolean {
  if (!isNightClass(startTime, durationMinutes)) return false;
  const limit = new Date(`${sessionDate}T${NIGHT_GRACE_UNTIL}:00`);
  limit.setDate(limit.getDate() + 1);
  return at < limit;
}

/**
 * Giáo viên tự sửa điểm danh của mình TRONG NGÀY: ngày học hoặc ngày đã lưu
 * bản điểm danh đó (điểm danh bù hôm nay thì hôm nay còn sửa được). Lớp khuya
 * được thêm tới 12h trưa hôm sau. Qua mốc đó thì nhờ quản lý sửa.
 */
export function teacherCanEditAttendance(
  sessionDate: string,
  createdAtUtc: string | null | undefined,
  cls?: { start_time?: string | null; duration_minutes?: number | null },
  at: Date = now()
): boolean {
  const today = toISODate(at);
  if (sessionDate === today) return true;
  if (createdAtUtc && localFromSqlUtc(createdAtUtc).slice(0, 10) === today) return true;
  return !!cls && inNightGrace(sessionDate, cls.start_time, cls.duration_minutes ?? 60, at);
}

export function todayISO(): string {
  return toISODate(now());
}

export function toISODate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function nowHHMM(): string {
  const d = now();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** Add minutes to an "HH:MM" time-of-day string, wrapping past midnight. */
export function addMinutesToTime(time: string, minutes: number): string {
  const [h, m] = time.split(":").map(Number);
  const total = h * 60 + m + minutes;
  return `${String(Math.floor(total / 60) % 24).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

export function startOfWeekMonday(d: Date): Date {
  const date = new Date(d);
  const day = date.getDay(); // 0=Sun
  const diff = day === 0 ? -6 : 1 - day;
  date.setDate(date.getDate() + diff);
  date.setHours(0, 0, 0, 0);
  return date;
}

export function firstDayOfMonth(): string {
  const d = now();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

export function lastDayOfMonth(): string {
  const d = now();
  return toISODate(new Date(d.getFullYear(), d.getMonth() + 1, 0));
}

/**
 * Kỳ trọn tháng chứa ngày `dateISO`, dịch đi `offsetMonths` tháng.
 * Dùng để dựng link "Tháng trước / Tháng này" trên các trang lọc theo kỳ —
 * sang tháng mới thì bộ lọc mặc định dời đi, số liệu tháng cũ vẫn còn nguyên
 * nhưng người xem tưởng bị xoá; có link bấm một phát là hết hiểu nhầm.
 */
export function monthRangeOf(dateISO: string, offsetMonths = 0): { from: string; to: string } {
  const [y, m] = dateISO.split("-").map(Number);
  const base = new Date(y, m - 1 + offsetMonths, 1);
  return {
    from: `${base.getFullYear()}-${String(base.getMonth() + 1).padStart(2, "0")}-01`,
    to: toISODate(new Date(base.getFullYear(), base.getMonth() + 1, 0)),
  };
}

export function addDays(d: Date, days: number): Date {
  const date = new Date(d);
  date.setDate(date.getDate() + days);
  return date;
}

/** Next date on/after `from` that falls on `dayOfWeek` (0=CN..6=T7, JS getDay convention). */
export function nextOccurrence(dayOfWeek: number, from: Date = now()): Date {
  const d = new Date(from);
  d.setHours(0, 0, 0, 0);
  const diff = (dayOfWeek - d.getDay() + 7) % 7;
  d.setDate(d.getDate() + diff);
  return d;
}

/** Most recent date on/before `from` that falls on `dayOfWeek` — today counts if it matches. */
export function mostRecentOccurrence(dayOfWeek: number, from: Date = now()): Date {
  const d = new Date(from);
  d.setHours(0, 0, 0, 0);
  const diff = (d.getDay() - dayOfWeek + 7) % 7;
  d.setDate(d.getDate() - diff);
  return d;
}

/**
 * Turns whatever the user pasted into the Facebook field into an openable
 * link, or null when the field is blank. Accepts a full URL, a bare
 * "facebook.com/..." / "m.me/..." address, or just a username/handle — the
 * form is used on a phone, so nobody types "https://" by hand.
 */
export function normalizeFacebookUrl(raw: string): string | null {
  const value = raw.trim().replace(/^@/, "");
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value;
  // A Facebook address pasted without the scheme. Matched against the known
  // hosts rather than "has a dot", because handles routinely contain dots
  // (hoa.nguyen.98) and must still be read as usernames.
  if (/^(?:www\.|m\.)?(?:facebook\.com|fb\.com|fb\.me|m\.me|messenger\.com)\//i.test(value)) {
    return `https://${value}`;
  }
  return `https://facebook.com/${encodeURIComponent(value)}`;
}

/**
 * Bỏ dấu và hạ chữ thường, để gõ "tam" vẫn tìm ra "Tâm" và "dung" ra "Dũng".
 * Dùng cho tra cứu và cho việc gom nhóm theo tên, không dùng để hiển thị.
 */
export function foldVietnamese(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[đĐ]/g, (c) => (c === "đ" ? "d" : "D"))
    .toLowerCase();
}

/**
 * Link phòng học online mà giáo vụ dán vào: chấp nhận link Google Meet, Zoom,
 * Zalo... Thiếu "https://" thì thêm giúp, vì dán từ điện thoại hay rớt.
 * Trả về null khi ô để trống, và cũng null khi không phải link để không lưu
 * rác vào nút "Vào lớp" của học viên.
 */
export function normalizeMeetingUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  const withScheme = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (!url.hostname.includes(".")) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** Dấu "GV sửa lịch" (tô vàng cho quản lý soát) chỉ hiện trong bấy nhiêu ngày rồi tự tắt. */
export const SCHEDULE_FIX_SHOW_DAYS = 2;

/** Lần giáo viên sửa lịch (giờ UTC của SQLite) còn mới, đủ để tô vàng không. */
export function freshScheduleFix(utc: string | null | undefined, at: Date = now()): boolean {
  if (!utc) return false;
  const t = new Date(`${utc.replace(" ", "T")}Z`).getTime();
  return !Number.isNaN(t) && at.getTime() - t < SCHEDULE_FIX_SHOW_DAYS * 86400000;
}

/** Tên riêng của giáo viên (chữ cuối): "Phan Minh Nhật" → "Nhật", "MR Thiện" → "Thiện". */
export function givenName(name: string): string {
  const words = name.replace(/\(.*?\)/g, " ").trim().split(/\s+/).filter(Boolean);
  return words[words.length - 1] || name;
}

/**
 * Nhãn trong ô chọn giáo viên: tên riêng đứng trước ("Nhật · Phan Minh Nhật") để
 * mở danh sách gõ một chữ cái là nhảy tới đúng tên riêng, không phải họ.
 */
export function nameGivenFirst(name: string): string {
  const g = givenName(name);
  return g === name.trim() ? name : `${g} · ${name}`;
}

/** Xếp danh sách theo tên riêng (A→Z tiếng Việt), trùng tên riêng thì theo họ tên đầy đủ. */
export function sortByGivenName<T extends { name: string }>(list: T[]): T[] {
  return [...list].sort(
    (a, b) => givenName(a.name).localeCompare(givenName(b.name), "vi") || a.name.localeCompare(b.name, "vi")
  );
}

/**
 * Lọc theo ô "Tìm GV": gõ chữ đầu tên riêng là ra ("n" → Nhật, Nam…). Không ai có
 * tên riêng như vậy thì mới tìm theo chữ đầu của từ bất kỳ, rồi theo chuỗi con.
 */
export function filterByGivenName<T extends { name: string }>(list: T[], query: string): T[] {
  const needle = foldVietnamese(query.trim());
  if (!needle) return list;
  const fold = (t: T) => foldVietnamese(t.name.replace(/\(.*?\)/g, " "));
  if (!needle.includes(" ")) {
    const byGiven = list.filter((t) => foldVietnamese(givenName(t.name)).startsWith(needle));
    if (byGiven.length) return byGiven;
  }
  const byWord = list.filter((t) => ` ${fold(t)}`.includes(` ${needle}`));
  if (byWord.length) return byWord;
  return list.filter((t) => fold(t).includes(needle));
}
