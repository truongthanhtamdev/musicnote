#!/usr/bin/env node
/**
 * Tổng hợp lịch học thử của một tháng, tách nhóm Đàn / Tiếng Việt / Môn khác.
 *
 *   cd /root/musicnote/app && node scripts/tong-hop-hoc-thu.mjs 2026-11
 *
 * Không ghi gì vào cơ sở dữ liệu (mở ở chế độ chỉ đọc). In bảng tổng hợp ra
 * màn hình và lưu file CSV mở bằng Excel: hoc-thu-YYYY-MM.csv ở thư mục hiện tại.
 *
 * "Lịch học thử" gồm:
 *   • buổi học thử có trong điểm danh của tháng (đã học / khách vắng / GV vắng / dời);
 *   • lớp của trung tâm tạo trong tháng mà chưa có buổi học thử nào được điểm
 *     danh (đặt lịch rồi nhưng chưa học, hoặc quên điểm danh).
 */
import fs from "fs";
import path from "path";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const Database = require("better-sqlite3");

const DATA_DIR =
  process.env.DATA_DIR ||
  (fs.existsSync("/var/lib/musicnote/data/musicnote.db") ? "/var/lib/musicnote/data" : path.join(process.cwd(), "data"));

function prevMonth() {
  const d = new Date();
  const p = new Date(d.getFullYear(), d.getMonth() - 1, 1);
  return `${p.getFullYear()}-${String(p.getMonth() + 1).padStart(2, "0")}`;
}
const month = /^\d{4}-\d{2}$/.test(process.argv[2] || "") ? process.argv[2] : prevMonth();
const [Y, M] = month.split("-").map(Number);
const from = `${month}-01`;
const to = `${month}-${String(new Date(Y, M, 0).getDate()).padStart(2, "0")}`;

const db = new Database(path.join(DATA_DIR, "musicnote.db"), { readonly: true, fileMustExist: true });

const STAGE = {
  trial: "Học thử",
  trial_awaiting_fee: "Đã học thử, chờ đóng HP",
  dropped: "Rớt lớp",
  new_course_paid: "Đã đóng HP khóa mới",
  studying_unpaid: "Đang học, chưa đóng HP",
  studying_partial: "Đang học, chưa hoàn thành HP",
  studying: "Đang học",
  done: "DONE",
  paused: "Tạm OFF",
  paused_partial: "Tạm OFF – Chưa hoàn thành HP",
  new_course_announced: "Báo HP khóa mới",
  new_course_awaiting: "Chờ đóng HP (khóa mới)",
  study_later: "Hẹn học sau",
  not_studying: "Không học",
};
const ATT = {
  completed: "Đã học thử",
  student_absent: "Khách vắng",
  teacher_absent: "GV vắng",
  rescheduled: "Dời lịch",
};
const MUSIC = new Set(["guitar", "piano", "violin", "saxophone", "thanh nhạc", "ukulele", "trống", "organ"]);
function group(subject) {
  const s = (subject || "").trim().toLowerCase();
  if (s === "tiếng việt") return "Tiếng Việt";
  if (MUSIC.has(s)) return "Đàn / Âm nhạc";
  return "Môn khác";
}

/** Giờ UTC của SQLite → ngày giờ Việt Nam. */
function vnDate(sqlUtc) {
  const d = new Date(`${sqlUtc.replace(" ", "T")}Z`);
  d.setUTCHours(d.getUTCHours() + 7);
  return d.toISOString().slice(0, 10);
}
function customerKey(c) {
  const digits = (c.student_phone || "").replace(/\D/g, "");
  if (digits.length >= 8) return `p${digits.slice(-9)}`;
  const fb = (c.facebook_url || "").trim().toLowerCase().replace(/\/+$/, "");
  return fb ? `f${fb}` : `c${c.id}`;
}

const classes = db
  .prepare(
    `SELECT c.*, t.name AS teacher, co.name AS coordinator FROM classes c
       LEFT JOIN users t ON t.id = c.teacher_id
       LEFT JOIN users co ON co.id = c.coordinator_id`
  )
  .all();
const byId = new Map(classes.map((c) => [c.id, c]));

// Tiền khách đã đóng (theo khách, mọi lớp của khách) — để biết học thử xong có chốt không.
const paidByKey = new Map();
for (const p of db.prepare("SELECT class_id, amount, paid_at FROM payments WHERE class_id IS NOT NULL").all()) {
  const c = byId.get(p.class_id);
  if (!c) continue;
  const k = customerKey(c);
  const cur = paidByKey.get(k) || { total: 0, first: null };
  cur.total += p.amount;
  if (!cur.first || p.paid_at < cur.first) cur.first = p.paid_at;
  paidByKey.set(k, cur);
}

const rows = [];
const trialClassIds = new Set(
  db.prepare("SELECT DISTINCT class_id FROM attendance WHERE is_trial = 1").all().map((r) => r.class_id)
);

for (const a of db
  .prepare(
    `SELECT class_id, session_date, status FROM attendance
      WHERE is_trial = 1 AND session_date BETWEEN ? AND ? ORDER BY session_date`
  )
  .all(from, to)) {
  const c = byId.get(a.class_id);
  if (!c) continue;
  rows.push({ c, date: a.session_date, state: ATT[a.status] || a.status });
}
for (const c of classes) {
  if (c.source !== "center" || trialClassIds.has(c.id)) continue;
  const created = vnDate(c.created_at);
  if (created < from || created > to) continue;
  rows.push({ c, date: created, state: "Chưa điểm danh học thử", booked: true });
}

// Khách học 2 buổi/tuần có 2 dòng lớp tạo cùng lúc mà chưa học thử: chỉ giữ một dòng.
const seen = new Set();
const list = rows
  .filter((r) => {
    if (!r.booked) return true;
    const k = `${customerKey(r.c)}|${r.c.subject}|${r.date}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  })
  .map((r) => {
    const paid = paidByKey.get(customerKey(r.c));
    return {
      group: group(r.c.subject),
      date: r.date,
      student: r.c.student_name,
      guardian: r.c.guardian_name || "",
      phone: r.c.student_phone || "",
      subject: r.c.subject,
      country: r.c.country || "",
      teacher: r.c.teacher || "Chưa xếp GV",
      coordinator: r.c.coordinator || "—",
      state: r.state,
      stage: STAGE[r.c.stage] || r.c.stage,
      paid: paid && paid.total > 0 ? paid.total : 0,
    };
  })
  .sort((a, b) => a.group.localeCompare(b.group) || a.date.localeCompare(b.date));

const vnd = (n) => (n ? `${n.toLocaleString("vi-VN")}đ` : "");
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : "—");

console.log(`\n=== LỊCH HỌC THỬ THÁNG ${M}/${Y} (${from} → ${to}) ===\n`);

const groups = ["Đàn / Âm nhạc", "Tiếng Việt", "Môn khác"];
const summary = groups.map((g) => {
  const l = list.filter((r) => r.group === g);
  const done = l.filter((r) => r.state === "Đã học thử");
  const won = done.filter((r) => r.paid > 0);
  return {
    "Nhóm": g,
    "Tổng lịch": l.length,
    "Đã học thử": done.length,
    "Vắng / dời": l.filter((r) => ["Khách vắng", "GV vắng", "Dời lịch"].includes(r.state)).length,
    "Chưa điểm danh": l.filter((r) => r.booked || r.state === "Chưa điểm danh học thử").length,
    "Đã đóng tiền": won.length,
    "Tỉ lệ chốt": pct(won.length, done.length),
    "Tiền đã thu": vnd(won.reduce((s, r) => s + r.paid, 0)) || "0đ",
  };
});
summary.push({
  "Nhóm": "TỔNG",
  "Tổng lịch": list.length,
  "Đã học thử": summary.reduce((s, r) => s + r["Đã học thử"], 0),
  "Vắng / dời": summary.reduce((s, r) => s + r["Vắng / dời"], 0),
  "Chưa điểm danh": summary.reduce((s, r) => s + r["Chưa điểm danh"], 0),
  "Đã đóng tiền": summary.reduce((s, r) => s + r["Đã đóng tiền"], 0),
  "Tỉ lệ chốt": pct(
    summary.reduce((s, r) => s + r["Đã đóng tiền"], 0),
    summary.reduce((s, r) => s + r["Đã học thử"], 0)
  ),
  "Tiền đã thu": vnd(list.filter((r) => r.state === "Đã học thử").reduce((s, r) => s + r.paid, 0)) || "0đ",
});
console.table(summary);

console.log("\n--- Theo người đặt hẹn ---");
const byCo = new Map();
for (const r of list) {
  const g = byCo.get(r.coordinator) || { "Người đặt hẹn": r.coordinator, "Lịch": 0, "Đàn": 0, "Tiếng Việt": 0, "Đã học thử": 0, "Đã đóng tiền": 0 };
  g["Lịch"]++;
  if (r.group === "Đàn / Âm nhạc") g["Đàn"]++;
  if (r.group === "Tiếng Việt") g["Tiếng Việt"]++;
  if (r.state === "Đã học thử") g["Đã học thử"]++;
  if (r.state === "Đã học thử" && r.paid > 0) g["Đã đóng tiền"]++;
  byCo.set(r.coordinator, g);
}
console.table([...byCo.values()].sort((a, b) => b["Lịch"] - a["Lịch"]));

for (const g of groups) {
  const l = list.filter((r) => r.group === g);
  if (!l.length) continue;
  console.log(`\n--- ${g.toUpperCase()} (${l.length} lịch) ---`);
  console.table(
    l.map((r) => ({
      "Ngày": `${r.date.slice(8, 10)}/${r.date.slice(5, 7)}`,
      "Học viên": r.student + (r.guardian && r.guardian !== r.student ? ` (PH: ${r.guardian})` : ""),
      "Môn": r.subject,
      "Nước": r.country,
      "GV": r.teacher,
      "Đặt hẹn": r.coordinator,
      "Buổi thử": r.state,
      "Hiện tại": r.stage,
      "Đã đóng": vnd(r.paid),
    }))
  );
}

const csvCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
const header = ["Nhóm", "Ngày", "Học viên", "Phụ huynh", "SĐT", "Môn", "Quốc gia", "Giáo viên", "Người đặt hẹn", "Buổi học thử", "Trạng thái hiện tại", "Đã đóng (đ)"];
const csv =
  "﻿" +
  [header, ...list.map((r) => [r.group, r.date, r.student, r.guardian, r.phone, r.subject, r.country, r.teacher, r.coordinator, r.state, r.stage, r.paid || ""])]
    .map((row) => row.map(csvCell).join(","))
    .join("\n");
const file = path.join(process.cwd(), `hoc-thu-${month}.csv`);
fs.writeFileSync(file, csv);
console.log(`\nĐã lưu file Excel: ${file}\n`);
