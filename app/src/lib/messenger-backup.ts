/**
 * Tin điểm danh gửi vào nhóm lớp (Zalo / Messenger). Không đụng database —
 * dùng được cả ở máy chủ lẫn trình duyệt.
 *
 * Buổi đã học theo mẫu chung của trung tâm:
 *   (Buổi 9 – 17/12/2026) 🌷 1. NỘI DUNG BUỔI HỌC
 *   …
 *   🎉 2. NHẬN XÉT
 *   …
 *   🎉 3. BÀI TẬP VỀ NHÀ
 *   …
 *   🎉 4. MỤC TIÊU TIẾP THEO
 *   …
 * Mục nào giáo viên để trống thì bỏ qua. Ghi chú nội bộ không bao giờ đưa vào.
 */
export function buildBackupMessage(o: {
  studentName: string;
  sessionDate: string;
  status: string;
  statusLabel: string;
  sessionNumber: string;
  lessonContent: string;
  studentComment?: string;
  homework?: string;
  nextGoal?: string;
  rescheduledDate: string;
  rescheduledTime: string;
}): string {
  const [y, m, d] = o.sessionDate.split("-");
  const date = `${d}/${m}/${y}`;
  if (o.status === "completed") {
    const buoi =
      o.sessionNumber === "0" ? "Buổi học thử" : o.sessionNumber ? `Buổi ${o.sessionNumber}` : "Buổi học";
    const parts: string[] = [];
    parts.push(`(${buoi} – ${date}) 🌷 1. NỘI DUNG BUỔI HỌC\n\n${o.lessonContent.trim() || "…"}`);
    const sections: [string, string | undefined][] = [
      ["NHẬN XÉT", o.studentComment],
      ["BÀI TẬP VỀ NHÀ", o.homework],
      ["MỤC TIÊU TIẾP THEO", o.nextGoal],
    ];
    let n = 2;
    for (const [title, body] of sections) {
      if (!body?.trim()) continue;
      parts.push(`🎉 ${n}. ${title}\n\n${body.trim()}`);
      n++;
    }
    return parts.join("\n\n").replace(/\r\n/g, "\n");
  }
  const lines = [`⚠️ ${o.studentName} – ${date}: ${o.statusLabel}`];
  if (o.rescheduledDate) {
    const [ry, rm, rd] = o.rescheduledDate.split("-");
    lines.push(`Học bù: ${rd}/${rm}/${ry}${o.rescheduledTime ? ` lúc ${o.rescheduledTime}` : ""}`);
  }
  return lines.join("\n");
}
