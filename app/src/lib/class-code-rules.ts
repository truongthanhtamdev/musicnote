/**
 * Quy tắc mã lớp của trung tâm: [chữ môn][năm 2 số][tháng][số thứ tự 3 số],
 * VD G2612005 = Guitar, tháng 12/2026, khách Guitar thứ 5 của tháng.
 * Số thứ tự đếm lại từ 001 mỗi tháng, riêng từng môn.
 */
export const SUBJECT_CODE: Record<string, string> = {
  Guitar: "G",
  Piano: "P",
  Violin: "V",
  "Thanh nhạc": "TN",
  Saxophone: "S",
  "Toán": "T",
  "Tiếng Anh": "TA",
  "Tiếng Việt": "TV",
  "Quảng cáo": "QC",
  "Quay chụp dựng": "QD",
};

/** Môn chưa có chữ riêng. */
export const OTHER_SUBJECT_CODE = "X";

/** Trước 12/2026, file Excel cũ ghi Thanh nhạc là "T"; từ 12/2026 "T" là Toán. */
const OLD_T_BEFORE_YYMM = "2612";

export function codePrefixFor(subject: string): string {
  return SUBJECT_CODE[subject] ?? OTHER_SUBJECT_CODE;
}

/** Đọc bộ môn từ mã lớp ("TN2612001" → Thanh nhạc). */
export function subjectFromCode(code: string): string | null {
  const m = /^([A-Za-z]+)(\d{4})/.exec(code.trim());
  if (!m) return null;
  const prefix = m[1].toUpperCase();
  if (prefix === "T" && m[2] < OLD_T_BEFORE_YYMM) return "Thanh nhạc";
  const hit = Object.entries(SUBJECT_CODE).find(([, p]) => p === prefix);
  return hit ? hit[0] : null;
}
