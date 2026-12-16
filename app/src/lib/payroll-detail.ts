import { db } from "./db";
import { computePayroll, sessionNumberMap } from "./queries";
import { DAY_LABELS, TRIAL_SESSION_RATE, isPaidSession, personKey } from "./types";

/**
 * Bảng chấm công chi tiết để đối chiếu với giáo viên: mỗi giáo viên một khối,
 * mỗi học viên (phụ huynh + bé) một dòng, các buổi trong kỳ xếp theo cột ngang
 * (mỗi cột một ngày). Ô ghi số buổi của khóa ("B5"), "Thử", "OFF"… để nhìn là
 * biết buổi nào tính công, buổi nào không.
 */

interface Row {
  id: number;
  class_id: number;
  teacher_id: number;
  session_date: string;
  status: string;
  is_trial: number;
  counts_as_used: number;
  rescheduled_to_date: string | null;
  student_name: string;
  guardian_name: string | null;
  student_user_id: number | null;
  subject: string;
}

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

function cell(r: Row, n: number | undefined): string {
  if (r.status === "completed") return r.is_trial ? "Thử" : n ? `B${n}` : "Dạy";
  if (r.status === "student_absent") return r.counts_as_used ? `${n ? `B${n} ` : ""}OFF tính` : "OFF";
  if (r.status === "teacher_absent") return "GV vắng";
  if (r.status === "rescheduled") return r.rescheduled_to_date ? `Dời→${dm(r.rescheduled_to_date)}` : "Dời";
  return r.status;
}

const q = (v: string | number) => {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function payrollDetailCsv(from: string, to: string, onlyTeacherId?: number): string {
  const rows = db
    .prepare(
      `SELECT a.id, a.class_id, a.teacher_id, a.session_date, a.status, a.is_trial, a.counts_as_used, a.rescheduled_to_date,
              c.student_name, c.guardian_name, c.student_user_id, c.subject
         FROM attendance a JOIN classes c ON c.id = a.class_id
        WHERE a.session_date >= ? AND a.session_date <= ?
        ORDER BY a.session_date, a.id`
    )
    .all(from, to) as Row[];
  const numbers = sessionNumberMap([...new Set(rows.map((r) => r.class_id))]);
  const payroll = computePayroll(from, to);

  const allDays = daysBetween(from, to);
  const lines: string[] = [];
  lines.push(q(`BẢNG CHẤM CÔNG CHI TIẾT ${dm(from)}/${from.slice(0, 4)} – ${dm(to)}/${to.slice(0, 4)}`));
  lines.push(
    q("Ký hiệu: B5 = buổi 5 của khóa (tính công) · Thử = học thử · OFF tính = HS vắng không báo (tính buổi, tính công) · OFF = HS vắng có báo (không tính) · Dời = dời lịch (không tính) · GV vắng (không tính)")
  );
  lines.push("");

  for (const p of payroll) {
    if (onlyTeacherId && p.teacher_id !== onlyTeacherId) continue;
    const mine = rows.filter((r) => r.teacher_id === p.teacher_id);
    if (!mine.length) continue;
    // Kỳ dài hơn một tháng thì chỉ giữ những ngày có buổi, khỏi kéo quá dài.
    const days = allDays.length <= 31 ? allDays : [...new Set(mine.map((r) => r.session_date))];
    const rate = p.pay_per_session || 0;

    const groups = new Map<string, { guardian: string; student: string; subject: string; rows: Row[] }>();
    for (const r of mine) {
      const key = `${personKey(r)}|${r.subject}`;
      const g = groups.get(key) ?? {
        guardian: r.guardian_name && r.guardian_name.trim() !== r.student_name.trim() ? r.guardian_name : "",
        student: r.student_name,
        subject: r.subject,
        rows: [],
      };
      g.guardian ||= r.guardian_name && r.guardian_name.trim() !== r.student_name.trim() ? r.guardian_name : "";
      g.rows.push(r);
      groups.set(key, g);
    }
    const list = [...groups.values()].sort((a, b) =>
      (a.guardian || a.student).localeCompare(b.guardian || b.student, "vi")
    );

    lines.push([q(`GIÁO VIÊN: ${p.teacher_name}`), q(`Đơn giá: ${rate.toLocaleString("vi-VN")}đ/buổi`), q(`Học thử: ${TRIAL_SESSION_RATE.toLocaleString("vi-VN")}đ/buổi`)].join(","));
    lines.push(
      [
        "STT",
        "Phụ huynh",
        "Học viên",
        "Môn",
        ...days.map((d) => `${DAY_LABELS[new Date(`${d}T00:00:00`).getDay()]} ${dm(d)}`),
        "Buổi tính công",
        "Học thử",
        "HS vắng có báo",
        "Dời / GV vắng",
        "Thành tiền",
      ]
        .map(q)
        .join(",")
    );
    let sumPaid = 0;
    let sumTrial = 0;
    let sumMoney = 0;
    list.forEach((g, i) => {
      const byDay = new Map<string, string[]>();
      for (const r of g.rows) {
        const v = cell(r, numbers.get(r.id));
        byDay.set(r.session_date, [...(byDay.get(r.session_date) ?? []), v]);
      }
      const paid = g.rows.filter((r) => isPaidSession(r) && !r.is_trial).length;
      const trial = g.rows.filter((r) => isPaidSession(r) && r.is_trial).length;
      const off = g.rows.filter((r) => r.status === "student_absent" && !r.counts_as_used).length;
      const other = g.rows.filter((r) => r.status === "rescheduled" || r.status === "teacher_absent").length;
      const money = paid * rate + trial * TRIAL_SESSION_RATE;
      sumPaid += paid;
      sumTrial += trial;
      sumMoney += money;
      lines.push(
        [i + 1, g.guardian, g.student, g.subject, ...days.map((d) => (byDay.get(d) ?? []).join(" + ")), paid, trial, off, other, money]
          .map(q)
          .join(",")
      );
    });
    const blank = days.map(() => "");
    lines.push(["", q("TỔNG"), "", "", ...blank, sumPaid, sumTrial, "", "", sumMoney].join(","));
    if (p.late_deduction) {
      lines.push(["", q(`Trừ điểm danh bù vượt hạn mức (${p.unpaid_late_sessions} buổi)`), "", "", ...blank, "", "", "", "", -p.late_deduction].join(","));
    }
    if (p.adjustment_total) {
      lines.push(["", q("Thưởng / tip / phụ cấp"), "", "", ...blank, "", "", "", "", p.adjustment_total].join(","));
    }
    lines.push(["", q("THỰC NHẬN"), "", "", ...blank, "", "", "", "", p.total_pay].join(","));
    lines.push("");
  }
  return "﻿" + lines.join("\n") + "\n";
}
