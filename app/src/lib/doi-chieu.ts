import { db } from "./db";
import { computePayroll, getPackageProgressForClasses, listAttendance, sessionNumberMap } from "./queries";
import { ATTENDANCE_STATUS_LABELS, DAY_LABELS, TRIAL_SESSION_RATE, isPaidSession, payForDuration, personKey, type ClassRow } from "./types";

/** Một ô CSV, giữ nguyên dấu phẩy / xuống dòng bên trong. */
const cell = (v: string | number | null | undefined) => `"${(v == null ? "" : String(v)).replace(/"/g, '""')}"`;
const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/**
 * File đối chiếu điểm danh: gom theo giáo viên → từng khách (mỗi khách là một
 * nhóm Messenger), mỗi buổi một dòng, có cột tính công / đã đăng Messenger /
 * link nhóm, và 3 cột trống để giáo viên và giáo vụ tick khi soát. Cuối mỗi
 * khách có dòng cộng; cuối mỗi giáo viên có tổng khớp với bảng lương.
 */
export function buildReconcileCsv(
  from: string,
  to: string,
  teacherId?: number,
  /** Giáo vụ soát buổi, không cần thấy tiền công. */
  withMoney = true
): string {
  const all = listAttendance({ teacherId, from, to });
  const classIds = [...new Set(all.map((a) => a.class_id))];
  const classes = new Map<number, ClassRow>(
    classIds.length
      ? (
          db.prepare(`SELECT * FROM classes WHERE id IN (${classIds.map(() => "?").join(",")})`).all(...classIds) as ClassRow[]
        ).map((c) => [c.id, c])
      : []
  );
  const numbers = sessionNumberMap(classIds);
  const progress = getPackageProgressForClasses([...classes.values()]);
  const payroll = new Map(computePayroll(from, to).map((p) => [p.teacher_id, p]));

  const header = [
    "Giáo viên",
    "Khách / Phụ huynh",
    "Học viên",
    "Mã HV",
    "Môn",
    "Ngày",
    "Thứ",
    "Giờ học",
    "Kết quả",
    "Buổi thứ",
    "Tính công",
    "Tiền công",
    "Đã đăng Messenger",
    "Nội dung bài học",
    "Ghi chú",
    "Link nhóm Messenger",
    "GV xác nhận (✓/✗)",
    "Khớp Messenger (✓/✗)",
    "Ghi chú đối chiếu",
  ];
  const MONEY = header.indexOf("Tiền công");
  const lines: (string | number)[][] = [header];
  // Dòng buổi học (đánh STT); dòng cộng / tổng / trống thì để trống ô STT.
  const sessionRows = new Set<(string | number)[]>();

  // Giáo viên → khách → các buổi.
  const byTeacher = new Map<number, { name: string; customers: Map<string, typeof all> }>();
  for (const a of all) {
    const c = classes.get(a.class_id);
    const t = byTeacher.get(a.teacher_id) ?? { name: a.teacher_name, customers: new Map() };
    const key = c?.package_id ? `p${c.package_id}` : `${personKey(a)}|${c?.subject ?? ""}`;
    t.customers.set(key, [...(t.customers.get(key) ?? []), a]);
    byTeacher.set(a.teacher_id, t);
  }

  for (const [tid, t] of [...byTeacher].sort((x, y) => x[1].name.localeCompare(y[1].name, "vi"))) {
    const rate = payroll.get(tid)?.pay_per_session ?? 0;
    let paid = 0;
    let trials = 0;
    const customers = [...t.customers.values()].sort((x, y) => {
      const nx = classes.get(x[0].class_id)?.guardian_name || x[0].student_name;
      const ny = classes.get(y[0].class_id)?.guardian_name || y[0].student_name;
      return nx.localeCompare(ny, "vi");
    });
    for (const sessions of customers) {
      sessions.sort((x, y) => x.session_date.localeCompare(y.session_date));
      const c0 = classes.get(sessions[0].class_id);
      const customer = c0?.guardian_name || sessions[0].student_name;
      const student = c0?.guardian_name ? sessions[0].student_name : "";
      const pkg = c0?.package_id ? progress.get(c0.package_id) : undefined;
      let cPaid = 0;
      let noMess = 0;
      for (const a of sessions) {
        const c = classes.get(a.class_id);
        const counted = isPaidSession(a);
        if (counted) {
          if (a.is_trial) trials++;
          else paid++;
          cPaid++;
        }
        const posted = a.status === "completed" ? (a.fb_checkin_confirmed ? "Đã đăng" : "CHƯA ĐĂNG") : "";
        if (posted === "CHƯA ĐĂNG") noMess++;
        const no = a.is_trial ? "Học thử" : numbers.get(a.id);
        const result =
          a.status === "student_absent"
            ? a.counts_as_used
              ? "HV vắng · tính buổi"
              : "HV vắng · không tính"
            : ATTENDANCE_STATUS_LABELS[a.status];
        const row: (string | number)[] = [
            t.name,
            customer,
            student,
            c?.code ?? "",
            c?.subject ?? "",
            dmy(a.session_date),
            DAY_LABELS[new Date(`${a.session_date}T00:00:00`).getDay()],
            c?.start_time ?? "",
            result,
            no != null ? (pkg && !a.is_trial ? `${no}/${pkg.total}` : no) : "",
            counted ? "Có" : "Không",
            counted ? (a.is_trial ? TRIAL_SESSION_RATE : payForDuration(c?.teacher_rate60 || rate, c?.duration_minutes)) : 0,
            posted,
            a.lesson_content ?? "",
            [a.note, a.rescheduled_to_date ? `Học bù ${dmy(a.rescheduled_to_date)} ${a.rescheduled_to_time ?? ""}` : ""]
              .filter(Boolean)
              .join(" · "),
            c?.messenger_url ?? "",
            "",
            "",
            "",
          ];
        sessionRows.add(row);
        lines.push(row);
      }
      lines.push(
        [
          "",
          `→ Cộng ${customer}`,
          "",
          "",
          "",
          "",
          "",
          "",
          `${sessions.length} buổi ghi nhận`,
          "",
          `${cPaid} buổi tính công`,
          "",
          noMess ? `${noMess} buổi chưa đăng Mess` : "Đủ",
        ]
      );
    }
    const p = payroll.get(tid);
    lines.push(
      [
        `TỔNG ${t.name}`,
        `${paid} buổi chính + ${trials} buổi thử`,
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        p?.total_pay ?? paid * rate + trials * TRIAL_SESSION_RATE,
        p && p.unpaid_late_sessions > 0 ? `Đã trừ ${p.unpaid_late_sessions} buổi điểm danh bù quá hạn mức` : "",
        p && p.adjustment_total ? `Thưởng / phụ cấp: ${p.adjustment_total}` : "",
      ]
    );
    lines.push([]);
  }
  let stt = 0;
  const out = lines.map((row, i) => {
    const r = withMoney ? row : row.filter((_, k) => k !== MONEY);
    if (!r.length) return "";
    const lead = i === 0 ? "STT" : sessionRows.has(row) ? ++stt : "";
    return [lead, ...r].map(cell).join(",");
  });
  return "\uFEFF" + out.join("\n") + "\n";
}

export interface ReconcileSummary {
  teacherId: number;
  name: string;
  sessions: number;
  paid: number;
  absentCounted: number;
  noMess: number;
  confirm: { status: string; note: string | null; at: string } | null;
}

/** Tổng quan đối chiếu từng giáo viên trong khoảng ngày (trang Đối chiếu điểm danh). */
export function reconcileSummary(from: string, to: string, period: string): ReconcileSummary[] {
  const all = listAttendance({ from, to });
  const map = new Map<number, ReconcileSummary>();
  for (const a of all) {
    const s =
      map.get(a.teacher_id) ??
      ({ teacherId: a.teacher_id, name: a.teacher_name, sessions: 0, paid: 0, absentCounted: 0, noMess: 0, confirm: null } as ReconcileSummary);
    s.sessions++;
    if (isPaidSession(a)) s.paid++;
    if (a.status === "student_absent" && a.counts_as_used) s.absentCounted++;
    if (a.status === "completed" && !a.fb_checkin_confirmed) s.noMess++;
    map.set(a.teacher_id, s);
  }
  for (const s of map.values()) s.confirm = latestConfirmation(s.teacherId, period);
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "vi"));
}

export function latestConfirmation(teacherId: number, period: string) {
  const r = db
    .prepare(
      "SELECT status, note, created_at FROM payroll_confirmations WHERE teacher_id = ? AND period = ? ORDER BY id DESC LIMIT 1"
    )
    .get(teacherId, period) as { status: string; note: string | null; created_at: string } | undefined;
  return r ? { status: r.status, note: r.note, at: r.created_at } : null;
}
