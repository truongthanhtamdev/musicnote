import ExcelJS from "exceljs";
import { db } from "./db";
import { computePayroll, getLateCheckinQuota, sessionNumberMap } from "./queries";
import { localFromSqlUtc } from "./format";
import { DAY_LABELS, TRIAL_SESSION_RATE, isPaidSession, personKey } from "./types";

/**
 * Bảng chấm công chi tiết (Excel): sheet "Tổng hợp" + mỗi giáo viên một sheet.
 * Trong sheet giáo viên: mỗi học viên (phụ huynh + bé) một dòng, các ngày trong
 * kỳ theo cột ngang; ô ghi "B5", "HT" (học thử), "OFF"… Buổi điểm danh SAI QUY ĐỊNH được
 * tô màu + in đậm + có ghi chú (rê chuột vào ô để xem lý do):
 *   - Vàng: điểm danh trễ (sau ngày học) nhưng trong 48h.
 *   - Đỏ: trễ quá 48h, hoặc vượt số lần điểm danh bù được tha (không tính công).
 *   - Cam: đã dạy nhưng chưa gửi điểm danh lên group Messenger.
 */

interface Row {
  id: number;
  class_id: number;
  teacher_id: number;
  session_date: string;
  status: string;
  is_trial: number;
  counts_as_used: number;
  late_checkin: number;
  fb_checkin_confirmed: number;
  created_at: string;
  rescheduled_to_date: string | null;
  student_name: string;
  guardian_name: string | null;
  student_user_id: number | null;
  subject: string;
}

type Violation = { level: "late" | "severe" | "nofb"; reason: string };

const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  const d = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T00:00:00`);
  while (d <= end && out.length < 400) {
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
    d.setDate(d.getDate() + 1);
  }
  return out;
}

function label(r: Row, n: number | undefined): string {
  if (r.status === "completed") return r.is_trial ? "HT" : n ? `B${n}` : "Dạy";
  if (r.status === "student_absent") return r.counts_as_used ? `${n ? `B${n} ` : ""}OFF tính` : "OFF";
  if (r.status === "teacher_absent") return "GV vắng";
  if (r.status === "rescheduled") return r.rescheduled_to_date ? `Dời→${dm(r.rescheduled_to_date)}` : "Dời";
  return r.status;
}

/** Số giờ điểm danh trễ so với 24h00 của ngày học (0 = đúng hạn). */
function lateHours(r: Row): number {
  const local = localFromSqlUtc(r.created_at); // "YYYY-MM-DD HH:MM"
  const made = new Date(`${local.replace(" ", "T")}:00`);
  const deadline = new Date(`${r.session_date}T00:00:00`);
  deadline.setDate(deadline.getDate() + 1);
  return Math.max(0, (made.getTime() - deadline.getTime()) / 3_600_000);
}

const FILL = {
  paid: "FFDFF3EA",
  trial: "FFE3F2FD",
  off: "FFF3F4F6",
  late: "FFFFE58F",
  severe: "FFF8B4B4",
  nofb: "FFFFD8A8",
  head: "FFE8EEF5",
  total: "FFFFF3E0",
};
const solid = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
const thin: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: "FFD0D7DE" } },
  left: { style: "thin", color: { argb: "FFD0D7DE" } },
  bottom: { style: "thin", color: { argb: "FFD0D7DE" } },
  right: { style: "thin", color: { argb: "FFD0D7DE" } },
};

function sheetName(name: string, used: Set<string>): string {
  const base = name.replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 28) || "GV";
  let n = base;
  for (let i = 2; used.has(n.toLowerCase()); i++) n = `${base.slice(0, 26)} ${i}`;
  used.add(n.toLowerCase());
  return n;
}

export async function payrollDetailXlsx(from: string, to: string, onlyTeacherId?: number): Promise<Buffer> {
  const rows = db
    .prepare(
      `SELECT a.id, a.class_id, a.teacher_id, a.session_date, a.status, a.is_trial, a.counts_as_used, a.late_checkin,
              a.fb_checkin_confirmed, a.created_at, a.rescheduled_to_date,
              c.student_name, c.guardian_name, c.student_user_id, c.subject
         FROM attendance a JOIN classes c ON c.id = a.class_id
        WHERE a.session_date >= ? AND a.session_date <= ?
        ORDER BY a.session_date, a.id`
    )
    .all(from, to) as Row[];
  const numbers = sessionNumberMap([...new Set(rows.map((r) => r.class_id))]);
  const payroll = computePayroll(from, to).filter((p) => !onlyTeacherId || p.teacher_id === onlyTeacherId);
  const quota = getLateCheckinQuota();
  const allDays = daysBetween(from, to);

  const wb = new ExcelJS.Workbook();
  wb.creator = "Piano Guitar Đệm Hát";
  const summary = wb.addWorksheet("Tổng hợp", { views: [{ state: "frozen", ySplit: 4 }] });
  summary.addRow([`BẢNG CHẤM CÔNG ${dm(from)}/${from.slice(0, 4)} – ${dm(to)}/${to.slice(0, 4)}`]).font = { bold: true, size: 14 };
  summary.addRow([`Mỗi giáo viên một sheet. Ô tô màu = điểm danh sai quy định (vàng: trễ ≤48h · đỏ: trễ >48h / vượt ${quota} lần bù được tha · cam: chưa gửi group).`]);
  summary.addRow([]);
  const sh = summary.addRow([
    "Giáo viên",
    "Buổi tính công",
    "Học thử",
    "Đơn giá",
    "Điểm danh trễ",
    "Trễ quá 48h",
    "Không tính công (vượt hạn mức)",
    "Chưa gửi group",
    "Tiền bị trừ",
    "Thưởng / tip",
    "Thực nhận",
  ]);
  sh.eachCell((c) => {
    c.font = { bold: true };
    c.fill = solid(FILL.head);
    c.border = thin;
  });
  summary.columns.forEach((col, i) => (col.width = i === 0 ? 28 : 16));

  const used = new Set<string>(["tổng hợp"]);
  for (const p of payroll) {
    const mine = rows.filter((r) => r.teacher_id === p.teacher_id);
    if (!mine.length) continue;
    const rate = p.pay_per_session || 0;

    // Vi phạm từng buổi. Buổi bù vượt hạn mức: các buổi trễ (đã dạy, tính công) xếp theo lúc điểm danh,
    // `quota` buổi đầu được tha, còn lại không tính công — khớp cách bảng lương trừ tiền.
    const violations = new Map<number, Violation[]>();
    const add = (id: number, v: Violation) => violations.set(id, [...(violations.get(id) ?? []), v]);
    const lateCounted = mine
      .filter((r) => r.late_checkin && isPaidSession(r) && !r.is_trial)
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
    lateCounted.forEach((r, i) => {
      if (i >= quota) add(r.id, { level: "severe", reason: `Điểm danh bù lần ${i + 1} trong kỳ — vượt ${quota} lần được tha, không tính công` });
    });
    let late = 0;
    let severe = 0;
    let nofb = 0;
    for (const r of mine) {
      const h = r.late_checkin ? lateHours(r) : 0;
      if (r.late_checkin) {
        late++;
        if (h > 48) {
          severe++;
          add(r.id, { level: "severe", reason: `Điểm danh trễ ${Math.round(h)} giờ (quá 48h)` });
        } else add(r.id, { level: "late", reason: `Điểm danh trễ${h ? ` ${Math.max(1, Math.round(h))} giờ` : ""} (sau ngày học)` });
      }
      if (r.status === "completed" && !r.fb_checkin_confirmed) {
        nofb++;
        add(r.id, { level: "nofb", reason: "Chưa gửi điểm danh lên group Messenger" });
      }
    }
    const unpaid = Math.max(0, lateCounted.length - quota);

    const days = allDays.length <= 31 ? allDays : [...new Set(mine.map((r) => r.session_date))];
    const ws = wb.addWorksheet(sheetName(p.teacher_name, used), {
      views: [{ state: "frozen", xSplit: 4, ySplit: 5 }],
    });
    ws.addRow([`GIÁO VIÊN: ${p.teacher_name}`]).font = { bold: true, size: 14 };
    ws.addRow([`Kỳ ${dm(from)}/${from.slice(0, 4)} – ${dm(to)}/${to.slice(0, 4)} · Đơn giá ${rate.toLocaleString("vi-VN")}đ/buổi · Học thử ${TRIAL_SESSION_RATE.toLocaleString("vi-VN")}đ/buổi`]);
    ws.addRow([
      "Ký hiệu: B5 = buổi 5 của khóa · HT = học thử · OFF tính = HS vắng không báo (tính công) · OFF = vắng có báo · Dời = dời lịch · GV vắng",
    ]);
    const legend = ws.addRow(["", "Vàng: trễ ≤48h", "Đỏ: trễ >48h / vượt hạn mức bù", "Cam: chưa gửi group"]);
    legend.getCell(2).fill = solid(FILL.late);
    legend.getCell(3).fill = solid(FILL.severe);
    legend.getCell(4).fill = solid(FILL.nofb);
    [2, 3, 4].forEach((i) => (legend.getCell(i).font = { bold: true }));

    const header = ws.addRow([
      "STT",
      "Phụ huynh",
      "Học viên",
      "Môn",
      ...days.map((d) => `${DAY_LABELS[new Date(`${d}T00:00:00`).getDay()]} ${dm(d)}`),
      "Buổi tính công",
      "Học thử",
      "Vắng có báo",
      "Dời / GV vắng",
      "Vi phạm",
      "Thành tiền",
    ]);
    header.eachCell((c) => {
      c.font = { bold: true };
      c.fill = solid(FILL.head);
      c.border = thin;
      c.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    });
    header.height = 30;

    const groups = new Map<string, { guardian: string; student: string; subject: string; rows: Row[] }>();
    for (const r of mine) {
      const key = `${personKey(r)}|${r.subject}`;
      const gName = r.guardian_name && r.guardian_name.trim() !== r.student_name.trim() ? r.guardian_name : "";
      const g = groups.get(key) ?? { guardian: gName, student: r.student_name, subject: r.subject, rows: [] };
      g.guardian ||= gName;
      g.rows.push(r);
      groups.set(key, g);
    }
    const list = [...groups.values()].sort((a, b) => (a.guardian || a.student).localeCompare(b.guardian || b.student, "vi"));

    let sumPaid = 0;
    let sumTrial = 0;
    let sumMoney = 0;
    let sumViol = 0;
    list.forEach((g, i) => {
      const byDay = new Map<string, Row[]>();
      for (const r of g.rows) byDay.set(r.session_date, [...(byDay.get(r.session_date) ?? []), r]);
      const paid = g.rows.filter((r) => isPaidSession(r) && !r.is_trial).length;
      const trial = g.rows.filter((r) => isPaidSession(r) && r.is_trial).length;
      const off = g.rows.filter((r) => r.status === "student_absent" && !r.counts_as_used).length;
      const other = g.rows.filter((r) => r.status === "rescheduled" || r.status === "teacher_absent").length;
      const viol = g.rows.filter((r) => violations.has(r.id)).length;
      const money = paid * rate + trial * TRIAL_SESSION_RATE;
      sumPaid += paid;
      sumTrial += trial;
      sumMoney += money;
      sumViol += viol;
      const row = ws.addRow([
        i + 1,
        g.guardian,
        g.student,
        g.subject,
        ...days.map((d) => (byDay.get(d) ?? []).map((r) => label(r, numbers.get(r.id))).join(" + ")),
        paid,
        trial,
        off,
        other,
        viol || "",
        money,
      ]);
      row.eachCell({ includeEmpty: true }, (c) => (c.border = thin));
      days.forEach((d, k) => {
        const list = byDay.get(d);
        if (!list) return;
        const cell = row.getCell(5 + k);
        cell.alignment = { horizontal: "center" };
        const vs = list.flatMap((r) => violations.get(r.id) ?? []);
        if (vs.length) {
          const level = vs.some((v) => v.level === "severe") ? "severe" : vs.some((v) => v.level === "late") ? "late" : "nofb";
          cell.fill = solid(FILL[level]);
          cell.font = { bold: true, color: { argb: level === "severe" ? "FFB42318" : "FF7A4A00" } };
          cell.note = vs.map((v) => `• ${v.reason}`).join("\n");
        } else {
          const r = list[0];
          cell.fill = solid(r.status === "completed" ? (r.is_trial ? FILL.trial : FILL.paid) : FILL.off);
        }
      });
      if (viol) {
        const c = row.getCell(5 + days.length + 4);
        c.font = { bold: true, color: { argb: "FFB42318" } };
      }
      row.getCell(5 + days.length + 5).numFmt = "#,##0";
    });

    const blanks = days.map(() => "");
    const totalRow = (label2: string, money: number | string, extra: (string | number)[] = ["", "", "", "", ""]) => {
      const r = ws.addRow(["", label2, "", "", ...blanks, ...extra, money]);
      r.eachCell({ includeEmpty: true }, (c) => {
        c.fill = solid(FILL.total);
        c.font = { bold: true };
        c.border = thin;
      });
      r.getCell(5 + days.length + 5).numFmt = "#,##0";
    };
    totalRow("TỔNG", sumMoney, [sumPaid, sumTrial, "", "", sumViol || ""]);
    if (p.late_deduction) totalRow(`Trừ điểm danh bù vượt hạn mức (${p.unpaid_late_sessions} buổi)`, -p.late_deduction);
    if (p.adjustment_total) totalRow("Thưởng / tip / phụ cấp", p.adjustment_total);
    totalRow("THỰC NHẬN", p.total_pay);

    ws.getColumn(1).width = 5;
    ws.getColumn(2).width = 24;
    ws.getColumn(3).width = 28;
    ws.getColumn(4).width = 11;
    days.forEach((_, k) => (ws.getColumn(5 + k).width = 9));
    for (let k = 0; k < 6; k++) ws.getColumn(5 + days.length + k).width = k === 5 ? 14 : 10;

    const s = summary.addRow([
      p.teacher_name,
      p.completed_sessions,
      p.trial_sessions,
      rate,
      late,
      severe,
      unpaid,
      nofb,
      p.late_deduction,
      p.adjustment_total,
      p.total_pay,
    ]);
    s.eachCell({ includeEmpty: true }, (c) => (c.border = thin));
    [4, 9, 10, 11].forEach((i) => (s.getCell(i).numFmt = "#,##0"));
    if (late || nofb) [5, 6, 7, 8].forEach((i) => s.getCell(i).value && (s.getCell(i).font = { bold: true, color: { argb: "FFB42318" } }));
  }

  return Buffer.from(await wb.xlsx.writeBuffer());
}
