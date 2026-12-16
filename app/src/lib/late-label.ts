/** Phần dùng được ở cả trình duyệt: kiểu phán quyết điểm danh bù + câu hiển thị. */
export type LateVerdict = {
  /** Trễ bao nhiêu giờ so với 24h00 ngày học. */
  hours: number;
  /** free: được tha · over48: quá 48h · overQuota: vượt hạn mức tháng. */
  verdict: "free" | "over48" | "overQuota";
  /** Lần quên thứ mấy trong tháng (chỉ đếm lần trong 48h). */
  nth: number;
  quota: number;
};

export function lateLabel(v: LateVerdict): string {
  const h = v.hours < 1 ? "dưới 1 giờ" : `${Math.round(v.hours)} giờ`;
  if (v.verdict === "over48") return `Điểm danh bù trễ ${h} — quá 48h, không tính công`;
  if (v.verdict === "overQuota") return `Quên điểm danh lần ${v.nth}/tháng — vượt ${v.quota} tiết, không tính công`;
  return `Điểm danh bù trễ ${h} · lần ${v.nth}/${v.quota} trong tháng (không trừ)`;
}
