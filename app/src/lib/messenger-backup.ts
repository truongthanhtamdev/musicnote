/**
 * Tin điểm danh gửi vào nhóm lớp (Zalo / Messenger). Không đụng database —
 * dùng được cả ở máy chủ lẫn trình duyệt.
 *
 * Buổi đã học theo mẫu chung của trung tâm:
 *   Điểm danh: Buổi 1 - Khóa 1: 17/05/2025
 *   1. Nội dung:
 *      • Lý thuyết cách nhìn và đọc TAB…
 *      • Học bài…
 *   2. BTVN: luyện ngón 10 phút/ngày
 *   3. Nhận xét: con tập trung tốt…
 *   4. Mục tiêu tiếp theo: …
 * Mỗi dòng giáo viên gõ là một gạch đầu dòng; mục chỉ có một dòng thì viết
 * liền sau dấu hai chấm. Mục để trống thì bỏ qua (trừ Nội dung). Ghi chú nội
 * bộ không bao giờ đưa vào.
 */

/** Tách các dòng giáo viên gõ, bỏ dấu đầu dòng có sẵn ("-", "*", "•"). */
function lines(text: string | undefined): string[] {
  return (text ?? "")
    .split(/\r?\n/)
    .map((l) => l.trim().replace(/^[-*•+]\s*/, ""))
    .filter(Boolean);
}

function section(n: number, title: string, body: string[]): string {
  if (body.length <= 1) return `${n}. ${title}: ${body[0] ?? "…"}`;
  return `${n}. ${title}:\n${body.map((l) => `   • ${l}`).join("\n")}`;
}

export function buildBackupMessage(o: {
  studentName: string;
  sessionDate: string;
  status: string;
  statusLabel: string;
  sessionNumber: string;
  /** Khóa đang học (khách đăng ký tới khóa thứ mấy). */
  course?: number | string;
  lessonContent: string;
  studentComment?: string;
  homework?: string;
  nextGoal?: string;
  rescheduledDate: string;
  rescheduledTime: string;
  /** HV vắng không phép (tính buổi): tin vẫn ghi buổi thứ mấy. */
  countsAsUsed?: boolean;
}): string {
  const [y, m, d] = o.sessionDate.split("-");
  const date = `${d}/${m}/${y}`;
  const buoi = o.sessionNumber === "0" ? "Buổi học thử" : o.sessionNumber ? `Buổi ${o.sessionNumber}` : "";
  const khoa = o.course && o.sessionNumber !== "0" ? `Khóa ${o.course}` : "";
  const head = [buoi, khoa].filter(Boolean).join(" - ");
  if (o.status === "student_absent" && o.countsAsUsed) {
    return `Điểm danh: ${head ? `${head}: ` : ""}${date} – OFF tính tiết (học viên vắng không báo trước)`;
  }
  if (o.status === "completed") {
    const out = [`Điểm danh: ${head ? `${head}: ` : ""}${date}`];
    const parts: [string, string[]][] = [
      ["Nội dung", lines(o.lessonContent)],
      ["BTVN", lines(o.homework)],
      ["Nhận xét", lines(o.studentComment)],
      ["Mục tiêu tiếp theo", lines(o.nextGoal)],
    ];
    let n = 1;
    for (const [title, body] of parts) {
      if (title !== "Nội dung" && body.length === 0) continue;
      out.push(section(n++, title, body));
    }
    return out.join("\n");
  }
  const out = [`Điểm danh: ${date} – ${o.statusLabel}`];
  if (o.rescheduledDate) {
    const [ry, rm, rd] = o.rescheduledDate.split("-");
    out.push(`Học bù: ${rd}/${rm}/${ry}${o.rescheduledTime ? ` lúc ${o.rescheduledTime}` : ""}`);
  }
  return out.join("\n");
}
