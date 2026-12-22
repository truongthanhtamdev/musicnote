import { formatTimeRange, foldVietnamese, todayISO } from "./format";

export type Role = "admin" | "manager" | "coordinator" | "teacher" | "student";

export const ROLE_LABELS: Record<Role, string> = {
  admin: "Chủ trung tâm",
  manager: "Quản lý",
  coordinator: "Nhân viên đặt hẹn",
  teacher: "Giáo viên",
  student: "Học viên",
};

/**
 * Ba nhóm quyền, đặt tên theo Ý NGHĨA chứ không liệt kê vai trò ở từng chỗ.
 *
 * Trước đây mỗi trang tự viết ["admin", "coordinator"], nên thêm một vai trò
 * là phải sửa sáu chục chỗ và chỉ cần sót một chỗ là thủng quyền. Gom lại ba
 * hằng số thì lần sau đổi chính sách chỉ sửa đúng ở đây.
 */

/**
 * Vào được khu quản trị /admin. Riêng nhân viên đặt hẹn (role "coordinator")
 * chỉ được đúng hai trang khách: Khách tiềm năng và Đăng ký học thử — họ hẹn
 * khách chứ không vận hành lớp, nên không thấy lớp học, điểm danh hay giáo
 * viên. Mọi thứ đụng tới lớp học dùng MANAGE_ROLES.
 */
export const ADMIN_AREA_ROLES: Role[] = ["admin", "manager", "coordinator"];

/**
 * Toàn quyền trừ đúng một mục: tạo tài khoản, sửa giáo viên, chấm lương, ghi
 * thưởng, sao lưu, đổi cài đặt.
 *
 * Lưu ý: bản sao lưu là toàn bộ database, nên ai tải được nó thì về lý thuyết
 * vẫn đọc ra được doanh thu — đây là lựa chọn có chủ ý của chủ trung tâm, đổi
 * lại việc Quản lý tự lo được chuyện sao lưu.
 */
export const MANAGE_ROLES: Role[] = ["admin", "manager"];

/** Chỉ chủ trung tâm: sổ doanh thu và chi phí. */
export const MONEY_ROLES: Role[] = ["admin"];

export function roleHomePath(role: Role): string {
  if (role === "teacher") return "/teacher";
  if (role === "student") return "/student";
  // Nhân viên đặt hẹn chỉ tạo lớp, xem lớp của mình và thu nhập — vào thẳng
  // danh sách lớp của họ.
  if (role === "coordinator") return "/admin/lop-cua-toi";
  return "/admin";
}

export interface UserRow {
  id: number;
  name: string;
  email: string;
  password_hash: string;
  role: Role;
  phone: string | null;
  pay_per_session: number | null;
  /** Facebook/Zalo của khách — khách tự điền trong trang hồ sơ. */
  facebook_url: string | null;
  address: string | null;
  /** Ghi chú khách tự khai: trình độ, mong muốn, giờ rảnh... */
  note: string | null;
  /** Email nhận thư (xác nhận, link học, nhắc lịch) — khác `email` là tên đăng nhập. */
  contact_email: string | null;
  session_version?: number;
  languages: string; // comma-separated: "vi" | "vi,en"
  subjects: string; // comma-separated free text, e.g. "Guitar,Piano"; empty = not specified (matches any)
  /** Hộp thư Telegram đã kết nối; null là chưa bật nhắc lịch qua Telegram. */
  telegram_chat_id: string | null;
  telegram_staff_chat_id?: string | null;
  /** Lương chấm công văn phòng: tiền mỗi giờ (NULL = mặc định theo vai trò). */
  office_hourly_rate?: number | null;
  /** Điểm quản lý chấm cho giáo viên (1–5); null là chưa chấm. */
  teacher_score?: number | null;
  score_note?: string | null;
  /** Link nhóm Zalo trung tâm ↔ giáo viên, để giáo vụ liên hệ sắp lớp. */
  zalo_group_url?: string | null;
  /** Giáo viên đã nghỉ và bị xoá khỏi danh sách (vẫn giữ lịch sử). */
  archived_at?: string | null;
  /** Số giờ tính cho một lần chấm công (NULL = mặc định 4). */
  office_hours_per_checkin?: number | null;
  /** Lương một ca chấm công (đồng); NULL = tiền mỗi giờ × số giờ. */
  office_shift_pay?: number | null;
  /** 1 = nhân viên đặt hẹn được cấp quyền xem + sửa lớp học. */
  can_edit_classes?: number;
  /** Mã một lần để kết nối Telegram, đổi mới sau mỗi lần kết nối thành công. */
  telegram_link_code: string | null;
  active: number;
  created_at: string;
}

export type ClassLanguage = "vi" | "en";
export type ClassSource = "center" | "self";
export type ClassScheduleType = "fixed" | "flexible";
export type ClassStatus = "active" | "paused" | "ended";

export interface ClassRow {
  id: number;
  student_name: string;
  student_phone: string | null;
  guardian_name: string | null;
  /** Link Facebook của khách hàng, để nhắn tin liên hệ nhanh. */
  facebook_url: string | null;
  student_user_id: number | null;
  level: string | null;
  subject: string;
  language: ClassLanguage;
  source: ClassSource;
  package_id: number | null;
  schedule_type: ClassScheduleType;
  // For schedule_type === "flexible" these are placeholders (day_of_week: -1,
  // start_time: "") — there is no fixed weekly slot, so every session is
  // checked in ad-hoc via the "buổi học bù" flow instead of the daily list.
  day_of_week: number; // 0=CN..6=T7 (JS getDay convention)
  start_time: string; // HH:MM
  duration_minutes: number;
  teacher_id: number | null;
  /** Giáo vụ phụ trách khách của lớp — gốc để biết khoản thưởng thuộc về ai. */
  coordinator_id: number | null;
  /** Tên giáo viên tự đặt cho học viên, chỉ giáo viên thấy; null thì dùng student_name. */
  teacher_label: string | null;
  /** YYYY-MM-DD — buổi đầu tiên của lịch tuần; null thì tính từ ngày tạo lớp. */
  start_date: string | null;
  /** Link nhóm Messenger của lớp (bản sao điểm danh); null là chưa gắn. */
  messenger_url?: string | null;
  /** Mức lương GV (60 phút) chốt riêng cho lớp; null = theo mức chung của giáo viên. */
  teacher_rate60?: number | null;
  /** Lần giáo viên rà / lưu thông tin lớp ở trang "Cập nhật lớp". */
  info_checked_at?: string | null;
  /** Lần giáo viên sửa lịch học ở trang đó — quản lý xem như ô tô vàng. */
  schedule_fixed_at?: string | null;
  /** Đã xoá (vào thùng rác) lúc nào; null là chưa xoá. */
  deleted_at?: string | null;
  deleted_by?: number | null;
  /** Trạng thái trước khi xoá — để khôi phục đúng như cũ. */
  deleted_prev_stage?: string | null;
  /** Đánh dấu tay đã đóng tiền (lớp cũ thu ngoài hệ thống). */
  paid_marked_at?: string | null;
  /** Lớp không theo gói: "đã học tới buổi mấy" giáo viên điền lần gần nhất. */
  used_override?: number | null;
  used_override_set_at?: string | null;
  status: ClassStatus;
  notes: string | null;
  /** 1 while the class is still waiting on its first session, which counts as the trial ("buổi 0"). */
  trial_pending: number;
  /**
   * Mã lớp trong bảng Excel của trung tâm (VD "G2403022"). Là khoá để nhập lại
   * file mà không tạo lớp trùng; lớp thêm tay trong hệ thống thì để trống.
   */
  code: string | null;
  /** Trạng thái nghiệp vụ chi tiết (xem CLASS_STAGES); `status` được suy ra từ đây. */
  stage: ClassStage;
  /** Ngày dự kiến học lại, chỉ có nghĩa khi stage đang là một trạng thái Tạm OFF. */
  paused_until: string | null;
  /** Link phòng học online cố định của lớp (Google Meet / Zoom / Zalo). */
  meeting_url: string | null;
  created_at: string;
  /** Khách đến từ kênh nào (theo danh sách nguồn khách). */
  customer_channel?: string | null;
  /** Ghi rõ thêm về kênh: bài quảng cáo nào, ai giới thiệu… */
  customer_channel_note?: string | null;
  /** Khách đang ở nước nào (Việt Nam, Mỹ, Úc…). */
  country?: string | null;
  /** Mã HV cũ của các thẻ đã gộp vào khách này, cách nhau dấu phẩy. */
  alias_codes?: string | null;
  /** Buổi trùng thứ + giờ bị ngừng khi gộp vào lớp này. */
  merged_into?: number | null;
}

/** Các nước hay gặp, gợi ý sẵn trong ô Quốc gia (gõ nước khác vẫn được). */
export const COUNTRIES = [
  "Việt Nam",
  "Mỹ",
  "Canada",
  "Úc",
  "New Zealand",
  "Anh",
  "Đức",
  "Pháp",
  "Hà Lan",
  "Bỉ",
  "Thuỵ Sĩ",
  "Na Uy",
  "Thuỵ Điển",
  "Đan Mạch",
  "Phần Lan",
  "Séc",
  "Ba Lan",
  "Nga",
  "Nhật Bản",
  "Hàn Quốc",
  "Đài Loan",
  "Singapore",
  "Malaysia",
  "Thái Lan",
  "Trung Quốc",
  "UAE",
];

const COUNTRY_ALIASES: Record<string, string> = {
  vn: "Việt Nam", vietnam: "Việt Nam", "viet nam": "Việt Nam",
  us: "Mỹ", usa: "Mỹ", my: "Mỹ", "hoa ky": "Mỹ", america: "Mỹ", "united states": "Mỹ",
  au: "Úc", uc: "Úc", australia: "Úc", ca: "Canada", nz: "New Zealand",
  uk: "Anh", england: "Anh", "united kingdom": "Anh", duc: "Đức", germany: "Đức", phap: "Pháp", france: "Pháp",
  nhat: "Nhật Bản", japan: "Nhật Bản", han: "Hàn Quốc", korea: "Hàn Quốc", "dai loan": "Đài Loan", taiwan: "Đài Loan",
};

/** Nước bấm chọn nhanh trong form tạo lớp — còn lại chọn "Nước khác". */
export const QUICK_COUNTRIES = ["Việt Nam", "Úc", "Mỹ", "Canada", "Singapore"];

/** Mã gọi quốc tế, để SĐT khách nước ngoài lưu kèm mã — bấm gọi / Zalo / WhatsApp là đúng số. */
export const DIAL_CODES: Record<string, string> = {
  "Việt Nam": "+84", Mỹ: "+1", Canada: "+1", Úc: "+61", "New Zealand": "+64", Anh: "+44", Đức: "+49",
  Pháp: "+33", "Hà Lan": "+31", Bỉ: "+32", "Thuỵ Sĩ": "+41", "Na Uy": "+47", "Thuỵ Điển": "+46",
  "Đan Mạch": "+45", "Phần Lan": "+358", Séc: "+420", "Ba Lan": "+48", Nga: "+7", "Nhật Bản": "+81",
  "Hàn Quốc": "+82", "Đài Loan": "+886", Singapore: "+65", Malaysia: "+60", "Thái Lan": "+66",
  "Trung Quốc": "+86", UAE: "+971",
};

/**
 * SĐT khách nước ngoài gõ kiểu trong nước ("0412 345 678") thì thêm mã nước
 * ("+61 412 345 678"). Số Việt Nam, số đã có "+" hoặc nước không rõ mã thì giữ nguyên.
 */
export function phoneWithDialCode(phone: string, country: string | null): string {
  const p = phone.trim();
  const code = country ? DIAL_CODES[country] : undefined;
  if (!p || !code || country === "Việt Nam" || p.startsWith("+")) return p;
  if (p.startsWith("00")) return `+${p.slice(2)}`;
  return `${code} ${p.replace(/^0+/, "")}`;
}

/** Viết thống nhất tên nước: "usa", "Hoa Kỳ" → "Mỹ"; nước lạ giữ nguyên chữ người gõ. */
export function canonicalCountry(raw: string): string | null {
  const v = raw.trim().replace(/\s+/g, " ").slice(0, 60);
  if (!v) return null;
  const key = v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/\./g, "");
  const hit = COUNTRIES.find(
    (c) => c.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase() === key
  );
  return hit ?? COUNTRY_ALIASES[key] ?? v;
}


export interface PackageRow {
  id: number;
  total_sessions: number;
  /** Số buổi trung tâm tặng thêm — cộng vào tổng nhưng khách không trả tiền. */
  bonus_sessions: number;
  /** Khách đã đăng ký bao nhiêu khóa tính tới gói này (khóa 1, khóa 2...). */
  course_count: number;
  started_at: string;
  /** A manually-entered baseline for "sessions used"; null = use the plain computed count. */
  used_override: number | null;
  /** When used_override was last set — completed attendance recorded after this counts on top of it. Null when used_override is null. */
  used_override_set_at: string | null;
  created_at: string;
}

export interface PaymentRow {
  id: number;
  class_id: number | null;
  amount: number;
  paid_at: string;
  note: string | null;
  created_at: string;
  /** Tên tệp ảnh bill (DATA_DIR/bills), null là chưa có. */
  bill_photo?: string | null;
}

export interface ExpenseRow {
  id: number;
  category: string;
  amount: number;
  expense_date: string;
  note: string | null;
  created_at: string;
}

export interface NotificationRow {
  id: number;
  user_id: number;
  message: string;
  class_id: number | null;
  read_at: string | null;
  created_at: string;
}

export type TrialRequestStatus = "new" | "contacted" | "done" | "cancelled";

/** Một lượt khách để lại thông tin xin học thử ở trang chủ. */
export interface TrialRequestRow {
  id: number;
  /** Số buổi học thử — 1 là mức thường; hơn 1 là khách trúng vòng quay theo luật cũ. */
  trial_sessions: number;
  /** Số buổi tặng thêm khi đăng ký khóa, quay trúng ở vòng quay; null là chưa quay. */
  wheel_prize: number | null;
  /** Email khách điền lúc đăng ký — trung tâm gửi link học thử qua đây. */
  email: string | null;
  name: string;
  phone: string;
  /** Facebook/Zalo/email — cách liên hệ phụ khách tự khai. */
  contact: string | null;
  /** Khách đang ở nước nào (tự chọn lúc đăng ký). */
  country?: string | null;
  subject: string;
  language: ClassLanguage;
  note: string | null;
  status: TrialRequestStatus;
  created_at: string;
}

export const TRIAL_REQUEST_STATUS_LABELS: Record<TrialRequestStatus, string> = {
  new: "Mới",
  contacted: "Đã liên hệ",
  done: "Đã xếp lớp",
  cancelled: "Không học",
};

export const EXPENSE_CATEGORY_SUGGESTIONS = [
  "Quảng cáo (Ads)",
  "Vận hành",
  "Mặt bằng",
  // Trùng đúng chữ với FUND_EXPENSE_CATEGORY (lib/thi-dua) — chi ở mục này là trừ vào quỹ team.
  "Quỹ team (ăn uống, đi chơi)",
  "Khác",
];

export interface PricingTier {
  sessions: number;
  /** Tên gói trên trang chủ, VD "Gói Khởi Đầu". */
  name: string;
  /** Học phí trọn gói (VNĐ); null = chưa niêm yết → trang chủ hiện "Liên hệ", hệ thống để admin tự gõ. */
  price: number | null;
  /** Giá niêm yết cho học viên trả bằng USD, nếu có. */
  priceUSD?: number;
  /** Nhãn nổi trên thẻ giá, VD "Phổ biến nhất". */
  badge?: string;
  features: string[];
}

const ONE_ON_ONE = "Học 1 kèm 1 online qua Zoom/Meet";

/**
 * Bảng giá niêm yết trên trang chủ, đồng thời là nguồn để tự điền học phí
 * lúc thu tiền — sửa giá một chỗ là cả hai nơi đổi cùng nhau, không bao giờ
 * có chuyện trang chủ ghi một đằng hệ thống tính một nẻo.
 *
 * Bộ môn không có trong bảng này (môn admin tự gõ) thì không có giá gợi ý,
 * admin nhập số tiền bằng tay. Saxophone dùng giá Piano (xem getSuggestedPackagePrice).
 */
export const PRICING: { subject: string; tiers: PricingTier[] }[] = [
  {
    subject: "Guitar",
    tiers: [
      {
        sessions: 20,
        name: "Gói Khởi Đầu",
        price: 7_500_000,
        priceUSD: 300,
        features: [
          ONE_ON_ONE,
          "8+ hợp âm cơ bản và barre",
          "Strumming & Fingerpicking",
          "Đọc tab guitar",
          "3–5 bài nhạc hoàn chỉnh",
          "Hỗ trợ qua tin nhắn",
          "Chứng nhận hoàn thành",
        ],
      },
      {
        sessions: 50,
        name: "Gói Nâng Cao",
        price: 15_000_000,
        priceUSD: 600,
        badge: "Phổ biến nhất",
        features: [
          ONE_ON_ONE,
          "Toàn bộ nội dung gói 20 buổi",
          "Solo guitar & lead playing",
          "Fingerstyle nâng cao",
          "Lý thuyết âm nhạc cơ bản",
          "10+ bài nhạc đa thể loại",
          "Ưu tiên đặt lịch & hỗ trợ 24/7",
        ],
      },
      {
        sessions: 100,
        name: "Gói Toàn Diện",
        price: 28_000_000,
        badge: "Tiết kiệm nhất",
        features: [
          "Toàn bộ nội dung gói 50 buổi",
          "Sáng tác & improvisation",
          "Pop, Folk, Ballad, Fingerstyle",
          "20+ bài nhạc đa thể loại",
          "Tự học bài mới độc lập",
          "Video ghi lại từng buổi học",
          "Mini concert tốt nghiệp",
        ],
      },
    ],
  },
  {
    subject: "Piano",
    tiers: [
      {
        sessions: 20,
        name: "Gói Khởi Đầu",
        price: 8_000_000,
        priceUSD: 325,
        features: [
          ONE_ON_ONE,
          "Kỹ thuật tay trái & tay phải",
          "Đọc nốt nhạc cơ bản",
          "Hòa âm & đệm bài hát",
          "3–5 bài nhạc hoàn chỉnh",
          "Hỗ trợ qua tin nhắn",
          "Chứng nhận hoàn thành",
        ],
      },
      {
        sessions: 50,
        name: "Gói Nâng Cao",
        price: 16_000_000,
        priceUSD: 650,
        badge: "Phổ biến nhất",
        features: [
          ONE_ON_ONE,
          "Toàn bộ nội dung gói 20 buổi",
          "Kỹ thuật nâng cao: pedal, dynamics",
          "Lý thuyết âm nhạc & hòa âm",
          "10+ bài nhạc đa thể loại",
          "Ưu tiên đặt lịch & hỗ trợ 24/7",
          "Video ghi lại từng buổi học",
        ],
      },
      {
        sessions: 100,
        name: "Gói Toàn Diện",
        price: 30_000_000,
        badge: "Tiết kiệm nhất",
        features: [
          "Toàn bộ nội dung gói 50 buổi",
          "Hòa âm nâng cao & nhạc lý",
          "Pop, Ballad, Bossa Nova, Classic nhẹ",
          "20+ bài nhạc đa thể loại",
          "Tự sáng tạo intro/outro riêng",
          "Video ghi lại từng buổi học",
          "Mini concert tốt nghiệp",
        ],
      },
    ],
  },
  // Violin và Thanh nhạc: mới có giá gói 20/50 (bằng Piano, theo bảng giá cũ
  // của hệ thống). Gói 100 và danh sách nội dung chưa lấy được từ trang chủ
  // nên để trống — bổ sung khi có.
  {
    subject: "Violin",
    tiers: [
      { sessions: 20, name: "Gói Khởi Đầu", price: 8_000_000, features: [ONE_ON_ONE] },
      { sessions: 50, name: "Gói Nâng Cao", price: 16_000_000, badge: "Phổ biến nhất", features: [ONE_ON_ONE] },
      { sessions: 100, name: "Gói Toàn Diện", price: null, features: [] },
    ],
  },
  {
    subject: "Thanh nhạc",
    tiers: [
      { sessions: 20, name: "Gói Khởi Đầu", price: 8_000_000, features: [ONE_ON_ONE] },
      { sessions: 50, name: "Gói Nâng Cao", price: 16_000_000, badge: "Phổ biến nhất", features: [ONE_ON_ONE] },
      { sessions: 100, name: "Gói Toàn Diện", price: null, features: [] },
    ],
  },
  // Toán: giá bằng Guitar. Tiếng Việt: 7 / 15 / 27 triệu.
  {
    subject: "Toán",
    tiers: [
      {
        sessions: 20,
        name: "Gói Khởi Đầu",
        price: 7_500_000,
        priceUSD: 300,
        features: [
          ONE_ON_ONE,
          "Kiểm tra trình độ & lộ trình riêng",
          "Củng cố kiến thức nền tảng theo lớp",
          "Luyện kỹ năng giải bài tập",
          "Bài tập về nhà có chấm chữa",
          "Báo cáo tiến độ cho phụ huynh",
          "Hỗ trợ qua tin nhắn",
        ],
      },
      {
        sessions: 50,
        name: "Gói Nâng Cao",
        price: 15_000_000,
        priceUSD: 600,
        badge: "Phổ biến nhất",
        features: [
          ONE_ON_ONE,
          "Toàn bộ nội dung gói 20 buổi",
          "Bám sát chương trình trên lớp",
          "Luyện đề kiểm tra giữa kỳ / cuối kỳ",
          "Toán tư duy & bài nâng cao",
          "Ưu tiên đặt lịch & hỗ trợ 24/7",
        ],
      },
      {
        sessions: 100,
        name: "Gói Toàn Diện",
        price: 28_000_000,
        badge: "Tiết kiệm nhất",
        features: [
          "Toàn bộ nội dung gói 50 buổi",
          "Ôn thi chuyển cấp / học sinh giỏi",
          "Luyện đề theo cấu trúc đề thi",
          "Rèn tư duy logic & khả năng tự học",
          "Video ghi lại từng buổi học",
          "Báo cáo tiến độ hằng tháng",
        ],
      },
    ],
  },
  {
    subject: "Tiếng Việt",
    tiers: [
      {
        sessions: 20,
        name: "Gói Khởi Đầu",
        price: 7_000_000,
        priceUSD: 280,
        features: [
          ONE_ON_ONE,
          "Kiểm tra trình độ & lộ trình riêng",
          "Đánh vần, đọc trôi chảy",
          "Chính tả & viết chữ đẹp",
          "Mở rộng vốn từ",
          "Phù hợp cả trẻ Việt kiều",
          "Báo cáo tiến độ cho phụ huynh",
        ],
      },
      {
        sessions: 50,
        name: "Gói Nâng Cao",
        price: 15_000_000,
        priceUSD: 600,
        badge: "Phổ biến nhất",
        features: [
          ONE_ON_ONE,
          "Toàn bộ nội dung gói 20 buổi",
          "Đọc hiểu văn bản",
          "Viết câu, đoạn văn đúng ngữ pháp",
          "Tập làm văn theo chương trình",
          "Ưu tiên đặt lịch & hỗ trợ 24/7",
        ],
      },
      {
        sessions: 100,
        name: "Gói Toàn Diện",
        price: 27_000_000,
        badge: "Tiết kiệm nhất",
        features: [
          "Toàn bộ nội dung gói 50 buổi",
          "Cảm thụ văn học",
          "Viết bài văn hoàn chỉnh",
          "Giao tiếp & thuyết trình tự tin",
          "Video ghi lại từng buổi học",
          "Báo cáo tiến độ hằng tháng",
        ],
      },
    ],
  },
];

export function getSuggestedPackagePrice(
  subject: string,
  totalSessions: number
): number | null {
  // Saxophone giá bằng Piano / Violin (8tr / 16tr) — chưa có trang giá riêng
  // ở trang chủ nên mượn bảng của Piano thay vì thêm một tab rỗng.
  const PRICE_ALIAS: Record<string, string> = { Saxophone: "Piano" };
  const tiers = PRICING.find((p) => p.subject === (PRICE_ALIAS[subject] ?? subject))?.tiers;
  return tiers?.find((t) => t.sessions === totalSessions)?.price ?? null;
}

/** A half-hour block a teacher has marked BUSY (personal, not a class) — everything else on the grid defaults to free. */
export interface BusySlotRow {
  id: number;
  teacher_id: number;
  day_of_week: number;
  start_time: string;
  end_time: string;
}

export type AttendanceStatus =
  | "completed"
  | "teacher_absent"
  | "student_absent"
  | "rescheduled";

export interface AttendanceRow {
  id: number;
  class_id: number;
  teacher_id: number;
  session_date: string; // YYYY-MM-DD
  status: AttendanceStatus;
  check_in_time: string | null;
  check_out_time: string | null;
  fb_checkin_confirmed: number;
  lesson_content: string | null;
  /** Nhận xét học viên — phụ huynh xem qua link "Nhận xét các buổi học". */
  student_comment?: string | null;
  /** Bài tập về nhà giao cho học viên sau buổi học. */
  homework?: string | null;
  /** Mục tiêu tiếp theo — mục 4 trong tin điểm danh gửi vào nhóm lớp. */
  next_goal?: string | null;
  is_trial: number;
  note: string | null;
  // Only meaningful when hasRescheduleInfo(status): the date/time the
  // teacher and student agreed to move this session to.
  rescheduled_to_date: string | null;
  rescheduled_to_time: string | null;
  /**
   * Buổi này vẫn trừ vào gói dù không dạy: khách vắng mà không báo trước nên
   * giáo viên đã giữ chỗ suốt khung giờ đó. Chỉ dùng cho "HS vắng"; các trạng
   * thái khác luôn là 0.
   */
  counts_as_used: number;
  /**
   * Buổi được điểm danh sau ngày học (điểm danh bù) thay vì ngay hôm đó. Đặt
   * lúc giáo viên tạo bản ghi; sửa lại sau này không làm thay đổi cờ.
   */
  late_checkin: number;
  /** Mã trong link chấm sao gửi cho khách; chỉ buổi "Đã dạy" mới dùng tới. */
  rating_token: string | null;
  /** Lần cuối giáo viên tự sửa buổi này sau ngày học (giờ UTC của SQLite). */
  teacher_edited_at?: string | null;
  /** Quản trị / giáo vụ điểm danh hộ giáo viên (users.id người bấm lưu). */
  proxy_by?: number | null;
  created_at: string;
}

export interface RescheduleRequestRow {
  id: number;
  class_id: number;
  requested_by: number;
  /** Buổi gốc bị dời (YYYY-MM-DD). */
  session_date: string;
  to_date: string;
  to_time: string;
  reason: string | null;
  status: RescheduleStatus;
  response_note: string | null;
  responded_by: number | null;
  responded_at: string | null;
  created_at: string;
}

export type RescheduleStatus = "pending" | "approved" | "declined" | "cancelled";

export const RESCHEDULE_STATUS_LABELS: Record<RescheduleStatus, string> = {
  pending: "Chờ giáo viên duyệt",
  approved: "Đã duyệt",
  declined: "Không duyệt",
  cancelled: "Đã hủy",
};

export interface CenterContact {
  facebook: string | null;
  zalo: string | null;
}

/**
 * Báo nghỉ trước bấy nhiêu tiếng thì mới coi là "có báo" và không bị trừ tiết.
 * Sát giờ hơn thì giáo viên đã dành sẵn khung đó rồi, không nhận lớp khác
 * được nữa, nên buổi vẫn tính vào gói.
 */
export const CANCEL_NOTICE_HOURS = 12;

/** Buổi học báo nghỉ lúc này thì còn được miễn trừ tiết không? */
export function isNoticeInTime(sessionDate: string, startTime: string, at: Date): boolean {
  const [h, m] = startTime.split(":").map(Number);
  const [y, mo, d] = sessionDate.split("-").map(Number);
  const startsAt = new Date(y, mo - 1, d, h, m);
  return startsAt.getTime() - at.getTime() >= CANCEL_NOTICE_HOURS * 60 * 60 * 1000;
}

/**
 * Số tiết được quên điểm danh mỗi THÁNG (điểm danh bù trong 48h thì được tha,
 * xem lib/late-rules.ts). Từ tiết thứ LATE_CHECKIN_FREE_QUOTA + 1 trở đi, hoặc bù
 * quá 48h, buổi đó không được tính công —
 * điểm danh và ghi nội dung bài học đúng buổi là việc bắt buộc, vì khách hàng
 * đọc phần nội dung đó. Chủ trung tâm đổi được trong "Cài đặt trung tâm".
 */
export const LATE_CHECKIN_FREE_QUOTA = 4;

/** Truy ngược bấy nhiêu ngày để tìm buổi giáo viên quên điểm danh. */
export const MISSED_CHECKIN_DAYS = 30;

/**
 * Nhắc lịch cho học viên trong vòng bấy nhiêu ngày tới. Đủ dài để sau khi xin
 * nghỉ một buổi, học viên thấy ngay buổi kế tiếp của tuần sau thay vì thấy
 * danh sách trống.
 */
export const REMINDER_DAYS = 14;

/** Học viên chọn giờ học bù trong vòng bấy nhiêu ngày tới. */
export const MAKEUP_WINDOW_DAYS = 21;

export const DAY_LABELS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
export const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

/** Giờ sớm nhất trung tâm nhận lớp. */
export const DAY_START_HOUR = 5;

/**
 * Nhãn giờ theo bước 30 phút từ 05:00 đến 23:30, dùng chung cho mọi lưới
 * ngày×giờ và ô chọn giờ. Mở từ 5 giờ sáng vì trung tâm có nhận lớp sớm, và
 * kéo tới 23:30 vì cũng có lớp tối muộn — lớp 23:00 dài 60 phút kết thúc
 * đúng 24:00.
 */
export const TIME_SLOTS: string[] = (() => {
  const slots: string[] = [];
  for (let h = DAY_START_HOUR; h < 24; h++) {
    slots.push(`${String(h).padStart(2, "0")}:00`);
    slots.push(`${String(h).padStart(2, "0")}:30`);
  }
  return slots;
})();

export const DURATION_OPTIONS = [30, 45, 60, 90];

/**
 * Bộ môn trung tâm đang nhận dạy — vừa là gợi ý khi xếp lớp/khai hồ sơ giáo
 * viên, vừa là danh sách môn khách chọn khi đăng ký học thử. Ngoài nhạc cụ,
 * trung tâm còn nhận dạy Toán, Tiếng Việt và Tiếng Anh.
 */
export const SUBJECT_SUGGESTIONS = [
  "Guitar",
  "Piano",
  "Violin",
  "Saxophone",
  "Thanh nhạc",
  "Toán",
  "Tiếng Việt",
  "Tiếng Anh",
  "Quảng cáo",
  "Quay chụp dựng",
];

export const PACKAGE_OPTIONS = [20, 50, 100];

/** Lớp tạo trong vòng bấy nhiêu ngày thì còn được coi là "mới", dùng để nhắc thu học phí. */
export const NEW_CLASS_DAYS = 30;

/** Flat rate paid to the teacher for a trial ("buổi thử") session, regardless of their normal per-session rate. */
export const TRIAL_SESSION_RATE = 50000;

/**
 * Bảng lương theo thời lượng buổi dạy (bảng của trung tâm): đơn giá của giáo
 * viên là mức 60 phút; lớp 45 / 30 phút tra theo bảng này.
 */
export const DURATION_PAY_TABLE: { 60: number; 45: number; 30: number }[] = [
  { 60: 125000, 45: 100000, 30: 75000 },
  { 60: 150000, 45: 115000, 30: 85000 },
  { 60: 200000, 45: 150000, 30: 100000 },
];

/**
 * Lương một buổi theo thời lượng lớp. `rate60` = đơn giá 60 phút của giáo viên.
 *  - 60 phút (55–75): đúng đơn giá.
 *  - 45 / 30 phút: tra bảng; mức 60 phút không có trong bảng thì lấy theo tỉ lệ
 *    của dòng gần nhất, làm tròn tới 5.000đ.
 *  - Dài hơn 75 phút (VD 90, 120): tính theo tỉ lệ phút so với 60.
 */
export function payForDuration(rate60: number, minutes: number | null | undefined): number {
  if (!rate60) return 0;
  const m = minutes || 60;
  if (m > 75) return Math.round((rate60 * m) / 60 / 5000) * 5000;
  if (m >= 55) return rate60;
  const slot: 45 | 30 = m >= 38 ? 45 : 30;
  const exact = DURATION_PAY_TABLE.find((r) => r[60] === rate60);
  if (exact) return exact[slot];
  const nearest = DURATION_PAY_TABLE.reduce((a, b) => (Math.abs(b[60] - rate60) < Math.abs(a[60] - rate60) ? b : a));
  return Math.round((rate60 * nearest[slot]) / nearest[60] / 5000) * 5000;
}

/** "125.000đ (60') · 100.000đ (45') · 75.000đ (30')" — hiện cho quản lý / giáo viên xem. */
export function durationPayLabel(rate60: number): string {
  if (!rate60) return "";
  const f = (n: number) => `${n.toLocaleString("vi-VN")}đ`;
  return `${f(rate60)} (60') · ${f(payForDuration(rate60, 45))} (45') · ${f(payForDuration(rate60, 30))} (30')`;
}

export const LANGUAGE_LABELS: Record<ClassLanguage, string> = {
  vi: "Tiếng Việt",
  en: "Tiếng Anh",
};

export const SOURCE_LABELS: Record<ClassSource, string> = {
  center: "Trung tâm giao",
  self: "GV tự tìm học viên",
};

export const SCHEDULE_TYPE_LABELS: Record<ClassScheduleType, string> = {
  fixed: "Cố định hàng tuần",
  flexible: "Linh động (hẹn từng buổi)",
};

/**
 * Trạng thái nghiệp vụ của lớp theo đúng bảng màu trung tâm đang dùng tay.
 * Chi tiết hơn `status` rất nhiều vì phần lớn nói về chuyện học phí.
 *
 * `status` (Đang học / Tạm dừng / Đã kết thúc) vẫn giữ nguyên và là thứ duy
 * nhất chi phối lịch dạy, điểm danh, lương — mỗi stage chỉ khai nó thuộc nhóm
 * nào rồi hệ thống tự đặt `status` theo. Nhờ vậy sau này thêm/đổi tên một
 * trạng thái nghiệp vụ không bao giờ làm hỏng phần tính tiết hay chấm công.
 */
export type ClassStage =
  | "trial"
  | "trial_awaiting_fee"
  | "dropped"
  | "new_course_paid"
  | "studying_unpaid"
  | "studying_partial"
  | "studying"
  | "done"
  | "paused"
  | "paused_partial"
  | "new_course_announced"
  | "new_course_awaiting"
  | "study_later"
  | "not_studying";

export interface ClassStageInfo {
  value: ClassStage;
  label: string;
  /** Lớp này có đang chạy lịch không — nguồn để suy ra `status`. */
  status: ClassStatus;
  /** Lớp đang nghỉ tạm, cần khai ngày quay lại. */
  paused: boolean;
  /** Màu nền/chữ đúng như bảng màu trung tâm đang dùng. */
  className: string;
}

export const CLASS_STAGES: ClassStageInfo[] = [
  { value: "trial", label: "Học thử", status: "active", paused: false, className: "bg-[#0f9b8e] text-white" },
  { value: "trial_awaiting_fee", label: "Đã học thử, chờ đóng HP", status: "active", paused: false, className: "bg-[#7ec8e3] text-ink-900" },
  { value: "dropped", label: "Rớt lớp", status: "ended", paused: false, className: "bg-[#e81123] text-white font-bold" },
  { value: "new_course_paid", label: "Đã đóng HP khóa mới", status: "active", paused: false, className: "bg-[#7bc043] text-ink-900" },
  { value: "studying_unpaid", label: "Đang học, chưa đóng HP", status: "active", paused: false, className: "bg-[#ffe600] text-ink-900" },
  { value: "studying_partial", label: "Đang học, chưa hoàn thành HP", status: "active", paused: false, className: "bg-[#ff9a2e] text-ink-900" },
  { value: "studying", label: "Đang học", status: "active", paused: false, className: "bg-white text-ink-900 border border-navy-200" },
  { value: "done", label: "DONE", status: "ended", paused: false, className: "bg-white text-[#e81123] font-bold border border-navy-200" },
  { value: "paused", label: "Tạm OFF", status: "paused", paused: true, className: "bg-[#9a9a9a] text-white italic" },
  { value: "paused_partial", label: "Tạm OFF – Chưa hoàn thành HP", status: "paused", paused: true, className: "bg-[#9a9a9a] text-white italic" },
  { value: "new_course_announced", label: "Báo HP khóa mới", status: "active", paused: false, className: "bg-[#5bc8f5] text-ink-900" },
  { value: "new_course_awaiting", label: "Chờ đóng HP (khóa mới)", status: "active", paused: false, className: "bg-[#dda0dd] text-ink-900" },
  { value: "study_later", label: "Hẹn học sau", status: "paused", paused: true, className: "bg-[#111111] text-white" },
  { value: "not_studying", label: "Không học", status: "ended", paused: false, className: "bg-[#111111] text-white" },
];

const STAGE_BY_VALUE = new Map(CLASS_STAGES.map((s) => [s.value, s]));

/** Thông tin của một stage; giá trị lạ (dữ liệu cũ) thì coi như "Đang học". */
export function classStage(value: string): ClassStageInfo {
  return STAGE_BY_VALUE.get(value as ClassStage) ?? STAGE_BY_VALUE.get("studying")!;
}

/** `status` suy ra từ stage — chỉ dùng ở chỗ ghi dữ liệu, không đoán lại khi đọc. */
export function statusForStage(value: string): ClassStatus {
  return classStage(value).status;
}

/** Stage mặc định khi chưa khai, suy ngược từ status cũ. */
export function defaultStageForStatus(status: ClassStatus): ClassStage {
  if (status === "paused") return "paused";
  if (status === "ended") return "done";
  return "studying";
}

/**
 * Trạng thái giáo viên tự chọn được (Cập nhật lớp, Học viên): Đang học, Tạm OFF,
 * Hẹn học sau, DONE, Rớt lớp. Các trạng thái học phí, "Tạm OFF – Chưa hoàn
 * thành HP" và "Không học" do trung tâm đặt.
 */
export const TEACHER_STAGES: string[] = ["studying", "paused", "study_later", "done", "dropped"];

/** Báo trước bấy nhiêu ngày khi lớp Tạm OFF sắp tới hạn quay lại. */
export const PAUSE_RETURN_WARNING_DAYS = 7;

export const CLASS_STATUS_LABELS: Record<ClassStatus, string> = {
  active: "Đang học",
  paused: "Tạm dừng",
  ended: "Đã kết thúc",
};

/** Human-readable weekly slot, or "Linh động" for a class with no fixed day/time. */
export function formatClassSchedule(
  cls: Pick<ClassRow, "schedule_type" | "day_of_week" | "start_time" | "duration_minutes"> &
    Partial<Pick<ClassRow, "start_date">>
): string {
  if (cls.schedule_type === "flexible") return "Linh động";
  const base = `${DAY_LABELS[cls.day_of_week]} ${formatTimeRange(cls.start_time, cls.duration_minutes)}`;
  // Lịch chưa tới ngày bắt đầu thì ghi rõ, kẻo tưởng tuần này đã có buổi.
  if (cls.start_date && cls.start_date > todayISO()) {
    return `${base} · từ ${cls.start_date.slice(8, 10)}/${cls.start_date.slice(5, 7)}`;
  }
  return base;
}

/**
 * Nhãn người đóng tiền: tên khách hàng (phụ huynh) đứng trước vì họ mới là
 * người thanh toán, tên học viên theo sau để phân biệt khi một khách hàng
 * đăng ký cho hai bé. Lớp chưa khai khách hàng thì chỉ còn tên học viên.
 */
/**
 * Tên nhóm Facebook / Messenger của lớp, theo cú pháp trung tâm:
 * "MR/MS Tên phụ huynh - Môn - Tên giáo viên". Hàm này trả phần sau MR/MS;
 * MR hay MS do người đặt hẹn chọn lúc sao chép (GroupNameCopy), vì hệ thống
 * không lưu giới tính phụ huynh. Chưa khai phụ huynh thì dùng tên học viên;
 * chưa xếp giáo viên thì ghi rõ.
 */
export function facebookGroupName(c: {
  subject: string;
  guardian_name?: string | null;
  student_name: string;
  teacher_name?: string | null;
}): string {
  const customer = c.guardian_name?.trim() || c.student_name.trim();
  const teacher = c.teacher_name?.trim() || "(chưa xếp GV)";
  return `${customer} - ${c.subject} - ${teacher}`;
}

export function formatPayerLabel(cls: Pick<ClassRow, "student_name" | "guardian_name">): string {
  return cls.guardian_name ? `${cls.guardian_name} · ${cls.student_name}` : cls.student_name;
}

export function parseLanguages(csv: string): ClassLanguage[] {
  return csv
    .split(",")
    .map((s) => s.trim())
    .filter((s): s is ClassLanguage => s === "vi" || s === "en");
}

/**
 * Đưa tên môn về đúng cách viết chuẩn trong SUBJECT_SUGGESTIONS.
 *
 * Ô nhập môn là ô gõ tự do (có gợi ý nhưng không bắt buộc chọn), nên "piano",
 * "PIANO ", "Ghi ta" đều lọt vào database thành những môn khác nhau. Mà việc
 * ghép giáo viên với lớp lại so khớp chuỗi, nên chỉ lệch một chữ hoa là cả
 * trung tâm thành "chưa dạy môn này".
 *
 * Lưu ý: chỉ sửa được sai khác về hoa/thường, dấu và khoảng trắng. Gõ sai
 * hẳn chính tả ("pinao") thì vẫn lọt — chỗ đó cần lời cảnh báo ở trang Giao
 * lớp lo tiếp.
 */
/**
 * Bản nhìn của giáo viên: thay tên học viên bằng tên giáo viên tự đặt (nếu có).
 * Chỉ dùng ở trang giáo viên — trung tâm luôn thấy tên thật.
 */
export function teacherSees<T extends { student_name: string; teacher_label?: string | null }>(row: T): T {
  return row.teacher_label ? { ...row, student_name: row.teacher_label } : row;
}

export function canonicalSubject(raw: string): string {
  const trimmed = raw.trim().replace(/\s+/g, " ");
  if (!trimmed) return trimmed;
  const folded = foldVietnamese(trimmed);
  return SUBJECT_SUGGESTIONS.find((s) => foldVietnamese(s) === folded) ?? trimmed;
}

export function parseSubjects(csv: string): string[] {
  return csv
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export const ATTENDANCE_STATUS_LABELS: Record<AttendanceStatus, string> = {
  completed: "Đã dạy",
  teacher_absent: "GV vắng",
  student_absent: "HS vắng",
  rescheduled: "Dời lịch",
};

/** Any status but "completed" can carry an agreed makeup date/time (a miss still needs one). */
export function hasRescheduleInfo(status: AttendanceStatus): boolean {
  return status !== "completed";
}

/** Ghi chú phần thưởng vòng quay đi theo đăng ký học thử sang lớp. */
export function wheelPrizeNote(req: Pick<TrialRequestRow, "trial_sessions" | "wheel_prize">): string | null {
  // Luật cũ: khách quay trước khi gửi form, thưởng là buổi học thử.
  if (req.trial_sessions > 1) return `🎁 Trúng ${req.trial_sessions} buổi học thử`;
  if (req.wheel_prize) return `🎁 Quay trúng +${req.wheel_prize} buổi tặng khi đăng ký khóa`;
  return null;
}

/**
 * Ngày lịch tuần của lớp bắt đầu chạy: ngày đã xếp cụ thể, không thì ngày tạo
 * lớp. Trước ngày này không có buổi nào — không nhắc, không tính quên điểm danh.
 */
export function scheduleStart(c: { start_date?: string | null; created_at: string }): string {
  return c.start_date || c.created_at.slice(0, 10);
}

/**
 * Một người khách: theo tài khoản học viên nếu có, không thì theo tên (bỏ dấu,
 * chữ thường). Khách học 2 buổi/tuần là 2 dòng lớp — khoá này gộp chúng lại.
 */
/**
 * Trung tâm quản lý khách theo TÊN PHỤ HUYNH: tên hiện trước là phụ huynh,
 * lớp không ghi phụ huynh (học viên tự học) thì lấy tên học viên.
 */
export function parentName(c: { guardian_name?: string | null; student_name: string }): string {
  return (c.guardian_name || "").trim() || c.student_name;
}

/**
 * Khoá nhận ra cùng một phụ huynh (nhiều bé / nhiều lớp): số điện thoại khách
 * (9 số cuối) và tên phụ huynh. Hai lớp trùng một khoá là cùng nhà.
 */
export function parentKeys(c: { student_phone?: string | null; guardian_name?: string | null }): string[] {
  const d = (c.student_phone || "").replace(/\D/g, "");
  const g = (c.guardian_name || "").trim();
  return [d.length >= 8 ? `p${d.slice(-9)}` : "", g ? `g${foldVietnamese(g.toLowerCase())}` : ""].filter(Boolean);
}

/** Tên học viên ghi phụ dưới tên phụ huynh — null khi học viên chính là khách. */
export function childName(c: { guardian_name?: string | null; student_name: string }): string | null {
  const g = (c.guardian_name || "").trim();
  return g && foldVietnamese(g) !== foldVietnamese(c.student_name.trim()) ? c.student_name : null;
}

export function personKey(c: { student_user_id?: number | null; student_name: string }): string {
  return c.student_user_id ? `u${c.student_user_id}` : `n${foldVietnamese(c.student_name.trim())}`;
}

/**
 * Khoá "một khách": cùng gói học, hoặc (chưa có gói) cùng bé + cùng phụ huynh
 * + cùng môn. Mọi trang gom buổi theo khách dùng chung khoá này để khớp nhau.
 */
export function customerGroupKey(c: {
  package_id?: number | null;
  student_user_id?: number | null;
  student_name: string;
  guardian_name?: string | null;
  subject: string;
}): string {
  return c.package_id
    ? `p${c.package_id}`
    : `${personKey(c)}|${foldVietnamese((c.guardian_name ?? "").trim().toLowerCase())}|${c.subject}`;
}

/**
 * Khoá "một phụ huynh" (người đóng tiền): tên phụ huynh, không có thì số điện
 * thoại, không có nữa thì chính khách đó. Một phụ huynh nhiều bé gom một khối.
 */
export function familyKey(c: {
  package_id?: number | null;
  student_user_id?: number | null;
  student_name: string;
  guardian_name?: string | null;
  student_phone?: string | null;
  subject: string;
}): string {
  const g = (c.guardian_name ?? "").trim();
  if (g && g !== c.student_name.trim()) return `g${foldVietnamese(g.toLowerCase())}`;
  const phone = (c.student_phone || "").replace(/\D/g, "");
  return phone.length >= 8 ? `p${phone.slice(-9)}` : customerGroupKey(c);
}

/**
 * Nhóm để đếm "buổi thứ mấy": lớp theo gói đếm theo gói; lớp không theo gói
 * đếm chung theo người khách, để khách học nhiều lịch trong tuần vẫn đếm liền.
 */
export function sessionPoolKey(c: {
  package_id: number | null;
  student_user_id?: number | null;
  student_name: string;
}): string {
  return c.package_id ? `p${c.package_id}` : personKey(c);
}

/** "T3 29/09" — ngày ngắn kèm thứ, dễ đọc trên điện thoại hơn 2026-09-29. */
export function shortDayLabel(iso: string): string {
  return `${DAY_LABELS[new Date(`${iso}T00:00:00`).getDay()]} ${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}

/**
 * Buổi được tính công cho giáo viên: đã dạy, hoặc học viên vắng KHÔNG báo
 * trước (giáo viên vẫn giữ giờ chờ, khách vẫn bị trừ tiết — nên giáo viên
 * cũng được tính công buổi đó). Vắng có báo trước / dời lịch / giáo viên báo
 * bận thì không.
 */
export function isPaidSession(a: { status: string; counts_as_used?: number | null }): boolean {
  return a.status === "completed" || (a.status === "student_absent" && !!a.counts_as_used);
}

/** Cùng quy tắc với isPaidSession, viết cho câu SQL có bảng attendance đặt bí danh `a`. */
export const PAID_SESSION_SQL = "(a.status = 'completed' OR (a.status = 'student_absent' AND a.counts_as_used = 1))";
