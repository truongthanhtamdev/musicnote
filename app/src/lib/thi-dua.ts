/**
 * Bảng thi đua của thực tập sinh đặt hẹn.
 *
 * Mọi con số ở đây TÍNH TỪ VIỆC ĐÃ XẢY RA trong hệ thống, không ai phải tự
 * khai: lớp tạo ra (đặt lịch học thử), buổi học thử giáo viên đã điểm danh,
 * khách mới đóng tiền, lần chấm công văn phòng. Không lưu điểm riêng — mở trang
 * là tính lại, nên sửa dữ liệu gốc (gỡ một khoản thu nhầm…) thì bảng tự đúng.
 *
 * DOANH SỐ chỉ tính KHÁCH MỚI: tiền một khách đóng trong tháng mà lần đóng đầu
 * tiên của khách đó cũng rơi vào tháng ấy. Khách cũ gia hạn gói không tính. Chỉ
 * tính lớp của trung tâm (không tính học viên riêng giáo viên tự thêm).
 */

import { db } from "./db";
import { getSetting, setSetting } from "./queries";
import { CARE_UNREACHED } from "./care";
import { foldVietnamese, localFromSqlUtc, monthRangeOf, todayISO, toISODate } from "./format";

/* ------------------------------- Cấu hình -------------------------------- */

export interface KpiTier {
  /** Doanh số khách mới cả team phải đạt (đồng). */
  at: number;
  /** % thưởng THÊM khi vượt mốc — cộng dồn với các mốc thấp hơn. */
  pct: number;
}

export interface KpiConfig {
  /** Mục tiêu doanh số khách mới mảng ÂM NHẠC trong tháng (mọi môn trừ Tiếng Việt). */
  target: number;
  /** Các mốc thưởng mảng âm nhạc, tăng dần. Vượt mốc nào thì cộng thêm % của mốc đó. */
  tiers: KpiTier[];
  /** Mảng TIẾNG VIỆT tính riêng: mục tiêu + mốc thưởng của riêng nó. */
  vi: { target: number; tiers: KpiTier[] };
  /** % doanh số khách mới mỗi tháng góp vào quỹ team (ăn uống, đi chơi). 0 = không có quỹ. */
  fundPct: number;
  /** Quỹ bắt đầu tích luỹ từ tháng nào (YYYY-MM). */
  fundStart: string;
  /** Nhiệm vụ tuần: mỗi thực tập sinh nộp bấy nhiêu clip (0 = tắt). */
  clipsPerWeek: number;
}

/**
 * Đổi tên khoá khi đổi cách hiểu mốc thưởng (trước: lấy % của mốc cao nhất;
 * nay: % các mốc cộng dồn) — cấu hình cũ lưu theo cách hiểu cũ thì bỏ, kẻo
 * 2% + 5% bị cộng thành 7%.
 */
const CONFIG_KEY = "kpi_team_config_v2";

/** Hạng mục chi phí ghi lúc tiêu quỹ team — trừ vào số dư quỹ. */
export const FUND_EXPENSE_CATEGORY = "Quỹ team (ăn uống, đi chơi)";

export const DEFAULT_KPI: KpiConfig = {
  target: 300_000_000,
  tiers: [
    { at: 100_000_000, pct: 1 },
    { at: 300_000_000, pct: 2 },
  ],
  vi: {
    target: 210_000_000,
    tiers: [
      { at: 70_000_000, pct: 1 },
      { at: 210_000_000, pct: 2 },
    ],
  },
  fundPct: 2,
  fundStart: "2026-12",
  clipsPerWeek: 3,
};

/** Hai mảng tính thưởng riêng: Tiếng Việt và Âm nhạc (mọi môn còn lại). */
export type TrackKey = "music" | "vi";
export const TRACK_LABEL: Record<TrackKey, string> = { music: "Âm nhạc", vi: "Tiếng Việt" };
export function trackOf(subject: string | null | undefined): TrackKey {
  return foldVietnamese(subject ?? "").replace(/\s+/g, " ").trim() === "tieng viet" ? "vi" : "music";
}

function parseTiers(raw: unknown): KpiTier[] {
  return (Array.isArray(raw) ? raw : [])
    .map((t) => ({ at: Number(t?.at), pct: Number(t?.pct) }))
    .filter((t) => Number.isFinite(t.at) && t.at > 0 && Number.isFinite(t.pct) && t.pct > 0)
    .sort((a, b) => a.at - b.at);
}

export function getKpiConfig(): KpiConfig {
  const raw = getSetting(CONFIG_KEY);
  if (!raw) return DEFAULT_KPI;
  try {
    const v = JSON.parse(raw) as Partial<KpiConfig>;
    const target = Number(v.target);
    const tiers = parseTiers(v.tiers);
    const viTarget = Number(v.vi?.target);
    const fundPct = Number(v.fundPct);
    const clips = Number(v.clipsPerWeek);
    return {
      target: Number.isFinite(target) && target > 0 ? target : DEFAULT_KPI.target,
      tiers,
      // Cấu hình lưu trước khi tách mảng Tiếng Việt chưa có `vi` → dùng mặc định.
      vi: v.vi
        ? { target: Number.isFinite(viTarget) && viTarget > 0 ? viTarget : DEFAULT_KPI.vi.target, tiers: parseTiers(v.vi.tiers) }
        : DEFAULT_KPI.vi,
      fundPct: Number.isFinite(fundPct) && fundPct >= 0 && fundPct <= 100 ? fundPct : DEFAULT_KPI.fundPct,
      clipsPerWeek: Number.isInteger(clips) && clips >= 0 && clips <= 50 ? clips : DEFAULT_KPI.clipsPerWeek,
      fundStart: typeof v.fundStart === "string" && /^\d{4}-\d{2}$/.test(v.fundStart) ? v.fundStart : DEFAULT_KPI.fundStart,
    };
  } catch {
    return DEFAULT_KPI;
  }
}

export function setKpiConfig(cfg: KpiConfig) {
  setSetting(CONFIG_KEY, JSON.stringify(cfg));
}

/** Điểm XP cho từng việc. Để ở một chỗ cho trang hiển thị luật chơi đọc lại. */
export const XP = {
  book: 10,
  trial: 15,
  win: 50,
  checkin: 5,
  clip: 10,
  care: 5,
} as const;

export const XP_RULES: { label: string; xp: number }[] = [
  { label: "Đặt lịch học thử (tạo lớp cho khách mới)", xp: XP.book },
  { label: "Buổi học thử diễn ra (giáo viên điểm danh)", xp: XP.trial },
  { label: "Khách mới đóng tiền (chốt lớp)", xp: XP.win },
  { label: "Chấm công văn phòng", xp: XP.checkin },
  { label: "Nộp clip học viên (trang Clip)", xp: XP.clip },
  { label: "Hỏi thăm / nhắc gia hạn khách đang học (Lớp của tôi)", xp: XP.care },
];

/** Mỗi cấp cần thêm bấy nhiêu XP. Cấp tính theo XP trong tháng. */
const XP_PER_LEVEL = 150;
const LEVEL_TITLES = [
  "Tân binh",
  "Tập sự",
  "Người kết nối",
  "Thợ săn lịch hẹn",
  "Cao thủ học thử",
  "Bậc thầy tư vấn",
  "Chiến thần chốt lớp",
  "Ngôi sao trung tâm",
  "Huyền thoại",
];

export function levelOf(xp: number) {
  const level = Math.floor(xp / XP_PER_LEVEL) + 1;
  const title = LEVEL_TITLES[Math.min(level, LEVEL_TITLES.length) - 1];
  const into = xp - (level - 1) * XP_PER_LEVEL;
  return { level, title, into, need: XP_PER_LEVEL, toNext: XP_PER_LEVEL - into };
}

/* --------------------------------- Dữ liệu -------------------------------- */

export type EventKind = "book" | "trial" | "win" | "checkin" | "clip" | "care";

export interface KpiEvent {
  staffId: number | null;
  kind: EventKind;
  /** Ngày theo giờ trung tâm, YYYY-MM-DD. */
  date: string;
  /** Mốc để sắp xếp (YYYY-MM-DD HH:MM khi biết giờ). */
  at: string;
  xp: number;
  /** "Piano · Na (Úc)" — đủ để cả team biết ai vừa làm gì, không lộ SĐT. */
  label: string;
}

export interface Badge {
  icon: string;
  name: string;
  hint: string;
  earned: boolean;
}

export interface StaffScore {
  id: number;
  name: string;
  xp: number;
  rank: number;
  /** Hạng tính tới hết hôm qua — để hiện tăng / giảm hạng. */
  prevRank: number | null;
  level: ReturnType<typeof levelOf>;
  revenue: number;
  newCustomers: number;
  booked: number;
  trials: number;
  checkins: number;
  /** Clip nộp trong tháng / trong tuần này. */
  clips: number;
  clipsWeek: number;
  /** % doanh số khách mới của người này trên tổng phần đã gắn người. */
  share: number;
  /** Phần thưởng team chia theo tỉ lệ doanh số mang về. */
  bonus: number;
  streak: number;
  badges: Badge[];
}

export interface Quest {
  title: string;
  detail?: string;
  done: boolean;
  xp?: number;
  href?: string;
}

export interface ThiDuaBoard {
  month: string;
  from: string;
  to: string;
  isCurrentMonth: boolean;
  daysLeft: number;
  config: KpiConfig;
  team: {
    revenue: number;
    /** Doanh số của lớp chưa gắn thực tập sinh nào — vẫn tính cho team. */
    unassigned: number;
    expectedByToday: number | null;
    newCustomers: number;
    /** Khách mới đóng tiền mà đã từng học thử — tử số của tỉ lệ chốt. */
    trialWins: number;
    booked: number;
    trials: number;
    /** Tổng thưởng team của cả hai mảng. */
    pool: number;
    /** Từng mảng (Âm nhạc, Tiếng Việt) tính mục tiêu và mốc thưởng riêng. */
    tracks: TrackStat[];
  };
  fund: {
    pct: number;
    start: string;
    /** Phần góp của tháng đang xem (tháng này thì còn tăng). */
    thisMonth: number;
    /** Tổng đã góp từ tháng bắt đầu tới nay. */
    accumulated: number;
    /** Đã chi (chi phí hạng mục quỹ team ghi ở trang Doanh thu). */
    spent: number;
    balance: number;
  };
  staff: StaffScore[];
  feed: KpiEvent[];
  /** Mọi khoản thu trong tháng của khách trung tâm, để soi từng bill tính vào doanh số. */
  bills: BillRow[];
}

export interface TrackStat {
  key: TrackKey;
  label: string;
  target: number;
  tiers: KpiTier[];
  revenue: number;
  /** Phần doanh số từ lớp chưa gắn người đặt hẹn. */
  unassigned: number;
  expectedByToday: number | null;
  newCustomers: number;
  /** Các mốc đã vượt (cộng dồn %). */
  reached: KpiTier[];
  /** Tổng % thưởng mảng này đang được hưởng. */
  pct: number;
  nextTier: KpiTier | null;
  pool: number;
}

export interface BillRow {
  id: number;
  /** Người đặt hẹn được tính doanh số (người phụ trách khách); null là lớp chưa gắn ai. */
  staffId: number | null;
  staffName: string | null;
  /** Người bấm ghi khoản thu. */
  recordedBy: number | null;
  recordedByName: string | null;
  paidAt: string;
  amount: number;
  /** "Piano · Na (Úc)" — không lộ SĐT. */
  label: string;
  /** Khách mới (đóng lần đầu trong tháng) — tính vào KPI. */
  isNew: boolean;
  hasBill: boolean;
  verified: boolean;
  note: string | null;
}

interface ClassInfo {
  id: number;
  student_name: string;
  student_phone: string | null;
  facebook_url: string | null;
  subject: string;
  country: string | null;
  coordinator_id: number | null;
  source: string;
  created_at: string;
  status: string;
  messenger_url: string | null;
}

/**
 * Một khách có thể có nhiều dòng lớp (học T2 và T5 là hai dòng), nên gom theo
 * số điện thoại, không có thì theo Facebook, cuối cùng mới theo chính lớp.
 */
function customerKey(c: Pick<ClassInfo, "id" | "student_phone" | "facebook_url">): string {
  const digits = (c.student_phone ?? "").replace(/\D/g, "");
  if (digits.length >= 8) return `p${digits.slice(-9)}`;
  const fb = (c.facebook_url ?? "").trim().toLowerCase().replace(/\/+$/, "");
  if (fb) return `f${fb}`;
  return `c${c.id}`;
}

/** Tên gọi ngắn: chữ cuối của họ tên ("Nguyễn Thị Na" → "Na"). */
function shortName(name: string): string {
  const parts = name
    .replace(/\s*[-–(].*$/, "")
    .trim()
    .split(/\s+/);
  return parts[parts.length - 1] || name.trim();
}

function describe(c: ClassInfo): string {
  return `${c.subject} · ${shortName(c.student_name)}${c.country ? ` (${c.country})` : ""}`;
}

function loadClasses(): Map<number, ClassInfo> {
  const rows = db
    .prepare(
      `SELECT id, student_name, student_phone, facebook_url, subject, country, coordinator_id,
              source, created_at, status, messenger_url
       FROM classes`
    )
    .all() as ClassInfo[];
  return new Map(rows.map((r) => [r.id, r]));
}

/**
 * Doanh số khách mới theo từng khách trong tháng `[from, to]`: khách nào có lần
 * đóng tiền đầu tiên nằm trong tháng thì mọi khoản họ đóng trong tháng đó đều
 * tính. Thực tập sinh được ghi là người đặt hẹn của lớp nhận tiền; lớp đó
 * chưa gắn ai thì mượn người đặt hẹn ở lớp khác của cùng khách.
 */
function newCustomerRevenue(classes: Map<number, ClassInfo>, from: string, to: string) {
  const payments = db
    .prepare("SELECT class_id, amount, paid_at FROM payments WHERE class_id IS NOT NULL AND amount > 0")
    .all() as { class_id: number; amount: number; paid_at: string }[];

  const coordinatorByKey = new Map<string, number>();
  for (const c of classes.values()) {
    if (c.source !== "center" || !c.coordinator_id) continue;
    const k = customerKey(c);
    if (!coordinatorByKey.has(k)) coordinatorByKey.set(k, c.coordinator_id);
  }

  const firstPaid = new Map<string, string>();
  for (const p of payments) {
    const c = classes.get(p.class_id);
    if (!c || c.source !== "center") continue;
    const k = customerKey(c);
    const prev = firstPaid.get(k);
    if (!prev || p.paid_at < prev) firstPaid.set(k, p.paid_at);
  }

  const customers = new Map<
    string,
    { key: string; staffId: number | null; amount: number; firstPaid: string; cls: ClassInfo }
  >();
  for (const p of payments) {
    if (p.paid_at < from || p.paid_at > to) continue;
    const c = classes.get(p.class_id);
    if (!c || c.source !== "center") continue;
    const k = customerKey(c);
    const first = firstPaid.get(k)!;
    if (first < from || first > to) continue; // khách cũ gia hạn
    const cur = customers.get(k);
    if (cur) {
      cur.amount += p.amount;
    } else {
      customers.set(k, {
        key: k,
        staffId: c.coordinator_id ?? coordinatorByKey.get(k) ?? null,
        amount: p.amount,
        firstPaid: first,
        cls: c,
      });
    }
  }
  return [...customers.values()];
}

/** Doanh số khách mới theo từng tháng (YYYY-MM), từ trước tới nay — để tích luỹ quỹ team. */
function newRevenueByMonth(classes: Map<number, ClassInfo>): Map<string, number> {
  const payments = db
    .prepare("SELECT class_id, amount, paid_at FROM payments WHERE class_id IS NOT NULL AND amount > 0")
    .all() as { class_id: number; amount: number; paid_at: string }[];
  const firstPaid = new Map<string, string>();
  for (const p of payments) {
    const c = classes.get(p.class_id);
    if (!c || c.source !== "center") continue;
    const k = customerKey(c);
    const prev = firstPaid.get(k);
    if (!prev || p.paid_at < prev) firstPaid.set(k, p.paid_at);
  }
  const byMonth = new Map<string, number>();
  for (const p of payments) {
    const c = classes.get(p.class_id);
    if (!c || c.source !== "center") continue;
    const month = p.paid_at.slice(0, 7);
    if (firstPaid.get(customerKey(c))!.slice(0, 7) !== month) continue;
    byMonth.set(month, (byMonth.get(month) ?? 0) + p.amount);
  }
  return byMonth;
}

function dayBefore(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return toISODate(new Date(y, m - 1, d - 1));
}

/**
 * Chuỗi ngày làm liên tục (tính tới hôm nay, hoặc tới hôm qua nếu hôm nay chưa
 * làm gì). Chủ nhật không có hoạt động thì bỏ qua chứ không làm đứt chuỗi.
 */
function streakOf(days: Set<string>, today: string): number {
  let d = days.has(today) ? today : dayBefore(today);
  let n = 0;
  for (let i = 0; i < 400; i++) {
    const [y, m, dd] = d.split("-").map(Number);
    const isSunday = new Date(y, m - 1, dd).getDay() === 0;
    if (days.has(d)) n++;
    else if (!isSunday) break;
    d = dayBefore(d);
  }
  return n;
}

/** Bảng thi đua của tháng chứa ngày `monthISO` (YYYY-MM hoặc YYYY-MM-DD). */
export function getThiDuaBoard(monthISO?: string): ThiDuaBoard {
  const today = todayISO();
  const base = monthISO && /^\d{4}-\d{2}/.test(monthISO) ? `${monthISO.slice(0, 7)}-01` : today;
  const { from, to } = monthRangeOf(base);
  const month = from.slice(0, 7);
  const isCurrentMonth = today >= from && today <= to;
  const config = getKpiConfig();
  const classes = loadClasses();

  const events: KpiEvent[] = [];

  // Đặt lịch học thử = tạo lớp cho khách. Khách học hai buổi một tuần có hai
  // dòng lớp tạo cùng lúc, chỉ tính một lần.
  const bookedSeen = new Set<string>();
  const sortedClasses = [...classes.values()].sort((a, b) => a.created_at.localeCompare(b.created_at));
  for (const c of sortedClasses) {
    if (c.source !== "center" || !c.coordinator_id) continue;
    const local = localFromSqlUtc(c.created_at);
    const date = local.slice(0, 10);
    if (date < from || date > to) continue;
    const k = `${customerKey(c)}|${date}`;
    if (bookedSeen.has(k)) continue;
    bookedSeen.add(k);
    events.push({ staffId: c.coordinator_id, kind: "book", date, at: local, xp: XP.book, label: describe(c) });
  }

  const trials = db
    .prepare(
      `SELECT a.class_id, a.session_date, a.check_out_time FROM attendance a
       WHERE a.is_trial = 1 AND a.status = 'completed' AND a.session_date BETWEEN ? AND ?`
    )
    .all(from, to) as { class_id: number; session_date: string; check_out_time: string | null }[];
  for (const t of trials) {
    const c = classes.get(t.class_id);
    if (!c || c.source !== "center") continue;
    events.push({
      staffId: c.coordinator_id,
      kind: "trial",
      date: t.session_date,
      at: `${t.session_date} ${t.check_out_time ?? "23:59"}`,
      xp: XP.trial,
      label: describe(c),
    });
  }

  const wins = newCustomerRevenue(classes, from, to);
  // Tỉ lệ chốt chỉ đếm khách có học thử: khách đóng tiền thẳng không qua học
  // thử mà cũng đếm thì tỉ lệ vượt 100%.
  const triedKeys = new Set(
    (
      db
        .prepare("SELECT DISTINCT class_id FROM attendance WHERE is_trial = 1 AND status = 'completed'")
        .all() as { class_id: number }[]
    )
      .map((r) => classes.get(r.class_id))
      .filter((c): c is ClassInfo => !!c)
      .map((c) => customerKey(c))
  );
  for (const w of wins) {
    events.push({
      staffId: w.staffId,
      kind: "win",
      date: w.firstPaid,
      at: `${w.firstPaid} 23:59`,
      xp: XP.win,
      label: describe(w.cls),
    });
  }

  const checkins = db
    .prepare(
      `SELECT user_id, work_date, checked_at FROM office_checkins
       WHERE voided = 0 AND work_date BETWEEN ? AND ?`
    )
    .all(from, to) as { user_id: number; work_date: string; checked_at: string }[];
  // Một ngày chấm công nhiều lần vẫn chỉ cộng một lần, kẻo bấm liên tục để cày điểm.
  const checkinSeen = new Set<string>();
  for (const ci of checkins) {
    const k = `${ci.user_id}|${ci.work_date}`;
    if (checkinSeen.has(k)) continue;
    checkinSeen.add(k);
    events.push({
      staffId: ci.user_id,
      kind: "checkin",
      date: ci.work_date,
      at: localFromSqlUtc(ci.checked_at),
      xp: XP.checkin,
      label: "Chấm công văn phòng",
    });
  }

  for (const c of db
    .prepare("SELECT created_by, created_at, title, platform FROM clips WHERE created_by IS NOT NULL")
    .all() as { created_by: number; created_at: string; title: string | null; platform: string }[]) {
    const local = localFromSqlUtc(c.created_at);
    const date = local.slice(0, 10);
    if (date < from || date > to) continue;
    events.push({
      staffId: c.created_by,
      kind: "clip",
      date,
      at: local,
      xp: XP.clip,
      label: c.title || `clip ${c.platform}`,
    });
  }

  // Chăm khách đang học. Mỗi khách mỗi ngày chỉ cộng một lần, và "chưa liên
  // lạc được" không có điểm — kẻo ghi liên tục để cày XP.
  const careSeen = new Set<string>();
  for (const l of db
    .prepare(
      `SELECT class_id, staff_id, kind, result, created_at FROM care_logs
        WHERE staff_id IS NOT NULL AND (result IS NULL OR result != ?) ORDER BY created_at`
    )
    .all(CARE_UNREACHED) as { class_id: number; staff_id: number; kind: string; result: string | null; created_at: string }[]) {
    const local = localFromSqlUtc(l.created_at);
    const date = local.slice(0, 10);
    if (date < from || date > to) continue;
    const c = classes.get(l.class_id);
    const k = `${l.staff_id}|${c ? customerKey(c) : l.class_id}|${date}`;
    if (careSeen.has(k)) continue;
    careSeen.add(k);
    events.push({
      staffId: l.staff_id,
      kind: "care",
      date,
      at: local,
      xp: XP.care,
      label: c ? describe(c) : "khách đang học",
    });
  }

  // Ai có mặt trên bảng: mọi thực tập sinh đang làm, cộng ai khác có điểm.
  const people = new Map<number, string>();
  for (const u of db
    .prepare("SELECT id, name FROM users WHERE role = 'coordinator' AND active = 1")
    .all() as { id: number; name: string }[])
    people.set(u.id, u.name);
  const extraIds = [...new Set(events.map((e) => e.staffId).filter((id): id is number => id != null))].filter(
    (id) => !people.has(id)
  );
  if (extraIds.length) {
    for (const u of db
      .prepare(`SELECT id, name FROM users WHERE id IN (${extraIds.map(() => "?").join(",")})`)
      .all(...extraIds) as { id: number; name: string }[])
      people.set(u.id, u.name);
  }

  // Ngày có hoạt động (để tính chuỗi) — nhìn lại 60 ngày, không chỉ trong tháng.
  const since = toISODate(new Date(Date.now() - 60 * 86_400_000));
  const activeDays = new Map<number, Set<string>>();
  const mark = (id: number | null, d: string) => {
    if (id == null) return;
    if (!activeDays.has(id)) activeDays.set(id, new Set());
    activeDays.get(id)!.add(d);
  };
  for (const r of db
    .prepare("SELECT user_id, work_date FROM office_checkins WHERE voided = 0 AND work_date >= ?")
    .all(since) as { user_id: number; work_date: string }[])
    mark(r.user_id, r.work_date);
  for (const c of classes.values()) {
    if (c.source === "center" && c.coordinator_id) mark(c.coordinator_id, localFromSqlUtc(c.created_at).slice(0, 10));
  }

  const yesterday = dayBefore(today);
  const score = (id: number, until: string) =>
    events.filter((e) => e.staffId === id && e.date <= until).reduce((s, e) => s + e.xp, 0);

  const teamRevenue = wins.reduce((s, w) => s + w.amount, 0);
  const attributed = wins.filter((w) => w.staffId != null).reduce((s, w) => s + w.amount, 0);

  const [ty, tm] = to.split("-").map(Number);
  const daysInMonth = new Date(ty, tm, 0).getDate();
  const dayOfMonth = Number(today.slice(8, 10));

  // Mỗi mảng có mục tiêu + mốc thưởng riêng; thưởng của mảng chia theo phần
  // doanh số mỗi người mang về TRONG mảng đó.
  const tracks: TrackStat[] = (["music", "vi"] as TrackKey[]).map((key) => {
    const cfg = key === "vi" ? config.vi : { target: config.target, tiers: config.tiers };
    const tw = wins.filter((w) => trackOf(w.cls.subject) === key);
    const revenue = tw.reduce((s, w) => s + w.amount, 0);
    const reached = cfg.tiers.filter((t) => revenue >= t.at);
    const pct = reached.reduce((s, t) => s + t.pct, 0);
    return {
      key,
      label: TRACK_LABEL[key],
      target: cfg.target,
      tiers: cfg.tiers,
      revenue,
      unassigned: tw.filter((w) => w.staffId == null).reduce((s, w) => s + w.amount, 0),
      expectedByToday: isCurrentMonth ? Math.round((cfg.target * dayOfMonth) / daysInMonth) : null,
      newCustomers: tw.length,
      reached,
      pct,
      nextTier: cfg.tiers.find((t) => revenue < t.at) ?? null,
      pool: Math.round((revenue * pct) / 100),
    };
  });
  const pool = tracks.reduce((s, t) => s + t.pool, 0);
  const bonusOf = (id: number) =>
    tracks.reduce((sum, t) => {
      const tw = wins.filter((w) => trackOf(w.cls.subject) === t.key);
      const att = tw.filter((w) => w.staffId != null).reduce((s, w) => s + w.amount, 0);
      const mine = tw.filter((w) => w.staffId === id).reduce((s, w) => s + w.amount, 0);
      return sum + (att > 0 ? (t.pool * mine) / att : 0);
    }, 0);

  // Quỹ team: góp đều mỗi tháng từ tháng bắt đầu tới nay, trừ đi khoản đã chi.
  const thisMonthKey = today.slice(0, 7);
  let accumulated = 0;
  if (config.fundPct > 0) {
    for (const [m, rev] of newRevenueByMonth(classes)) {
      if (m >= config.fundStart && m <= thisMonthKey) accumulated += Math.round((rev * config.fundPct) / 100);
    }
  }
  const spent = (
    db
      .prepare("SELECT COALESCE(SUM(amount), 0) AS s FROM expenses WHERE category = ? AND expense_date >= ?")
      .get(FUND_EXPENSE_CATEGORY, `${config.fundStart}-01`) as { s: number }
  ).s;

  const staff: StaffScore[] = [...people.entries()].map(([id, name]) => {
    const mine = events.filter((e) => e.staffId === id);
    const myWins = wins.filter((w) => w.staffId === id);
    const revenue = myWins.reduce((s, w) => s + w.amount, 0);
    const xp = mine.reduce((s, e) => s + e.xp, 0);
    const share = attributed > 0 ? revenue / attributed : 0;
    return {
      id,
      name,
      xp,
      rank: 0,
      prevRank: null,
      level: levelOf(xp),
      revenue,
      newCustomers: myWins.length,
      booked: mine.filter((e) => e.kind === "book").length,
      trials: mine.filter((e) => e.kind === "trial").length,
      checkins: mine.filter((e) => e.kind === "checkin").length,
      clips: mine.filter((e) => e.kind === "clip").length,
      clipsWeek: isCurrentMonth ? clipWeekProgress(id).count : 0,
      share,
      bonus: Math.round(bonusOf(id)),
      streak: isCurrentMonth ? streakOf(activeDays.get(id) ?? new Set(), today) : 0,
      badges: [],
    };
  });

  const byScore = (until: string) =>
    [...staff]
      .map((s) => ({ id: s.id, xp: until === to ? s.xp : score(s.id, until), revenue: s.revenue }))
      .sort((a, b) => b.xp - a.xp || b.revenue - a.revenue);
  byScore(to).forEach((r, i) => (staff.find((s) => s.id === r.id)!.rank = i + 1));
  if (isCurrentMonth && today > from) {
    byScore(yesterday).forEach((r, i) => (staff.find((s) => s.id === r.id)!.prevRank = i + 1));
  }
  staff.sort((a, b) => a.rank - b.rank);

  for (const s of staff) {
    const countries = new Set(wins.filter((w) => w.staffId === s.id && w.cls.country).map((w) => w.cls.country));
    s.badges = [
      { icon: "🌱", name: "Khai trương", hint: "Đặt lịch học thử đầu tiên trong tháng", earned: s.booked >= 1 },
      { icon: "🔥", name: "Chuỗi 7 ngày", hint: "Làm việc 7 ngày liên tục", earned: s.streak >= 7 },
      { icon: "⚡", name: "10 buổi học thử", hint: "10 buổi học thử diễn ra trong tháng", earned: s.trials >= 10 },
      { icon: "🎯", name: "5 khách mới", hint: "5 khách mới đóng tiền trong tháng", earned: s.newCustomers >= 5 },
      { icon: "💰", name: "50 triệu", hint: "Mang về 50 triệu doanh số khách mới", earned: s.revenue >= 50_000_000 },
      { icon: "🌏", name: "3 nước", hint: "Khách mới ở 3 nước khác nhau", earned: countries.size >= 3 },
      { icon: "👑", name: "Top 1", hint: "Đứng đầu bảng xếp hạng", earned: s.rank === 1 && s.xp > 0 },
      { icon: "🚀", name: "Cấp 10", hint: "Đạt cấp 10 trong tháng", earned: s.level.level >= 10 },
      {
        icon: "🎬",
        name: "Đủ clip tuần",
        hint: `Nộp đủ ${config.clipsPerWeek} clip trong tuần này`,
        earned: config.clipsPerWeek > 0 && s.clipsWeek >= config.clipsPerWeek,
      },
    ];
  }

  return {
    month,
    from,
    to,
    isCurrentMonth,
    daysLeft: isCurrentMonth ? daysInMonth - dayOfMonth : 0,
    config,
    team: {
      revenue: teamRevenue,
      unassigned: teamRevenue - attributed,
      expectedByToday: isCurrentMonth ? Math.round(((config.target + config.vi.target) * dayOfMonth) / daysInMonth) : null,
      newCustomers: wins.length,
      trialWins: wins.filter((w) => triedKeys.has(w.key)).length,
      booked: events.filter((e) => e.kind === "book").length,
      trials: events.filter((e) => e.kind === "trial").length,
      pool,
      tracks,
    },
    fund: {
      pct: config.fundPct,
      start: config.fundStart,
      thisMonth: month >= config.fundStart ? Math.round((teamRevenue * config.fundPct) / 100) : 0,
      accumulated,
      spent,
      balance: accumulated - spent,
    },
    staff,
    feed: events
      .filter((e) => e.kind !== "checkin" && e.staffId != null)
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, 8),
    bills: monthBills(classes, from, to),
  };
}

/** Các khoản thu trong tháng (lớp của trung tâm), mới nhất trước, kèm cờ khách mới. */
function monthBills(classes: Map<number, ClassInfo>, from: string, to: string): BillRow[] {
  const all = db
    .prepare(
      `SELECT p.id, p.class_id, p.amount, p.paid_at, p.note, p.recorded_by, p.bill_photo, p.verified_at, u.name AS recorder
         FROM payments p LEFT JOIN users u ON u.id = p.recorded_by
        WHERE p.class_id IS NOT NULL AND p.amount > 0`
    )
    .all() as {
    id: number;
    class_id: number;
    amount: number;
    paid_at: string;
    note: string | null;
    recorded_by: number | null;
    bill_photo: string | null;
    verified_at: string | null;
    recorder: string | null;
  }[];
  const firstPaid = new Map<string, string>();
  const coordinatorByKey = new Map<string, number>();
  for (const c of classes.values()) {
    if (c.source === "center" && c.coordinator_id && !coordinatorByKey.has(customerKey(c)))
      coordinatorByKey.set(customerKey(c), c.coordinator_id);
  }
  for (const p of all) {
    const c = classes.get(p.class_id);
    if (!c || c.source !== "center") continue;
    const k = customerKey(c);
    const prev = firstPaid.get(k);
    if (!prev || p.paid_at < prev) firstPaid.set(k, p.paid_at);
  }
  const names = new Map(
    (db.prepare("SELECT id, name FROM users").all() as { id: number; name: string }[]).map((u) => [u.id, u.name])
  );
  const rows: BillRow[] = [];
  for (const p of all) {
    if (p.paid_at < from || p.paid_at > to) continue;
    const c = classes.get(p.class_id);
    if (!c || c.source !== "center") continue;
    const k = customerKey(c);
    const first = firstPaid.get(k)!;
    const staffId = c.coordinator_id ?? coordinatorByKey.get(k) ?? null;
    rows.push({
      id: p.id,
      staffId,
      staffName: staffId ? (names.get(staffId) ?? null) : null,
      recordedBy: p.recorded_by,
      recordedByName: p.recorder,
      paidAt: p.paid_at,
      amount: p.amount,
      label: describe(c),
      isNew: first >= from && first <= to,
      hasBill: !!p.bill_photo,
      verified: !!p.verified_at,
      note: p.note,
    });
  }
  return rows.sort((a, b) => b.paidAt.localeCompare(a.paidAt) || b.id - a.id);
}

/** Thứ Hai đầu tuần (YYYY-MM-DD) của ngày `iso`. */
function mondayOf(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  const back = (dt.getDay() + 6) % 7;
  return toISODate(new Date(y, m - 1, d - back));
}

/** Số clip một người đã nộp trong tuần này (thứ Hai → Chủ nhật). */
export function clipWeekProgress(userId: number): { count: number; label: string } {
  const today = todayISO();
  const mon = mondayOf(today);
  const [y, m, d] = mon.split("-").map(Number);
  const sun = toISODate(new Date(y, m - 1, d + 6));
  const count = (
    db.prepare("SELECT created_at FROM clips WHERE created_by = ?").all(userId) as { created_at: string }[]
  ).filter((c) => {
    const date = localFromSqlUtc(c.created_at).slice(0, 10);
    return date >= mon && date <= sun;
  }).length;
  const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
  return { count, label: `${dm(mon)}–${dm(sun)}` };
}

/** Việc nên làm hôm nay của một thực tập sinh — lấy từ dữ liệu thật. */
export function questsFor(userId: number): Quest[] {
  const today = todayISO();
  const checkedIn = !!db
    .prepare("SELECT 1 FROM office_checkins WHERE user_id = ? AND work_date = ? AND voided = 0")
    .get(userId, today);
  const classes = [...loadClasses().values()].filter((c) => c.coordinator_id === userId && c.source === "center");
  const bookedToday = classes.some((c) => localFromSqlUtc(c.created_at).slice(0, 10) === today);

  const recent = toISODate(new Date(Date.now() - 45 * 86_400_000));
  const fresh = classes.filter(
    (c) => c.status === "active" && localFromSqlUtc(c.created_at).slice(0, 10) >= recent
  );
  const group = (list: ClassInfo[]) => {
    const seen = new Map<string, ClassInfo>();
    for (const c of list) if (!seen.has(customerKey(c))) seen.set(customerKey(c), c);
    return [...seen.values()];
  };
  const noGroup = group(fresh.filter((c) => !c.messenger_url));
  const noCountry = group(fresh.filter((c) => !c.country));
  const names = (list: ClassInfo[]) =>
    list
      .slice(0, 3)
      .map((c) => `${c.subject} ${shortName(c.student_name)}`)
      .join(", ") + (list.length > 3 ? ` và ${list.length - 3} lớp nữa` : "");

  const clipTarget = getKpiConfig().clipsPerWeek;
  const week = clipWeekProgress(userId);

  return [
    ...(clipTarget > 0
      ? [
          {
            title: `Nhiệm vụ tuần: nộp ${clipTarget} clip (${Math.min(week.count, clipTarget)}/${clipTarget})`,
            detail: week.count >= clipTarget ? `Đã đủ clip tuần ${week.label}` : `Tuần ${week.label} · dán link ở trang Clip học viên`,
            done: week.count >= clipTarget,
            xp: XP.clip,
            href: "/admin/clip",
          },
        ]
      : []),
    { title: "Chấm công văn phòng", done: checkedIn, xp: XP.checkin, href: "/admin/cham-cong" },
    { title: "Đặt ít nhất 1 lịch học thử", done: bookedToday, xp: XP.book, href: "/admin/tao-lop" },
    {
      title: noGroup.length ? `Tạo link nhóm cho ${noGroup.length} lớp mới` : "Lớp mới nào cũng đã có link nhóm",
      detail: noGroup.length ? names(noGroup) : undefined,
      done: noGroup.length === 0,
      href: "/admin/lop-cua-toi",
    },
    {
      title: noCountry.length ? `Bổ sung quốc gia cho ${noCountry.length} khách` : "Khách nào cũng đã có quốc gia",
      detail: noCountry.length ? names(noCountry) : undefined,
      done: noCountry.length === 0,
      href: "/admin/lop-cua-toi",
    },
  ];
}
