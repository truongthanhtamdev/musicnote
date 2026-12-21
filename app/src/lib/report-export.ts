import ExcelJS from "exceljs";
import type { Report } from "./report";

/**
 * Xuất lịch sử học của một học viên (mọi tháng) để gửi phụ huynh:
 *  - CSV: Google Sheets đọc trực tiếp bằng =IMPORTDATA("…/csv") — sheet tự cập
 *    nhật mỗi khi giáo viên điểm danh thêm.
 *  - Excel (.xlsx): tải về, mở bằng Excel hoặc kéo vào Google Drive.
 */
const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const monthOf = (iso: string) => `${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

export const HISTORY_HEAD = ["STT", "Tháng", "Buổi", "Ngày học", "Bài học", "Nhận xét", "Bài tập về nhà", "Ghi chú", "Giáo viên"];

function historyRows(r: Report): string[][] {
  return r.history.map((x, i) => [
    String(i + 1),
    monthOf(x.date),
    x.session ?? "",
    dmy(x.date),
    x.lesson ?? "",
    x.comment ?? "",
    x.homework ?? "",
    x.tag ?? "",
    x.teacher ?? "",
  ]);
}

function infoRows(r: Report): string[][] {
  return [
    ["PIANO GUITAR ĐỆM HÁT — LỊCH SỬ HỌC TẬP"],
    ["Học viên", r.studentName],
    ...(r.guardianName ? [["Phụ huynh", r.guardianName]] : []),
    ["Môn học", r.subject],
    ["Giáo viên", r.teachers.join(", ")],
    ...(r.pkg ? [["Gói học", `Đã học ${r.pkg.used}/${r.pkg.total} buổi · còn ${r.pkg.remaining} buổi`]] : []),
    [],
  ];
}

const q = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

export function reportCsv(r: Report): string {
  return [...infoRows(r), HISTORY_HEAD, ...historyRows(r)].map((row) => row.map(q).join(",")).join("\n") + "\n";
}

export async function reportXlsx(r: Report): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Piano Guitar Đệm Hát";
  const ws = wb.addWorksheet("Lịch sử học", { views: [{ state: "frozen", ySplit: infoRows(r).length + 1 }] });
  for (const row of infoRows(r)) {
    const added = ws.addRow(row);
    if (row.length === 1) added.font = { bold: true, size: 14, color: { argb: "FF142D4B" } };
    else if (row.length) added.getCell(1).font = { bold: true, color: { argb: "FF5B6577" } };
  }
  const head = ws.addRow(HISTORY_HEAD);
  head.eachCell((c) => {
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFC78B4A" } };
    c.alignment = { vertical: "middle" };
  });
  const thin = { style: "thin" as const, color: { argb: "FFD6DDE6" } };
  let lastMonth = "";
  for (const row of historyRows(r)) {
    const added = ws.addRow(row);
    added.eachCell({ includeEmpty: true }, (c) => {
      c.border = { top: thin, left: thin, bottom: thin, right: thin };
      c.alignment = { vertical: "top", wrapText: true };
    });
    // Cột 1 là STT, cột 2 là tháng: tháng mới thì in đậm; cột "Ghi chú" (8) tô cam.
    if (row[1] !== lastMonth) {
      added.getCell(2).font = { bold: true };
      lastMonth = row[1];
    }
    if (row[7]) added.getCell(8).font = { color: { argb: "FFB45309" } };
  }
  [6, 12, 10, 12, 32, 40, 32, 22, 16].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  // In ra giấy: khổ ngang, vừa 1 trang chiều rộng.
  ws.pageSetup = { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
  return Buffer.from(await wb.xlsx.writeBuffer());
}
