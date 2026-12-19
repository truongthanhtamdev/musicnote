import ExcelJS from "exceljs";
import { db } from "./db";
import { getPackageProgressBatch, sessionNumberMap } from "./queries";
import { DAY_LABELS, ATTENDANCE_STATUS_LABELS, type AttendanceStatus } from "./types";
import { FILL, dm, label, makeupSessionIds, solid, thin } from "./payroll-detail";

/**
 * Buổi học theo học viên (Excel) — để quản lý đối chiếu với khách / giáo viên.
 *  - Sheet "Theo học viên": mỗi học viên (theo gói) một dòng: gói bao nhiêu
 *    buổi, đã dùng, còn lại, số buổi trong kỳ; rồi các buổi xếp NGANG theo thứ
 *    tự ngày ("B9 · 03/12", "OFF · 06/12"…).
 *  - Sheet "Chi tiết từng buổi": mỗi buổi một dòng, có nội dung, nhận xét, BTVN.
 */

interface Row {
  id: number;
  class_id: number;
  session_date: string;
  status: string;
  is_trial: number;
  counts_as_used: number;
  rescheduled_to_date: string | null;
  fb_checkin_confirmed: number;
  lesson_content: string | null;
  student_comment: string | null;
  homework: string | null;
  student_name: string;
  guardian_name: string | null;
  subject: string;
  package_id: number | null;
  teacher_name: string | null;
}

const counted = (r: Row) => !r.is_trial && (r.status === "completed" || !!r.counts_as_used);

function fillFor(r: Row): string {
  if (r.status === "completed") return r.is_trial ? FILL.trial : FILL.paid;
  if (r.status === "student_absent" && r.counts_as_used) return FILL.late;
  return FILL.off;
}

function statusText(r: Row): string {
  if (r.status === "completed" && r.is_trial) return "Học thử";
  if (r.status === "student_absent") return r.counts_as_used ? "HS vắng — tính buổi" : "HS vắng — không tính";
  if (r.status === "rescheduled" && r.rescheduled_to_date) return `Dời lịch → ${dm(r.rescheduled_to_date)}`;
  return ATTENDANCE_STATUS_LABELS[r.status as AttendanceStatus] ?? r.status;
}

export async function studentSessionsXlsx(o: {
  from: string;
  to: string;
  teacherId?: number;
  /** Chỉ những lớp này (một học viên — các lịch dùng chung gói). */
  classIds?: number[];
}): Promise<Buffer> {
  const where = ["a.session_date >= ?", "a.session_date <= ?"];
  const args: (string | number)[] = [o.from, o.to];
  if (o.classIds?.length) {
    where.push(`a.class_id IN (${o.classIds.map(() => "?").join(",")})`);
    args.push(...o.classIds);
  } else if (o.teacherId) {
    where.push("a.teacher_id = ?");
    args.push(o.teacherId);
  }
  const rows = db
    .prepare(
      `SELECT a.id, a.class_id, a.session_date, a.status, a.is_trial, a.counts_as_used, a.rescheduled_to_date,
              a.fb_checkin_confirmed, a.lesson_content, a.student_comment, a.homework,
              c.student_name, c.guardian_name, c.subject, c.package_id, u.name AS teacher_name
         FROM attendance a JOIN classes c ON c.id = a.class_id LEFT JOIN users u ON u.id = a.teacher_id
        WHERE ${where.join(" AND ")}
        ORDER BY a.session_date, a.id`
    )
    .all(...args) as Row[];

  const numbers = sessionNumberMap([...new Set(rows.map((r) => r.class_id))]);
  const makeups = makeupSessionIds(rows);
  const progress = getPackageProgressBatch([
    ...new Set(rows.map((r) => r.package_id).filter((id): id is number => id != null)),
  ]);

  // Một học viên = một gói (nhiều lịch trong tuần dùng chung gói gộp lại).
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const key = r.package_id ? `p${r.package_id}` : `c${r.class_id}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const students = [...groups.values()].sort(
    (a, b) =>
      (a[0].guardian_name || a[0].student_name).localeCompare(b[0].guardian_name || b[0].student_name, "vi") ||
      a[0].student_name.localeCompare(b[0].student_name, "vi")
  );
  const maxSessions = Math.max(0, ...students.map((s) => s.length));

  const wb = new ExcelJS.Workbook();
  wb.creator = "Piano Guitar Đệm Hát";

  // ---- Sheet 1: theo học viên, buổi xếp ngang ----
  const ws = wb.addWorksheet("Theo học viên", { views: [{ state: "frozen", xSplit: 4, ySplit: 5 }] });
  const period = `${dm(o.from)}/${o.from.slice(0, 4)} – ${dm(o.to)}/${o.to.slice(0, 4)}`;
  ws.addRow([`BUỔI HỌC THEO HỌC VIÊN · ${period}`]).font = { bold: true, size: 14 };
  ws.addRow([
    "Ký hiệu: B9 = buổi 9 của gói · HT = học thử · OFF không phép = HS vắng không báo (TÍNH buổi) · OFF có phép = vắng có báo / dời lịch (KHÔNG tính buổi) · B6 học bù = buổi dạy bù · GV vắng",
  ]);
  const legend = ws.addRow(["", "Xanh: buổi tính", "Xanh dương: học thử", "Xám: không tính", "Vàng: OFF không phép (tính buổi)"]);
  [FILL.paid, FILL.trial, FILL.off, FILL.late].forEach((f, i) => (legend.getCell(i + 2).fill = solid(f)));
  ws.addRow([]);
  const fixed = [
    "STT",
    "Phụ huynh",
    "Học viên",
    "Môn",
    "Giáo viên",
    "Gói (tổng buổi)",
    "Đã dùng",
    "Còn lại",
    "Trong kỳ: buổi tính",
    "Học thử",
    "HS vắng",
    "Dời lịch",
  ];
  const head = ws.addRow([...fixed, ...Array.from({ length: maxSessions }, (_, i) => `#${i + 1}`)]);
  head.eachCell((c) => {
    c.font = { bold: true };
    c.fill = solid(FILL.head);
    c.border = thin;
    c.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  });
  head.height = 32;

  students.forEach((list, i) => {
    const f = list[0];
    const pg = f.package_id ? progress.get(f.package_id) : undefined;
    const teachers = [...new Set(list.map((r) => r.teacher_name).filter(Boolean))].join(", ");
    const cells = list.map((r) => `${label(r, numbers.get(r.id), makeups.has(r.id))} · ${dm(r.session_date)}`);
    const row = ws.addRow([
      i + 1,
      f.guardian_name && f.guardian_name !== f.student_name ? f.guardian_name : "",
      f.student_name,
      f.subject,
      teachers,
      pg ? pg.total : "",
      pg ? pg.used : "",
      pg ? pg.remaining : "",
      list.filter(counted).length,
      list.filter((r) => r.is_trial && r.status === "completed").length,
      list.filter((r) => r.status === "student_absent").length,
      list.filter((r) => r.status === "rescheduled").length,
      ...cells,
    ]);
    row.eachCell({ includeEmpty: true }, (c, col) => {
      c.border = thin;
      c.alignment = { vertical: "middle", horizontal: col <= 5 ? "left" : "center", wrapText: col <= 5 };
    });
    list.forEach((r, k) => {
      const c = row.getCell(fixed.length + 1 + k);
      c.fill = solid(fillFor(r));
      if (r.lesson_content) c.note = r.lesson_content.slice(0, 500);
    });
    if (pg && pg.remaining <= 2) row.getCell(8).font = { bold: true, color: { argb: "FFC0392B" } };
  });

  ws.getColumn(1).width = 5;
  ws.getColumn(2).width = 24;
  ws.getColumn(3).width = 26;
  ws.getColumn(4).width = 15;
  ws.getColumn(5).width = 20;
  for (let c = 6; c <= fixed.length; c++) ws.getColumn(c).width = 10;
  for (let k = 0; k < maxSessions; k++) ws.getColumn(fixed.length + 1 + k).width = 19;
  ws.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 };

  // ---- Sheet 2: chi tiết từng buổi ----
  const ds = wb.addWorksheet("Chi tiết từng buổi", { views: [{ state: "frozen", ySplit: 1 }] });
  const dh = ds.addRow([
    "Phụ huynh",
    "Học viên",
    "Môn",
    "Ngày",
    "Thứ",
    "Buổi",
    "Trạng thái",
    "Tính buổi",
    "Giáo viên",
    "Nội dung bài học",
    "Nhận xét",
    "BTVN",
    "Gửi nhóm",
  ]);
  dh.eachCell((c) => {
    c.font = { bold: true };
    c.fill = solid(FILL.head);
    c.border = thin;
  });
  for (const list of students) {
    for (const r of list) {
      const n = numbers.get(r.id);
      const row = ds.addRow([
        r.guardian_name && r.guardian_name !== r.student_name ? r.guardian_name : "",
        r.student_name,
        r.subject,
        `${dm(r.session_date)}/${r.session_date.slice(0, 4)}`,
        DAY_LABELS[new Date(`${r.session_date}T00:00:00`).getDay()],
        r.is_trial ? "HT" : n ? n : "",
        statusText(r),
        counted(r) ? "Có" : "Không",
        r.teacher_name ?? "",
        r.lesson_content ?? "",
        r.student_comment ?? "",
        r.homework ?? "",
        r.status === "completed" ? (r.fb_checkin_confirmed ? "Đã gửi" : "Chưa gửi") : "",
      ]);
      row.eachCell({ includeEmpty: true }, (c) => {
        c.border = thin;
        c.alignment = { vertical: "top", wrapText: true };
      });
      row.getCell(7).fill = solid(fillFor(r));
    }
  }
  [22, 24, 11, 12, 6, 7, 20, 9, 18, 40, 36, 30, 10].forEach((w, i) => (ds.getColumn(i + 1).width = w));
  ds.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: 13 } };

  return Buffer.from(await wb.xlsx.writeBuffer());
}
