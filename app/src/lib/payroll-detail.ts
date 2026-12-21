import ExcelJS from "exceljs";
import { db } from "./db";
import { computePayroll, getLateCheckinQuota, sessionNumberMap } from "./queries";
import { lateLabel, lateVerdictsFor } from "./late-rules";
import { DAY_LABELS, TRIAL_SESSION_RATE, durationPayLabel, isPaidSession, parentName, payForDuration, personKey } from "./types";

/**
 * Bảng chấm công chi tiết (Excel): sheet "Tổng hợp" + mỗi giáo viên một sheet.
 * Trong sheet giáo viên: mỗi học viên (phụ huynh + bé) một dòng, các ngày trong
 * kỳ theo cột ngang; ô ghi "B5", "HT" (học thử), "OFF"… Buổi điểm danh SAI QUY ĐỊNH được
 * tô màu + in đậm + có ghi chú (rê chuột vào ô để xem lý do):
 *   - Vàng: quên điểm danh, bù trong 48h và trong hạn mức tháng (không trừ).
 *   - Đỏ: bù quá 48h, hoặc vượt hạn mức tiết/tháng (không tính công).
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
  messenger_url: string | null;
  /** Thời lượng lớp (phút) — lương buổi theo bảng 60/45/30 phút. */
  minutes: number;
  /** Mức lương GV chốt riêng cho lớp (60 phút), nếu có. */
  class_rate: number | null;
}

type Violation = { level: "late" | "severe" | "nofb"; reason: string };

export const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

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

/**
 * Chữ trong ô ngày. "OFF tính tiết" = HV vắng không phép, VẪN tính buổi;
 * "OFF" = HV vắng có phép / dời lịch, KHÔNG tính buổi. Buổi dời: ngày gốc ghi
 * "OFF · học bù dd/mm", ngày dạy bù ghi "B6 học bù".
 */
export function label(
  r: Pick<Row, "status" | "is_trial" | "counts_as_used" | "rescheduled_to_date">,
  n: number | undefined,
  makeup = false
): string {
  if (r.status === "completed") {
    if (r.is_trial) return "HT";
    const base = n ? `B${n}` : "Dạy";
    return makeup ? `${base} học bù` : base;
  }
  if (r.status === "student_absent") return r.counts_as_used ? `${n ? `B${n} ` : ""}OFF tính tiết` : "OFF";
  if (r.status === "teacher_absent") return "GV vắng";
  if (r.status === "rescheduled") return r.rescheduled_to_date ? `OFF · học bù ${dm(r.rescheduled_to_date)}` : "OFF";
  return r.status;
}

/**
 * Buổi nào là buổi HỌC BÙ: buổi đã dạy rơi đúng ngày mà một buổi khác của
 * cùng lớp (hoặc cùng gói) đã được ghi "Dời lịch" sang.
 */
export function makeupSessionIds(rows: { id: number; class_id: number; session_date: string; status: string }[]): Set<number> {
  const out = new Set<number>();
  const done = rows.filter((r) => r.status === "completed");
  if (done.length === 0) return out;
  const classIds = [...new Set(done.map((r) => r.class_id))];
  const marks = classIds.map(() => "?").join(",");
  const pkgOf = new Map<number, number | null>(
    (db.prepare(`SELECT id, package_id FROM classes WHERE id IN (${marks})`).all(...classIds) as {
      id: number;
      package_id: number | null;
    }[]).map((c) => [c.id, c.package_id])
  );
  const pkgs = [...new Set([...pkgOf.values()].filter((v): v is number => !!v))];
  const moved = db
    .prepare(
      `SELECT a.class_id, c.package_id, a.rescheduled_to_date AS d
         FROM attendance a JOIN classes c ON c.id = a.class_id
        WHERE a.status = 'rescheduled' AND a.rescheduled_to_date IS NOT NULL
          AND (a.class_id IN (${marks})${pkgs.length ? ` OR c.package_id IN (${pkgs.map(() => "?").join(",")})` : ""})`
    )
    .all(...classIds, ...pkgs) as { class_id: number; package_id: number | null; d: string }[];
  const keys = new Set<string>();
  for (const m of moved) {
    keys.add(`c${m.class_id}|${m.d}`);
    if (m.package_id) keys.add(`p${m.package_id}|${m.d}`);
  }
  for (const r of done) {
    const pkg = pkgOf.get(r.class_id);
    if (keys.has(`c${r.class_id}|${r.session_date}`) || (pkg && keys.has(`p${pkg}|${r.session_date}`))) out.add(r.id);
  }
  return out;
}

export const FILL = {
  paid: "FFDFF3EA",
  makeup: "FFEDE4FB",
  trial: "FFE3F2FD",
  off: "FFF3F4F6",
  late: "FFFFE58F",
  severe: "FFF8B4B4",
  nofb: "FFFFD8A8",
  head: "FFE8EEF5",
  total: "FFFFF3E0",
};
export const solid = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
export const thin: Partial<ExcelJS.Borders> = {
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

/** Cột ngày đầu tiên (A STT · B Phụ huynh · C Học viên · D Nhóm học · E Môn). */
const D0 = 6;

function httpUrl(raw: string | null | undefined): string {
  const v = (raw || "").trim();
  return /^https?:\/\//i.test(v) ? v : "";
}

function groupLabel(url: string): string {
  if (/zalo\.me/i.test(url)) return "Nhóm Zalo";
  if (/m\.me|messenger\.com|facebook\.com/i.test(url)) return "Nhóm Messenger";
  return "Mở nhóm";
}

export async function payrollDetailXlsx(from: string, to: string, onlyTeacherId?: number): Promise<Buffer> {
  const rows = db
    .prepare(
      `SELECT a.id, a.class_id, a.teacher_id, a.session_date, a.status, a.is_trial, a.counts_as_used, a.late_checkin,
              a.fb_checkin_confirmed, a.created_at, a.rescheduled_to_date,
              c.student_name, c.guardian_name, c.student_user_id, c.subject, c.messenger_url, COALESCE(c.duration_minutes, 60) AS minutes, c.teacher_rate60 AS class_rate
         FROM attendance a JOIN classes c ON c.id = a.class_id
        WHERE a.session_date >= ? AND a.session_date <= ?
        ORDER BY a.session_date, a.id`
    )
    .all(from, to) as Row[];
  const numbers = sessionNumberMap([...new Set(rows.map((r) => r.class_id))]);
  const makeups = makeupSessionIds(rows);
  const payroll = computePayroll(from, to).filter((p) => !onlyTeacherId || p.teacher_id === onlyTeacherId);
  const quota = getLateCheckinQuota();
  const allDays = daysBetween(from, to);

  const wb = new ExcelJS.Workbook();
  wb.creator = "Piano Guitar Đệm Hát";
  const summary = wb.addWorksheet("Tổng hợp", { views: [{ state: "frozen", ySplit: 4 }] });
  summary.addRow([`BẢNG CHẤM CÔNG ${dm(from)}/${from.slice(0, 4)} – ${dm(to)}/${to.slice(0, 4)}`]).font = { bold: true, size: 14 };
  summary.addRow([`Mỗi giáo viên một sheet. Ô tô màu = điểm danh sai quy định (vàng: quên điểm danh, bù trong 48h, trong hạn ${quota} tiết/tháng — không trừ · đỏ: bù quá 48h hoặc vượt ${quota} tiết/tháng — không tính công · cam: chưa gửi group).`]);
  summary.addRow([]);
  const sh = summary.addRow([
    "STT",
    "Giáo viên",
    "Buổi tính công",
    "Học thử",
    "Đơn giá 60 phút",
    "Quên điểm danh (bù)",
    "Bù quá 48h",
    "Không tính công (quá 48h / vượt hạn mức)",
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
  summary.columns.forEach((col, i) => (col.width = i === 0 ? 6 : i === 1 ? 28 : 16));
  let summaryNo = 0;

  const used = new Set<string>(["tổng hợp"]);
  for (const p of payroll) {
    const mine = rows.filter((r) => r.teacher_id === p.teacher_id);
    if (!mine.length) continue;
    const rate = p.pay_per_session || 0;

    // Vi phạm từng buổi — cùng quy định với bảng lương (lib/late-rules.ts):
    // quên điểm danh tối đa `quota` tiết/tháng, bù trong 48h thì không trừ.
    const violations = new Map<number, Violation[]>();
    const add = (id: number, v: Violation) => violations.set(id, [...(violations.get(id) ?? []), v]);
    const verdicts = lateVerdictsFor(mine, quota);
    let late = 0;
    let severe = 0;
    let unpaid = 0;
    let nofb = 0;
    for (const r of mine) {
      if (r.late_checkin) {
        late++;
        const v = verdicts.get(r.id);
        if (v && v.verdict !== "free") {
          unpaid++;
          if (v.verdict === "over48") severe++;
          add(r.id, { level: "severe", reason: lateLabel(v) });
        } else if (v) add(r.id, { level: "late", reason: lateLabel(v) });
        else add(r.id, { level: "late", reason: "Điểm danh bù (sau ngày học)" });
      }
      if (r.status === "completed" && !r.fb_checkin_confirmed) {
        nofb++;
        add(r.id, { level: "nofb", reason: "Chưa gửi điểm danh lên group Messenger" });
      }
    }

    const days = allDays.length <= 31 ? allDays : [...new Set(mine.map((r) => r.session_date))];
    const ws = wb.addWorksheet(sheetName(p.teacher_name, used), {
      views: [{ state: "frozen", xSplit: 5, ySplit: 6 }],
    });
    ws.addRow([`GIÁO VIÊN: ${p.teacher_name}`]).font = { bold: true, size: 14 };
    ws.addRow([`Kỳ ${dm(from)}/${from.slice(0, 4)} – ${dm(to)}/${to.slice(0, 4)} · Đơn giá ${rate ? durationPayLabel(rate) : "chưa khai"} · Học thử ${TRIAL_SESSION_RATE.toLocaleString("vi-VN")}đ/buổi`]);
    ws.addRow([
      `Ký hiệu: B5 = buổi 5 của khóa · HT = học thử · B6 học bù = buổi dạy bù (ô tím) · OFF tính tiết = HV vắng không phép (TÍNH tiết) · OFF = HV vắng có phép / dời lịch (KHÔNG tính) · GV vắng = giáo viên vắng · Vi phạm = buổi điểm danh trễ vượt ${quota} lần/tháng hoặc bù quá 48h (không tính công)`,
    ]);
    const legend = ws.addRow(["", "Vàng: bù trong 48h (không trừ)", "Đỏ: không tính công (quá 48h / vượt hạn mức)", "Cam: chưa gửi group"]);
    legend.getCell(2).fill = solid(FILL.late);
    legend.getCell(3).fill = solid(FILL.severe);
    legend.getCell(4).fill = solid(FILL.nofb);
    [2, 3, 4].forEach((i) => (legend.getCell(i).font = { bold: true }));

    // Tiêu đề 2 dòng: nhóm "Tổng tiết học" gồm Tiết học chính · Tiết học bù ·
    // OFF tính tiết · Tổng; các cột còn lại gộp dọc 2 dòng.
    const fixedHead = ["STT", "Phụ huynh", "Học viên", "Link nhóm học", "Môn"];
    const dayHead = days.map((d) => `${DAY_LABELS[new Date(`${d}T00:00:00`).getDay()]} ${dm(d)}`);
    const S0 = D0 + days.length; // cột "Học thử"
    const header = ws.addRow([
      ...fixedHead,
      ...dayHead,
      "Học thử",
      "Tổng tiết học",
      "",
      "",
      "",
      "OFF\n(HV vắng có phép)",
      `Vi phạm\n(trễ quá ${quota} lần)`,
      "Thành tiền",
    ]);
    const header2 = ws.addRow([
      ...fixedHead.map(() => ""),
      ...dayHead.map(() => ""),
      "",
      "Tiết học chính",
      "Tiết học bù",
      "OFF tính tiết\n(HV vắng không phép)",
      "Tổng",
      "",
      "",
      "",
    ]);
    const h1 = header.number;
    for (let c = 1; c <= S0 + 7; c++) {
      if (c >= S0 + 1 && c <= S0 + 4) continue;
      ws.mergeCells(h1, c, h1 + 1, c);
    }
    ws.mergeCells(h1, S0 + 1, h1, S0 + 4);
    for (const hr of [header, header2]) {
      for (let c = 1; c <= S0 + 7; c++) {
        const cell = hr.getCell(c);
        cell.font = { bold: true };
        cell.fill = solid(FILL.head);
        cell.border = thin;
        cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
      }
    }
    header.height = 22;
    header2.height = 34;

    const groups = new Map<string, { guardian: string; student: string; subject: string; group: string; rows: Row[] }>();
    for (const r of mine) {
      const key = `${personKey(r)}|${r.subject}`;
      const gName = parentName(r);
      const g = groups.get(key) ?? { guardian: gName, student: r.student_name, subject: r.subject, group: "", rows: [] };
      if ((r.guardian_name || "").trim()) g.guardian = gName;
      g.group ||= httpUrl(r.messenger_url);
      g.rows.push(r);
      groups.set(key, g);
    }
    // Quản lý theo tên phụ huynh: xếp A→Z theo phụ huynh, các bé cùng nhà nằm liền nhau.
    const list = [...groups.values()].sort(
      (a, b) => a.guardian.localeCompare(b.guardian, "vi") || a.student.localeCompare(b.student, "vi")
    );

    let sumPaid = 0;
    let sumTrial = 0;
    let sumMain = 0;
    let sumMakeup = 0;
    let sumOffPaid = 0;
    let sumOff = 0;
    let sumMoney = 0;
    let sumViol = 0;
    list.forEach((g, i) => {
      const byDay = new Map<string, Row[]>();
      for (const r of g.rows) byDay.set(r.session_date, [...(byDay.get(r.session_date) ?? []), r]);
      const paid = g.rows.filter((r) => isPaidSession(r) && !r.is_trial).length;
      const trial = g.rows.filter((r) => isPaidSession(r) && r.is_trial).length;
      // Tổng (= paid) = tiết học chính + tiết học bù + OFF tính tiết.
      const taught = g.rows.filter((r) => r.status === "completed" && !r.is_trial);
      const makeup = taught.filter((r) => makeups.has(r.id)).length;
      const main = taught.length - makeup;
      const offPaid = g.rows.filter((r) => r.status === "student_absent" && r.counts_as_used && !r.is_trial).length;
      const off = g.rows.filter(
        (r) => (r.status === "student_absent" && !r.counts_as_used) || r.status === "rescheduled"
      ).length;
      // Vi phạm: chỉ buổi điểm danh trễ KHÔNG được tính công — từ lần thứ
      // quota+1 trong tháng, hoặc bù quá 48h (ô đỏ). Trễ trong hạn mức (ô vàng)
      // và chưa gửi group (ô cam) chỉ tô màu, không đếm.
      const viol = g.rows.filter((r) => violations.get(r.id)?.some((v) => v.level === "severe")).length;
      const money =
        g.rows.filter((r) => isPaidSession(r) && !r.is_trial).reduce((s, r) => s + payForDuration(r.class_rate || rate, r.minutes), 0) +
        trial * TRIAL_SESSION_RATE;
      sumPaid += paid;
      sumTrial += trial;
      sumMain += main;
      sumMakeup += makeup;
      sumOffPaid += offPaid;
      sumOff += off;
      sumMoney += money;
      sumViol += viol;
      const row = ws.addRow([
        i + 1,
        g.guardian,
        g.student,
        g.group ? { text: groupLabel(g.group), hyperlink: g.group } : "–",
        g.subject,
        ...days.map((d) => (byDay.get(d) ?? []).map((r) => label(r, numbers.get(r.id), makeups.has(r.id))).join(" + ")),
        trial,
        main,
        makeup,
        offPaid,
        paid,
        off,
        viol || "",
        money,
      ]);
      row.eachCell({ includeEmpty: true }, (c) => (c.border = thin));
      const gc = row.getCell(4);
      if (g.group) gc.font = { color: { argb: "FF1D4ED8" }, underline: true };
      else gc.alignment = { horizontal: "center" };
      days.forEach((d, k) => {
        const list = byDay.get(d);
        if (!list) return;
        const cell = row.getCell(D0 + k);
        cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
        const vs = list.flatMap((r) => violations.get(r.id) ?? []);
        if (vs.length) {
          const level = vs.some((v) => v.level === "severe") ? "severe" : vs.some((v) => v.level === "late") ? "late" : "nofb";
          cell.fill = solid(FILL[level]);
          cell.font = { bold: true, color: { argb: level === "severe" ? "FFB42318" : "FF7A4A00" } };
          cell.note = vs.map((v) => `• ${v.reason}`).join("\n");
        } else {
          const r = list[0];
          cell.fill = solid(
            r.status === "completed"
              ? r.is_trial
                ? FILL.trial
                : makeups.has(r.id)
                  ? FILL.makeup
                  : FILL.paid
              : r.status === "student_absent" && r.counts_as_used
                ? FILL.paid // OFF không phép: vẫn tính buổi
                : FILL.off
          );
        }
      });
      if (viol) {
        const c = row.getCell(D0 + days.length + 6);
        c.font = { bold: true, color: { argb: "FFB42318" } };
      }
      row.getCell(D0 + days.length + 4).font = { bold: true };
      row.getCell(D0 + days.length + 7).numFmt = "#,##0";
    });

    const blanks = days.map(() => "");
    const totalRow = (label2: string, money: number | string, extra: (string | number)[] = ["", "", "", "", "", "", ""]) => {
      const r = ws.addRow(["", label2, "", "", "", ...blanks, ...extra, money]);
      r.eachCell({ includeEmpty: true }, (c) => {
        c.fill = solid(FILL.total);
        c.font = { bold: true };
        c.border = thin;
      });
      r.getCell(D0 + days.length + 7).numFmt = "#,##0";
    };
    totalRow("TỔNG", sumMoney, [sumTrial, sumMain, sumMakeup, sumOffPaid, sumPaid, sumOff, sumViol || ""]);
    if (p.late_deduction) totalRow(`Trừ buổi bù không tính công (quá 48h / vượt hạn mức): ${p.unpaid_late_sessions} buổi`, -p.late_deduction);
    if (p.adjustment_total) totalRow("Thưởng / tip / phụ cấp", p.adjustment_total);
    totalRow("THỰC NHẬN", p.total_pay);

    ws.getColumn(1).width = 5;
    ws.getColumn(2).width = 24;
    ws.getColumn(3).width = 28;
    ws.getColumn(4).width = 17;
    ws.getColumn(5).width = 11;
    days.forEach((_, k) => (ws.getColumn(D0 + k).width = 9));
    [9, 12, 11, 20, 9, 18, 11, 14].forEach((w, k) => (ws.getColumn(D0 + days.length + k).width = w));

    const s = summary.addRow([
      ++summaryNo,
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
    // Cột 1 là STT nên các cột số dịch sang phải một cột.
    [5, 10, 11, 12].forEach((i) => (s.getCell(i).numFmt = "#,##0"));
    if (late || nofb) [6, 7, 8, 9].forEach((i) => s.getCell(i).value && (s.getCell(i).font = { bold: true, color: { argb: "FFB42318" } }));
  }

  return Buffer.from(await wb.xlsx.writeBuffer());
}
