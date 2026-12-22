import Database from "better-sqlite3";
import path from "path";
import fs from "fs";
import bcrypt from "bcryptjs";
import { parseClipUrl } from "./clip-url";
import crypto from "crypto";
import { DAY_ORDER, TIME_SLOTS } from "./types";
import { addMinutesToTime } from "./format";

export const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), "data");
if (!fs.existsSync(/* turbopackIgnore: true */ DATA_DIR)) {
  fs.mkdirSync(/* turbopackIgnore: true */ DATA_DIR, { recursive: true });
}
const DB_PATH = path.join(DATA_DIR, "musicnote.db");

declare global {
  var __musicnoteDb: Database.Database | undefined;
}

function createConnection() {
  const db = new Database(DB_PATH);
  // Set busy_timeout FIRST: several worker processes can import this module
  // concurrently against the same file (e.g. during `next build`), and even
  // the journal_mode/foreign_keys pragmas below can need a brief write lock
  // (e.g. while another worker is mid-migration). Waiting for that lock
  // instead of failing immediately requires busy_timeout to already be set
  // before any other statement runs on this connection.
  db.pragma("busy_timeout = 5000");
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  return db;
}

export const db = global.__musicnoteDb ?? createConnection();
if (process.env.NODE_ENV !== "production") global.__musicnoteDb = db;

function migrate() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin','manager','coordinator','teacher','student')),
      phone TEXT,
      pay_per_session INTEGER,
      languages TEXT NOT NULL DEFAULT 'vi',
      subjects TEXT NOT NULL DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS packages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      total_sessions INTEGER NOT NULL,
      started_at TEXT NOT NULL,
      -- A manually-entered baseline for "sessions used" (e.g. backfilling an
      -- old class that already had N sessions before it was entered into the
      -- system). From the moment it's set, the count becomes
      -- used_override + completed attendance recorded after
      -- used_override_set_at — so it keeps counting up automatically rather
      -- than freezing. NULL means use the plain computed count.
      used_override INTEGER,
      used_override_set_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS classes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_name TEXT NOT NULL,
      student_phone TEXT,
      guardian_name TEXT,
      facebook_url TEXT,
      student_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      level TEXT,
      subject TEXT NOT NULL DEFAULT 'Guitar',
      schedule_type TEXT NOT NULL DEFAULT 'fixed' CHECK(schedule_type IN ('fixed','flexible')),
      language TEXT NOT NULL DEFAULT 'vi' CHECK(language IN ('vi','en')),
      source TEXT NOT NULL DEFAULT 'center' CHECK(source IN ('center','self')),
      package_total_sessions INTEGER,
      package_started_at TEXT,
      package_id INTEGER REFERENCES packages(id) ON DELETE SET NULL,
      day_of_week INTEGER NOT NULL,
      start_time TEXT NOT NULL,
      duration_minutes INTEGER NOT NULL DEFAULT 60,
      teacher_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused','ended')),
      notes TEXT,
      -- Set when this class is created (or later assigned a teacher) through
      -- the normal admin "giao lớp mới" flow — marks that its very next
      -- recorded attendance should count as the trial session. Left off for
      -- a teacher's own self-added classes, since those are often old
      -- classes being backfilled rather than genuinely new assignments.
      trial_pending INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Each row is a half-hour block the teacher has marked BUSY (personal,
    -- not already covered by a class) — the grid defaults every other slot
    -- to free, so teachers only need to mark exceptions.
    CREATE TABLE IF NOT EXISTS availability (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      day_of_week INTEGER NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      UNIQUE(teacher_id, day_of_week, start_time)
    );

    CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      teacher_id INTEGER NOT NULL REFERENCES users(id),
      session_date TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('completed','teacher_absent','student_absent','rescheduled')),
      check_in_time TEXT,
      check_out_time TEXT,
      fb_checkin_confirmed INTEGER NOT NULL DEFAULT 0,
      lesson_content TEXT,
      is_trial INTEGER NOT NULL DEFAULT 0,
      note TEXT,
      rescheduled_to_date TEXT,
      rescheduled_to_time TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(class_id, session_date)
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      class_id INTEGER REFERENCES classes(id) ON DELETE SET NULL,
      amount INTEGER NOT NULL,
      paid_at TEXT NOT NULL,
      note TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL DEFAULT 'Quảng cáo (Ads)',
      amount INTEGER NOT NULL,
      expense_date TEXT NOT NULL,
      note TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    /*
     * Tiền cộng thêm hoặc trừ bớt ngoài công dạy: thưởng, tip khách gửi, phụ
     * cấp, hay trừ vì lý do riêng. Ghi số âm là trừ. Không nhét vào bảng
     * expenses vì khoản này thuộc về một giáo viên cụ thể và phải hiện đúng
     * trên dòng lương của người đó.
     */
    CREATE TABLE IF NOT EXISTS payroll_adjustments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      amount INTEGER NOT NULL,
      reason TEXT,
      adjustment_date TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_payroll_adjustments_date
      ON payroll_adjustments(adjustment_date);

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      message TEXT NOT NULL,
      class_id INTEGER REFERENCES classes(id) ON DELETE SET NULL,
      read_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    /*
     * Khách chấm 1–5 sao cho một buổi học đã diễn ra.
     *
     * Gắn theo BUỔI (lớp + ngày) chứ không theo giáo viên, để biết chính xác
     * buổi nào bị chấm thấp mà xem lại; điểm của giáo viên là trung bình các
     * buổi họ dạy. Lưu luôn teacher_id lúc chấm, vì lớp có thể đổi giáo viên
     * sau này mà điểm cũ phải thuộc về người đã dạy buổi đó.
     */
    CREATE TABLE IF NOT EXISTS session_ratings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      teacher_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      session_date TEXT NOT NULL,
      stars INTEGER NOT NULL CHECK(stars BETWEEN 1 AND 5),
      comment TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(class_id, session_date)
    );

    CREATE INDEX IF NOT EXISTS idx_session_ratings_teacher
      ON session_ratings(teacher_id, created_at);

    /*
     * Nhật ký thao tác: ai sửa điểm danh, ai thu tiền, ai xoá lớp.
     *
     * Trung tâm có nhiều người cùng dùng một hệ thống, nên khi sổ sách lệch
     * thì cần biết ai đã đổi gì lúc nào — không có dòng này thì chỉ còn cách
     * đoán. Chỉ ghi câu tóm tắt đã dựng sẵn bằng tiếng Việt, không ghi dữ
     * liệu cũ/mới, đủ để lần ra mà không phình cơ sở dữ liệu.
     */
    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      user_name TEXT NOT NULL,
      role TEXT NOT NULL,
      area TEXT NOT NULL,
      summary TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_audit_log_created ON audit_log(created_at DESC, id DESC);

    CREATE TABLE IF NOT EXISTS trial_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      contact TEXT,
      subject TEXT NOT NULL,
      language TEXT NOT NULL DEFAULT 'vi',
      note TEXT,
      status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new','contacted','done','cancelled')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Cấu hình chung của trung tâm dạng khoá-giá trị (link Facebook, số Zalo,
    -- hạn báo hủy...). Dùng bảng thay vì hằng số trong code để chủ trung tâm
    -- tự sửa được trong phần Cài đặt, không cần deploy lại.
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Học viên xin dời một buổi cụ thể sang giờ khác. Giờ đề xuất chỉ được
    -- chọn trong những khung giáo viên đang rảnh, nhưng vẫn phải chờ giáo
    -- viên/trung tâm duyệt mới thành lịch thật (ghi vào attendance).
    CREATE TABLE IF NOT EXISTS reschedule_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      requested_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      session_date TEXT NOT NULL,
      to_date TEXT NOT NULL,
      to_time TEXT NOT NULL,
      reason TEXT,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','declined','cancelled')),
      response_note TEXT,
      responded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      responded_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Học viên bấm "Xác nhận tham gia" cho một buổi sắp tới. Chỉ là lời báo
    -- trước cho giáo viên, không phải điểm danh — điểm danh vẫn do giáo viên
    -- ghi sau buổi học như cũ.
    CREATE TABLE IF NOT EXISTS session_confirmations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      session_date TEXT NOT NULL,
      confirmed_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(class_id, session_date)
    );

    -- Thưởng giáo vụ: mỗi dòng là một khoản đã ghi nhận, sinh tự động khi có
    -- buổi học thử dạy xong hoặc khi khách đóng tiền lần đầu.
    --
    -- Ghi thành dòng riêng chứ không tính lại từ đầu mỗi lần xem báo cáo: mức
    -- thưởng sửa được trong Cài đặt, mà sửa mức mới thì không được làm đổi số
    -- tiền của những khoản đã chốt tháng trước. Lưu số tiền tại thời điểm ghi
    -- nhận là cách duy nhất giữ đúng lịch sử.
    --
    -- UNIQUE(ref_type, ref_id) là khoá chống trùng: một buổi học thử chỉ thưởng
    -- một lần dù giáo viên sửa điểm danh bao nhiêu lần, một khách chỉ thưởng
    -- một lần dù đóng tiền làm nhiều đợt.
    CREATE TABLE IF NOT EXISTS staff_bonuses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      staff_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK(kind IN ('trial','conversion','manual')),
      amount INTEGER NOT NULL,
      ref_type TEXT NOT NULL CHECK(ref_type IN ('attendance','package','class','manual')),
      ref_id INTEGER NOT NULL,
      note TEXT,
      /** Ngày ghi nhận, dùng để gom theo kỳ. */
      earned_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(ref_type, ref_id)
    );

    -- Khách tiềm năng: người đã nhắn tin hỏi han nhưng chưa đặt lịch học thử.
    --
    -- Khác bảng trial_requests ở chỗ đó là khách tự điền form trên web, còn bảng
    -- này là khách nhắn Facebook/Zalo do giáo vụ tự nhập vào. Phần lớn khách
    -- thật nằm ở nhóm sau, và trước giờ họ chỉ tồn tại trong hộp thư Facebook
    -- — nơi vài trăm cuộc trò chuyện đè lên nhau nên hẹn "hai tuần nữa gọi
    -- lại" là chắc chắn quên.
    --
    -- Cột next_follow_up là lý do chính bảng này tồn tại: có ngày hẹn thì hệ
    -- thống nhắc được, không có thì khách trôi mất.
    CREATE TABLE IF NOT EXISTS leads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT,
      facebook_url TEXT,
      subject TEXT,
      /** Khách đến từ đâu: quảng cáo, giới thiệu, tự tìm... */
      source TEXT,
      stage TEXT NOT NULL DEFAULT 'new'
        CHECK(stage IN ('new','talking','callback','trial_booked','won','lost')),
      /** Ngày hẹn liên hệ lại (YYYY-MM-DD). Trống nghĩa là chưa hẹn gì. */
      next_follow_up TEXT,
      note TEXT,
      /** Giáo vụ đang theo khách này — sau chuyển thành lớp thì gán tiếp. */
      coordinator_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      /** Lớp đã tạo khi khách chốt, để khỏi nhập lại từ đầu. */
      converted_class_id INTEGER REFERENCES classes(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    /*
     * Sổ những tin đã bắn qua Telegram, chỉ để KHỎI GỬI TRÙNG.
     *
     * Lịch nhắc do chính app chạy bằng bộ hẹn giờ trong tiến trình, nên mỗi
     * lần khởi động lại (deploy, VPS reboot) là bộ hẹn giờ chạy lại từ đầu.
     * Không có sổ này thì học viên nhận đúng một lời nhắc ba bốn lần trong
     * ngày deploy. dedup_key là duy nhất ở tầng cơ sở dữ liệu, nên dù hai
     * tiến trình cùng chạy thì vẫn chỉ một tin được gửi.
     */
    CREATE TABLE IF NOT EXISTS telegram_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      dedup_key TEXT NOT NULL UNIQUE,
      chat_id TEXT NOT NULL,
      sent_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_telegram_log_sent ON telegram_log(sent_at);

    -- Lịch hẹn từng buổi của lớp linh động (không có thứ/giờ cố định):
    -- giáo viên xếp trước theo tháng, mỗi dòng là một buổi dự kiến.
    CREATE TABLE IF NOT EXISTS planned_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      session_date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(class_id, session_date)
    );
    CREATE INDEX IF NOT EXISTS idx_planned_sessions_date ON planned_sessions(session_date);

    -- Giáo viên báo "hôm đó không có buổi học" cho một buổi bị nhắc quên điểm
    -- danh (khách chưa bắt đầu học, nghỉ hẳn hôm đó...). Không ghi gì vào sổ
    -- điểm danh — chỉ để khỏi nhắc nữa; trung tâm xem lại trong Nhật ký.
    -- Chấm công văn phòng: mỗi dòng là một lần nhân viên bấm chấm công, kèm
    -- ảnh chụp từ camera và vị trí GPS lúc bấm. Số giờ và số tiền chốt ngay
    -- lúc chấm (đổi mức lương sau này không làm đổi các lần đã chấm).
    CREATE TABLE IF NOT EXISTS office_checkins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id),
      work_date TEXT NOT NULL,
      checked_at TEXT NOT NULL DEFAULT (datetime('now')),
      lat REAL,
      lng REAL,
      accuracy_m REAL,
      distance_m REAL,
      photo TEXT,
      hours REAL NOT NULL,
      amount INTEGER NOT NULL,
      voided INTEGER NOT NULL DEFAULT 0,
      void_reason TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_office_checkins_user_date ON office_checkins(user_id, work_date);

    -- Cuộc trò chuyện của khách với AI tư vấn trên trang chủ: lưu nguyên văn để
    -- giáo vụ đọc lại trước khi gọi khách, và nối với đăng ký học thử AI đã ghi.
    CREATE TABLE IF NOT EXISTS ai_chats (
      id TEXT PRIMARY KEY,
      transcript TEXT NOT NULL DEFAULT '[]',
      user_turns INTEGER NOT NULL DEFAULT 0,
      trial_request_id INTEGER REFERENCES trial_requests(id) ON DELETE SET NULL,
      ip TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_ai_chats_updated ON ai_chats(updated_at);

    -- Nhật ký chăm sóc khách của người đặt hẹn: hỏi thăm sau mỗi 5–10 buổi,
    -- nhắc gia hạn khi gói sắp hết. session_no = khách đã học bao nhiêu buổi
    -- lúc ghi, để biết lần hỏi thăm tới đến hạn chưa.
    CREATE TABLE IF NOT EXISTS care_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      staff_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      kind TEXT NOT NULL,
      result TEXT,
      note TEXT,
      session_no INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_care_logs_class ON care_logs(class_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_care_logs_staff ON care_logs(staff_id, created_at);

    -- Giáo viên đối chiếu công tháng: xác nhận đúng, hoặc báo sai kèm ghi chú.
    -- Mỗi lần bấm là một dòng; dòng mới nhất của (giáo viên, tháng) là kết quả.
    CREATE TABLE IF NOT EXISTS payroll_confirmations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      period TEXT NOT NULL,
      status TEXT NOT NULL,
      note TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_payroll_conf ON payroll_confirmations(teacher_id, period, created_at);

    -- Báo cáo tuần giáo vụ tự điền: tình hình từng khách chưa chốt + kết quả,
    -- khó khăn, kế hoạch. Mỗi người mỗi tuần một bản (sửa lại thì ghi đè).
    CREATE TABLE IF NOT EXISTS weekly_submissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      staff_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      week_start TEXT NOT NULL,
      summary TEXT,
      problems TEXT,
      plan TEXT,
      items TEXT NOT NULL DEFAULT '[]',
      submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (staff_id, week_start)
    );

    CREATE TABLE IF NOT EXISTS missed_dismissals (
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      session_date TEXT NOT NULL,
      teacher_id INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (class_id, session_date)
    );

    -- Clip học viên hiện ở trang chủ. Chỉ lưu link (YouTube/TikTok/Facebook),
    -- không lưu file video: máy chủ nhỏ, và clip đăng lên kênh còn kéo thêm
    -- lượt xem cho kênh của trung tâm.
    CREATE TABLE IF NOT EXISTS clips (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      url TEXT NOT NULL,
      platform TEXT NOT NULL,
      video_id TEXT NOT NULL,
      vertical INTEGER NOT NULL DEFAULT 0,
      title TEXT,
      subject TEXT,
      is_public INTEGER NOT NULL DEFAULT 0,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_classes_teacher ON classes(teacher_id);
    CREATE INDEX IF NOT EXISTS idx_classes_student_user ON classes(student_user_id);
    CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, read_at);
    CREATE INDEX IF NOT EXISTS idx_trial_requests_status ON trial_requests(status, created_at);
    CREATE INDEX IF NOT EXISTS idx_attendance_teacher_date ON attendance(teacher_id, session_date);
    CREATE INDEX IF NOT EXISTS idx_attendance_class_date ON attendance(class_id, session_date);
    CREATE INDEX IF NOT EXISTS idx_availability_teacher ON availability(teacher_id);
    CREATE INDEX IF NOT EXISTS idx_payments_paid_at ON payments(paid_at);
    CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(expense_date);
    CREATE INDEX IF NOT EXISTS idx_reschedule_status ON reschedule_requests(status, created_at);
    CREATE INDEX IF NOT EXISTS idx_reschedule_class ON reschedule_requests(class_id, session_date);
    CREATE INDEX IF NOT EXISTS idx_confirmations_date ON session_confirmations(session_date);
    CREATE INDEX IF NOT EXISTS idx_staff_bonuses_staff ON staff_bonuses(staff_id, earned_at);
    CREATE INDEX IF NOT EXISTS idx_staff_bonuses_date ON staff_bonuses(earned_at);
    CREATE INDEX IF NOT EXISTS idx_leads_followup ON leads(next_follow_up, stage);
    CREATE INDEX IF NOT EXISTS idx_leads_stage ON leads(stage, updated_at);
  `);

  // CREATE TABLE IF NOT EXISTS above only helps on a brand-new database file;
  // a database created before these columns existed needs them added
  // explicitly, or older deployments crash on the first query that touches
  // one of them.
  ensureColumn("classes", "guardian_name", "TEXT");
  ensureColumn("classes", "facebook_url", "TEXT");
  ensureColumn("classes", "subject", "TEXT NOT NULL DEFAULT 'Guitar'");
  ensureColumn("classes", "schedule_type", "TEXT NOT NULL DEFAULT 'fixed'");
  ensureColumn("classes", "language", "TEXT NOT NULL DEFAULT 'vi'");
  ensureColumn("classes", "source", "TEXT NOT NULL DEFAULT 'center'");
  ensureColumn("classes", "student_user_id", "INTEGER REFERENCES users(id) ON DELETE SET NULL");
  ensureColumn("classes", "package_total_sessions", "INTEGER");
  ensureColumn("classes", "package_started_at", "TEXT");
  ensureColumn("classes", "package_id", "INTEGER REFERENCES packages(id) ON DELETE SET NULL");
  ensureColumn("packages", "used_override", "INTEGER");
  ensureColumn("packages", "used_override_set_at", "TEXT");
  ensureColumn("users", "languages", "TEXT NOT NULL DEFAULT 'vi'");
  ensureColumn("users", "subjects", "TEXT NOT NULL DEFAULT ''");
  // Hồ sơ khách tự điền: trung tâm nhập lớp từ Excel nên nhiều ô bỏ trống,
  // để khách tự bổ sung nhanh hơn là giáo vụ đi hỏi từng người.
  ensureColumn("users", "facebook_url", "TEXT");
  ensureColumn("users", "address", "TEXT");
  ensureColumn("users", "note", "TEXT");
  ensureColumn("attendance", "lesson_content", "TEXT");
  ensureColumn("attendance", "is_trial", "INTEGER NOT NULL DEFAULT 0");
  // Giáo vụ phụ trách khách của lớp này — gốc để biết khoản thưởng thuộc về ai.
  ensureColumn("classes", "coordinator_id", "INTEGER REFERENCES users(id) ON DELETE SET NULL");
  // Ai bấm ghi khoản thu; dùng làm phương án dự phòng khi lớp chưa gán giáo vụ.
  ensureColumn("payments", "recorded_by", "INTEGER REFERENCES users(id) ON DELETE SET NULL");
  // Ảnh bill chuyển khoản / biên nhận của khoản thu (tên tệp trong DATA_DIR/bills).
  ensureColumn("payments", "bill_photo", "TEXT");
  // Chủ trung tâm đã đối chiếu khoản thu với sao kê ngân hàng chưa (giờ UTC) và ai đối chiếu.
  ensureColumn("payments", "verified_at", "TEXT");
  ensureColumn("payments", "verified_by", "INTEGER REFERENCES users(id) ON DELETE SET NULL");
  ensureColumn("attendance", "rescheduled_to_date", "TEXT");
  ensureColumn("attendance", "rescheduled_to_time", "TEXT");
  ensureColumn("classes", "trial_pending", "INTEGER NOT NULL DEFAULT 0");
  // Mã ngẫu nhiên trong link chấm sao gửi cho khách qua Zalo — khách không có
  // tài khoản vẫn chấm được, mà người ngoài không đoán ra link của buổi khác.
  ensureColumn("attendance", "rating_token", "TEXT");
  ensureColumn("attendance", "counts_as_used", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn("attendance", "late_checkin", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn("classes", "stage", "TEXT NOT NULL DEFAULT 'studying'");
  ensureColumn("classes", "paused_until", "TEXT");
  ensureColumn("classes", "code", "TEXT");
  // Link phòng học online (Google Meet / Zoom / Zalo) dùng chung cho mọi buổi
  // của lớp — trung tâm dạy 1 kèm 1 nên mỗi lớp một phòng cố định là đủ.
  ensureColumn("classes", "meeting_url", "TEXT");
  // Tên giáo viên tự đặt cho học viên để dễ nhìn lịch — chỉ giáo viên đó thấy,
  // trung tâm vẫn quản lý bằng student_name.
  ensureColumn("classes", "teacher_label", "TEXT");
  // Ngày buổi đầu tiên của lịch tuần (VD xếp học thử đúng thứ 2 ngày 13/10 dù
  // hôm nay mới thứ 5). NULL thì lịch chạy từ ngày tạo lớp như trước.
  ensureColumn("classes", "start_date", "TEXT");
  // Mốc "đã học tới buổi mấy" cho lớp KHÔNG theo gói (lớp có gói dùng mốc
  // của gói). Giáo viên điền "Buổi thứ mấy" lúc điểm danh là đặt mốc này, các
  // buổi sau tự đếm tiếp.
  ensureColumn("classes", "used_override", "INTEGER");
  // Link nhóm Messenger của lớp — nơi giáo viên đăng bản sao điểm danh.
  ensureColumn("classes", "messenger_url", "TEXT");
  ensureColumn("classes", "used_override_set_at", "TEXT");
  // Index phải tạo SAU ensureColumn: `code` là cột thêm sau, database mới toanh
  // chưa có nó lúc chạy khối CREATE TABLE ở trên.
  db.exec("CREATE INDEX IF NOT EXISTS idx_classes_code ON classes(code)");
  backfillClassCodes();
  // Telegram của từng người dùng. chat_id là "hộp thư" mà bot nhắn tới; nó do
  // Telegram cấp khi người dùng bấm Bắt đầu, không phải thứ tự khai được.
  // link_code là mã một lần người dùng gửi cho bot để bot biết đây là ai.
  ensureColumn("users", "telegram_chat_id", "TEXT");
  // Nhân viên đặt hẹn được chủ trung tâm / quản lý cho thêm quyền xem + sửa lớp
  // học (không xoá lớp, không ghi học phí, không đổi người nhận thưởng).
  ensureColumn("users", "can_edit_classes", "INTEGER NOT NULL DEFAULT 0");
  // Khách đến từ kênh nào (danh sách nguồn khách ở trang Khách tiềm năng) +
  // ghi rõ thêm — nhân viên đặt hẹn bắt buộc điền lúc tạo lớp.
  // Lương chấm công văn phòng của từng người: tiền mỗi giờ, số giờ tính cho
  // một lần chấm công. NULL = theo mặc định của vai trò (xem office-checkin.ts).
  ensureColumn("users", "office_hourly_rate", "INTEGER");
  ensureColumn("users", "office_hours_per_checkin", "REAL");
  // Lương một ca chấm công (đồng) — chủ trung tâm gõ thẳng theo ca.
  ensureColumn("users", "office_shift_pay", "INTEGER");
  ensureColumn("classes", "customer_channel", "TEXT");
  ensureColumn("classes", "customer_channel_note", "TEXT");
  // Khách ở nước nào — nhiều khách Việt kiều học online, lệch múi giờ và đóng USD.
  ensureColumn("classes", "country", "TEXT");
  // Hộp thư với bot riêng của quản lý / giáo vụ (TELEGRAM_STAFF_BOT_TOKEN).
  ensureColumn("users", "telegram_staff_chat_id", "TEXT");
  ensureColumn("users", "telegram_link_code", "TEXT");
  // Số buổi học thử khách được nhận. Mặc định 1 như mức thường; khách quay
  // vòng may mắn ở trang chủ thì ghi số trúng được, để giáo vụ biết mà xếp đủ.
  ensureColumn("trial_requests", "trial_sessions", "INTEGER NOT NULL DEFAULT 1");
  // Số buổi quay trúng ở vòng quay may mắn; NULL là khách chưa quay. Khách
  // phải gửi đăng ký trước rồi mới được quay, nên kết quả gắn thẳng vào đây.
  ensureColumn("trial_requests", "wheel_prize", "INTEGER");
  // Email khách tự điền khi đăng ký học thử — để gửi xác nhận và link học.
  ensureColumn("trial_requests", "email", "TEXT");
  // Khách đang ở nước nào — khách tự chọn ở form đăng ký học thử.
  ensureColumn("trial_requests", "country", "TEXT");
  // Email nhận thư của tài khoản (users.email là tên đăng nhập, thường là SĐT).
  ensureColumn("users", "contact_email", "TEXT");
  // Tăng lên mỗi khi đặt lại / đổi mật khẩu — mọi phiên đăng nhập cũ (ký với
  // số cũ) hết hiệu lực ngay, kể cả trên máy người khác.
  ensureColumn("users", "session_version", "INTEGER NOT NULL DEFAULT 0");
  // Đánh dấu tay "đã đóng tiền" — lớp cũ thu tiền ngoài hệ thống, không có
  // khoản thu nào ghi lại nên trước đây cứ bị nhắc "chưa đóng học phí".
  ensureColumn("classes", "paid_marked_at", "TEXT");
  // Giáo viên rà lại thông tin lớp ở trang "Cập nhật lớp": lần lưu gần nhất,
  // và lần giáo viên sửa lịch học (để quản lý thấy lớp nào lịch đã đổi — như
  // ô tô vàng trong file Excel).
  ensureColumn("classes", "info_checked_at", "TEXT");
  ensureColumn("classes", "schedule_fixed_at", "TEXT");
  // Xoá khách kiểu "bỏ vào thùng rác": lớp kết thúc, ẩn khỏi trang giáo viên,
  // nhưng điểm danh / học phí còn nguyên và khôi phục lại được (lỡ tay bấm xoá).
  ensureColumn("classes", "deleted_at", "TEXT");
  ensureColumn("classes", "deleted_by", "INTEGER");
  ensureColumn("classes", "deleted_prev_stage", "TEXT");
  // Chấm điểm giáo viên (quản lý chấm 1–5 sao) để hệ thống ưu tiên gợi ý xếp
  // lớp; link nhóm Zalo của giáo viên để giáo vụ chủ động liên hệ sắp lớp.
  ensureColumn("users", "teacher_score", "INTEGER");
  ensureColumn("users", "score_note", "TEXT");
  ensureColumn("users", "zalo_group_url", "TEXT");
  // Giáo viên đã nghỉ mà "xoá hẳn": ẩn khỏi mọi danh sách, nhưng buổi đã dạy
  // và bảng lương cũ vẫn còn (không xoá dòng tài khoản).
  ensureColumn("users", "archived_at", "TEXT");
  // Nhận xét học viên ghi lúc điểm danh — phụ huynh xem qua link "Nhận xét các
  // buổi học" (report_token của khách); tổng kết tháng giáo viên viết thêm.
  ensureColumn("attendance", "student_comment", "TEXT");
  ensureColumn("attendance", "homework", "TEXT");
  // Mục tiêu buổi sau — mục 4 trong tin điểm danh gửi vào nhóm lớp.
  ensureColumn("attendance", "next_goal", "TEXT");
  // Giáo viên sửa lại điểm danh sau ngày học — quản lý thấy dấu "GV sửa lại".
  ensureColumn("attendance", "teacher_edited_at", "TEXT");
  // Quản trị điểm danh hộ giáo viên: ai bấm lưu (users.id). Buổi vẫn ghi cho giáo viên của lớp.
  ensureColumn("attendance", "proxy_by", "INTEGER");
  // Gộp lớp: mã HV của thẻ bị gộp vào (nhập lại file Excel vẫn khớp đúng khách),
  // và buổi trùng thứ + giờ bị ngừng khi gộp (nhập lại file không bật lại).
  ensureColumn("classes", "alias_codes", "TEXT");
  ensureColumn("classes", "merged_into", "INTEGER");
  // Mức lương giáo viên (mức 60 phút) chốt riêng cho lớp lúc phụ huynh đăng ký —
  // trống thì dùng mức chung của giáo viên. Lớp 45/30 phút tra bảng lương.
  ensureColumn("classes", "teacher_rate60", "INTEGER");
  ensureColumn("classes", "report_token", "TEXT");
  db.exec(`CREATE TABLE IF NOT EXISTS report_summaries (
    token TEXT NOT NULL,
    month TEXT NOT NULL,
    summary TEXT NOT NULL,
    updated_by INTEGER,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (token, month)
  )`);
  ensureColumn("packages", "bonus_sessions", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn("packages", "course_count", "INTEGER NOT NULL DEFAULT 1");
  // Khóa kế tiếp khách đã đăng ký khi đang học dở khóa này: học hết khóa đang
  // học thì tự chuyển sang khóa mới và đếm lại từ buổi 1.
  ensureColumn("packages", "next_sessions", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn("packages", "next_bonus", "INTEGER NOT NULL DEFAULT 0");
  // Các mốc "đã học tới buổi mấy" trước đó (JSON [{value, at}]) — để buổi của
  // khóa cũ vẫn giữ đúng số buổi sau khi chuyển khóa.
  ensureColumn("packages", "override_history", "TEXT");
  backfillClassStages();
  seedDefaultSettings();
  ensureStudentRoleSupported();
  ensureManagerRoleSupported();
  migratePackagesToTable();
  invertAvailabilityToBusyOnce();
  seedStarterClipsOnce();
  grantClassEditToCoordinatorsOnce();
}

// Chủ trung tâm muốn mọi nhân viên đặt hẹn đang có đều sửa được lớp học. Chạy
// đúng một lần lúc cập nhật (đánh dấu trong settings) — sau đó bỏ tick ai ở
// trang Nhân sự thì giữ nguyên, lần khởi động sau không tự bật lại.
function grantClassEditToCoordinatorsOnce() {
  const flag = "class_edit_granted_v1";
  if (db.prepare("SELECT 1 FROM settings WHERE key = ?").get(flag)) return;
  db.transaction(() => {
    db.prepare("UPDATE users SET can_edit_classes = 1 WHERE role = 'coordinator'").run();
    db.prepare("INSERT INTO settings (key, value) VALUES (?, '1')").run(flag);
  })();
}

// Clip đầu tiên chủ trung tâm gửi — cài sẵn để cập nhật xong là trang chủ có
// clip ngay. Chạy đúng một lần (đánh dấu trong settings): xoá bớt sau này thì
// lần khởi động sau không tự thêm lại.
function seedStarterClipsOnce() {
  const flag = "clips_seeded";
  if (db.prepare("SELECT 1 FROM settings WHERE key = ?").get(flag)) return;
  const links = [
    "https://www.youtube.com/watch?v=luxhmBNRPw4",
    "https://www.youtube.com/watch?v=4dMB9dFnUJk",
    "https://www.youtube.com/shorts/56UGDIYwEYg",
    "https://www.youtube.com/shorts/FtrXcHHs27c",
    "https://www.youtube.com/shorts/Iyw9bSIuAek",
    "https://www.youtube.com/shorts/gGVE0vYqpeU",
    "https://www.youtube.com/watch?v=Fih-VV-uPrE",
    "https://www.youtube.com/shorts/jsR9UmnhLJo",
  ];
  const exists = db.prepare("SELECT 1 FROM clips WHERE platform = ? AND video_id = ?");
  const insert = db.prepare(
    "INSERT INTO clips (url, platform, video_id, vertical, is_public) VALUES (?, ?, ?, ?, 1)"
  );
  db.transaction(() => {
    // Trang chủ xếp clip mới nhất lên trước, nên thêm ngược để hiện đúng thứ tự gửi.
    for (const link of [...links].reverse()) {
      const c = parseClipUrl(link);
      if (!c || exists.get(c.platform, c.videoId)) continue;
      insert.run(c.url, c.platform, c.videoId, c.vertical ? 1 : 0);
    }
    db.prepare("INSERT INTO settings (key, value) VALUES (?, '1')").run(flag);
  })();
}

// Thông tin liên hệ mặc định của trung tâm. INSERT OR IGNORE nên chỉ điền khi
// khoá chưa tồn tại: admin sửa lại (kể cả xoá trắng) trong "Cài đặt trung tâm"
// thì khoá vẫn còn, lần chạy sau không ghi đè.
function seedDefaultSettings() {
  const defaults: [string, string][] = [
    ["contact_facebook", "https://www.facebook.com/TruongNThanhTam"],
    ["contact_zalo", "0965817021"],
  ];
  const stmt = db.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)");
  for (const [key, value] of defaults) stmt.run(key, value);
}

// Lớp có sẵn từ trước khi có cột `stage` đều nhận giá trị mặc định "studying",
// kể cả lớp đang tạm dừng hay đã kết thúc. Suy ngược một lần từ `status` để
// bảng trạng thái không hiện sai ngay lần mở đầu tiên. Chỉ chạy một lần, và
// chỉ đụng tới những dòng còn đúng y mặc định.
function backfillClassStages() {
  runOnce("backfill_class_stages", () => {
    db.prepare("UPDATE classes SET stage = 'paused' WHERE status = 'paused' AND stage = 'studying'").run();
    db.prepare("UPDATE classes SET stage = 'done' WHERE status = 'ended' AND stage = 'studying'").run();
  });
}

// Bản nhập Excel đầu tiên nhét mã lớp vào ghi chú ("Mã G2403022") trước khi có
// cột riêng. Tách ra một lần để lần nhập sau còn khớp được mà không tạo trùng.
function backfillClassCodes() {
  runOnce("backfill_class_codes", () => {
    db.prepare(
      `UPDATE classes SET code = substr(notes, 4)
       WHERE code IS NULL AND notes LIKE 'Mã %' AND instr(substr(notes, 4), ' ') = 0`
    ).run();
  });
}

// Packages used to live as two columns directly on `classes`
// (package_total_sessions/package_started_at), one package per weekly slot.
// Now multiple weekly slots for the same student can share a single package
// pool via `classes.package_id` -> `packages`. Move any pre-existing
// per-class package data into its own `packages` row the first time this
// runs against an older database; the old columns are left in place
// unused (harmless) rather than dropped, since SQLite migrations that drop
// columns are riskier than they're worth here.
function migratePackagesToTable() {
  const rows = db
    .prepare(
      `SELECT id, package_total_sessions, package_started_at FROM classes
       WHERE package_total_sessions IS NOT NULL AND package_started_at IS NOT NULL AND package_id IS NULL`
    )
    .all() as { id: number; package_total_sessions: number; package_started_at: string }[];
  for (const r of rows) {
    const info = db
      .prepare("INSERT INTO packages (total_sessions, started_at) VALUES (?, ?)")
      .run(r.package_total_sessions, r.package_started_at);
    db.prepare("UPDATE classes SET package_id = ? WHERE id = ?").run(info.lastInsertRowid, r.id);
  }
}

// `availability` rows used to mean "teacher marked this half-hour as FREE"
// (opt-in; anything unmarked defaulted to busy). The grid now works the
// opposite way — unmarked defaults to free, and a row means "marked BUSY" —
// which is both a better default (most teachers are free most of the time)
// and lets the busy grid merge visually with the class-schedule grid. For
// any teacher who already recorded free slots under the old model, rebuild
// their rows as the exact complement over the standard grid so no
// information is lost: a previously-free slot stays free (no row), and
// every previously-unmarked (implicitly busy) slot gets an explicit busy
// row. Teachers who never touched the old grid are left with zero rows,
// which now correctly means "free all week" instead of "busy all week".
/**
 * Chạy `fn` đúng một lần trong đời của database, ghi dấu vào schema_migrations
 * trong cùng một transaction để lần chạy dở dang không bị tính là đã xong.
 */
function runOnce(name: string, fn: () => void) {
  if (db.prepare("SELECT 1 FROM schema_migrations WHERE name = ?").get(name)) return;
  db.transaction(() => {
    fn();
    db.prepare("INSERT INTO schema_migrations (name) VALUES (?)").run(name);
  })();
}

function invertAvailabilityToBusyOnce() {
  runOnce("invert_availability_to_busy", () => {
    const wasFreeByTeacher = new Map<number, Set<string>>();
    for (const r of db
      .prepare("SELECT teacher_id, day_of_week, start_time FROM availability")
      .all() as { teacher_id: number; day_of_week: number; start_time: string }[]) {
      const set = wasFreeByTeacher.get(r.teacher_id) ?? new Set<string>();
      set.add(`${r.day_of_week}-${r.start_time}`);
      wasFreeByTeacher.set(r.teacher_id, set);
    }

    db.prepare("DELETE FROM availability").run();
    const insert = db.prepare(
      "INSERT INTO availability (teacher_id, day_of_week, start_time, end_time) VALUES (?, ?, ?, ?)"
    );
    for (const [teacherId, wasFree] of wasFreeByTeacher) {
      for (const day of DAY_ORDER) {
        for (const time of TIME_SLOTS) {
          if (!wasFree.has(`${day}-${time}`)) {
            insert.run(teacherId, day, time, addMinutesToTime(time, 30));
          }
        }
      }
    }
  });

  // Lưới giờ mở xuống 05:00 sau khi trung tâm nhận lớp sớm. Giáo viên đã tô
  // lịch trước đó chưa hề nói là rảnh lúc 5 giờ sáng, nên đánh bận sẵn các
  // khung mới cho họ — ai muốn dạy sớm thì tự bỏ tô. Người chưa từng tô lịch
  // vẫn để trống, đúng như mọi khung giờ khác của họ.
  // Buổi đã điểm danh trước khi có tính năng chấm sao vẫn cần link, nếu không
  // giáo vụ mở danh sách ra thấy toàn "–" mà không hiểu vì sao.
  runOnce("backfill_rating_tokens", () => {
    const rows = db
      .prepare("SELECT id FROM attendance WHERE rating_token IS NULL")
      .all() as { id: number }[];
    const update = db.prepare("UPDATE attendance SET rating_token = ? WHERE id = ?");
    for (const r of rows) {
      update.run(crypto.randomBytes(9).toString("base64url"), r.id);
    }
  });

  runOnce("busy_early_slots", () => {
    const early = TIME_SLOTS.filter((t) => t < "07:00");
    const teachers = db
      .prepare("SELECT DISTINCT teacher_id FROM availability")
      .all() as { teacher_id: number }[];
    const insert = db.prepare(
      `INSERT INTO availability (teacher_id, day_of_week, start_time, end_time)
       SELECT ?, ?, ?, ?
       WHERE NOT EXISTS (
         SELECT 1 FROM availability
         WHERE teacher_id = ? AND day_of_week = ? AND start_time = ?
       )`
    );
    for (const { teacher_id } of teachers) {
      for (const day of DAY_ORDER) {
        for (const time of early) {
          insert.run(teacher_id, day, time, addMinutesToTime(time, 30), teacher_id, day, time);
        }
      }
    }
  });
}

function ensureColumn(table: string, column: string, definition: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (cols.some((c) => c.name === column)) return;
  try {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  } catch (err) {
    // `next build` opens the same file from several worker processes at once,
    // so two of them can pass the check above before either one ALTERs. The
    // loser gets "duplicate column name", which means the column now exists —
    // exactly what this function is for.
    if (!(err instanceof Error) || !err.message.includes("duplicate column name")) throw err;
  }
}

// SQLite can't ALTER a CHECK constraint in place. A database created before
// the 'student' role existed still has the old
// CHECK(role IN ('admin','coordinator','teacher')) baked into its schema, so
// inserting a student would fail — rebuild the table (preserving all rows)
// the one time that's detected.
function ensureStudentRoleSupported() {
  const rebuild = () => {
    const row = db
      .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'")
      .get() as { sql: string } | undefined;
    if (!row || row.sql.includes("'student'")) return;

    db.exec(`
      ALTER TABLE users RENAME TO users_role_migration;
      CREATE TABLE users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        email TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('admin','coordinator','teacher','student')),
        phone TEXT,
        pay_per_session INTEGER,
        languages TEXT NOT NULL DEFAULT 'vi',
        subjects TEXT NOT NULL DEFAULT '',
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      INSERT INTO users SELECT * FROM users_role_migration;
      DROP TABLE users_role_migration;
    `);
  };

  // Exclusive transaction: several worker processes may import this module
  // concurrently against the same on-disk file (e.g. during `next build`).
  // The lock serializes them so only one actually rebuilds the table; the
  // others block, then see the 'student' role already present and no-op.
  try {
    db.transaction(rebuild).exclusive();
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code !== "SQLITE_BUSY") throw err;
  }
}

/*
 * Thêm vai trò 'manager' (Quản lý) vào ràng buộc CHECK của bảng users.
 *
 * SQLite không sửa được CHECK tại chỗ. Cách chính thống là dựng bảng mới rồi
 * chép dữ liệu sang, nhưng bảng users đang được nhiều bảng khác trỏ khoá
 * ngoại vào — DROP nó là dữ liệu bị dọn theo, đúng thứ không được phép sai.
 *
 * Ở đây ta chỉ NỚI RỘNG ràng buộc (thêm một giá trị được phép), nên mọi dòng
 * đang có vẫn hợp lệ và không cần đụng tới dữ liệu. Vì vậy sửa thẳng câu lệnh
 * tạo bảng trong sqlite_master — tài liệu SQLite nêu đây là cách đổi CHECK mà
 * không phải chép bảng. Không dòng dữ liệu nào bị đọc hay ghi.
 */
function ensureManagerRoleSupported() {
  const current = db
    .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'")
    .get() as { sql: string } | undefined;
  if (!current || current.sql.includes("'manager'")) return;

  const patched = current.sql.replace(
    /CHECK\s*\(\s*role\s+IN\s*\([^)]*\)\s*\)/i,
    "CHECK(role IN ('admin','manager','coordinator','teacher','student'))"
  );
  // Không khớp được mẫu thì dừng hẳn. Thà thiếu vai trò Quản lý còn hơn ghi
  // một câu lệnh tạo bảng méo mó vào sqlite_master — sai ở đây là hỏng database.
  if (!patched.includes("'manager'")) {
    console.error("[migrate] không nhận ra ràng buộc role của bảng users — bỏ qua vai trò Quản lý");
    return;
  }

  // Kết nối riêng, chỉ sống trong lúc nâng cấp: ghi vào sqlite_master đòi tắt
  // chế độ phòng vệ của SQLite, mà kết nối chính thì phải giữ chế độ đó bật
  // suốt đời để một câu lệnh lỗi không phá được cấu trúc database.
  const migration = new Database(DB_PATH);
  try {
    migration.pragma("busy_timeout = 5000");
    migration.unsafeMode(true);
    const version = (migration.pragma("schema_version", { simple: true }) as number) + 1;
    try {
      migration.pragma("writable_schema = ON");
      migration
        .prepare("UPDATE sqlite_master SET sql = ? WHERE type = 'table' AND name = 'users'")
        .run(patched);
      // Tăng schema_version để mọi kết nối đọc lại định nghĩa bảng; không tăng
      // thì kết nối chính vẫn dùng ràng buộc cũ đang nhớ trong bộ nhớ.
      migration.pragma(`schema_version = ${version}`);
    } finally {
      migration.pragma("writable_schema = OFF");
    }
    const check = migration.pragma("integrity_check", { simple: true });
    if (check !== "ok") console.error(`[migrate] database sau khi thêm vai trò Quản lý: ${check}`);
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code !== "SQLITE_BUSY") throw err;
  } finally {
    migration.close();
  }
}

function seedInner() {
  const userCount = db.prepare("SELECT COUNT(*) as c FROM users").get() as { c: number };
  if (userCount.c > 0) return;

  db.prepare(
    `INSERT INTO users (name, email, password_hash, role, active)
     VALUES (@name, @email, @password_hash, 'admin', 1)`
  ).run({
    name: "Quản trị viên",
    email: "admin@musicnote.local",
    password_hash: bcrypt.hashSync("admin123", 10),
  });
}

function seed() {
  // Exclusive transaction: several worker processes may import this module
  // concurrently against the same on-disk file (e.g. during `next build`).
  // The exclusive lock serializes them so only one actually inserts the
  // seed rows; the others block, then see userCount > 0 and no-op.
  try {
    db.transaction(seedInner).exclusive();
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code !== "SQLITE_CONSTRAINT_UNIQUE" && code !== "SQLITE_BUSY") throw err;
  }
}

migrate();
seed();
