import ExcelJS from "exceljs";
import { listAttendance, sessionNumberMap } from "./queries";
import { ATTENDANCE_STATUS_LABELS, type AttendanceStatus } from "./types";
import { todayISO, vnDate } from "./format";

/**
 * Excel "Sổ điểm danh": mỗi buổi điểm danh một dòng. Quản lý tải về, sửa trên
 * file (trạng thái, ngày, nội dung bài, ghi chú…), thêm dòng buổi bị sót hoặc
 * gõ X để xoá buổi trùng, rồi tải lên lại (actions/attendance.ts
 * importAttendanceExcelAction). Cột "ID buổi" là khoá khớp — không sửa.
 */
export const ATT_XLSX_COLUMNS = [
  { key: "stt", header: "STT", width: 6 },
  { key: "id", header: "ID buổi (đừng sửa — dòng mới để trống)", width: 12 },
  { key: "classId", header: "ID lớp (dòng mới bắt buộc)", width: 10 },
  { key: "date", header: "Ngày học (dd/mm/yyyy)", width: 13 },
  { key: "student", header: "Học viên (chỉ xem)", width: 26 },
  { key: "teacher", header: "Giáo viên (chỉ xem)", width: 20 },
  { key: "status", header: "Trạng thái", width: 12 },
  { key: "counts", header: "HS vắng: tính buổi? (Có/Không)", width: 12 },
  { key: "trial", header: "Học thử (x)", width: 8 },
  { key: "number", header: "Buổi thứ (chỉ xem)", width: 8 },
  { key: "content", header: "Nội dung bài học", width: 36 },
  { key: "note", header: "Ghi chú", width: 26 },
  { key: "makeupDate", header: "Ngày học bù (dd/mm/yyyy)", width: 13 },
  { key: "makeupTime", header: "Giờ học bù (VD 19:00)", width: 10 },
  { key: "comment", header: "Nhận xét học viên", width: 30 },
  { key: "homework", header: "Bài tập về nhà", width: 26 },
  { key: "remove", header: "XOÁ (gõ X)", width: 8 },
  { key: "link", header: "Link nhóm (chỉ xem)", width: 30 },
] as const;

export type AttXlsxKey = (typeof ATT_XLSX_COLUMNS)[number]["key"];
export type AttXlsxRow = { row: number } & Record<AttXlsxKey, string>;

/** Kết quả đọc file: xem trước hoặc đã ghi. */
export interface AttendanceExcelReport {
  error?: string;
  dryRun?: boolean;
  rows?: number;
  applied?: number;
  errors?: { row: number; message: string }[];
  changes?: { row: number; id: number | null; name: string; items: string[] }[];
}

const HEADER_ROW = 4;
const col = (key: AttXlsxKey) => ATT_XLSX_COLUMNS.findIndex((c) => c.key === key) + 1;
const READONLY: AttXlsxKey[] = ["stt", "id", "student", "teacher", "number", "link"];
const STATUSES = Object.values(ATTENDANCE_STATUS_LABELS);

export async function attendanceXlsx(filter: {
  from?: string;
  to?: string;
  teacherId?: number;
  status?: string | null;
  /** Lọc một học viên: các buổi trong tuần dùng chung gói (như trang Điểm danh). */
  classIds?: number[];
}): Promise<Buffer> {
  const all = listAttendance({
    teacherId: filter.classIds ? undefined : filter.teacherId,
    from: filter.from,
    to: filter.to,
    classIds: filter.classIds,
  });
  // Cùng bộ lọc trạng thái như trang Điểm danh, để file khớp đúng màn hình.
  const rows = (
    filter.status
      ? all.filter((a) =>
          filter.status === "abnormal"
            ? a.status !== "completed"
            : filter.status === "late"
              ? !!a.late_checkin
              : filter.status === "no_fb"
                ? a.status === "completed" && !a.fb_checkin_confirmed
                : a.status === "completed"
        )
      : all
  ).sort(
    (a, b) =>
      a.teacher_name.localeCompare(b.teacher_name, "vi") ||
      a.student_name.localeCompare(b.student_name, "vi") ||
      a.session_date.localeCompare(b.session_date)
  );
  const numbers = sessionNumberMap([...new Set(all.map((r) => r.class_id))]);

  const wb = new ExcelJS.Workbook();
  wb.creator = "Piano Guitar Đệm Hát";
  const lists = wb.addWorksheet("DanhMuc", { state: "veryHidden" });
  STATUSES.forEach((s, i) => (lists.getCell(i + 1, 1).value = s));

  const ws = wb.addWorksheet("Điểm danh", { views: [{ state: "frozen", xSplit: 5, ySplit: HEADER_ROW }] });
  ws.addRow([
    `SỔ ĐIỂM DANH ${filter.from ? vnDate(filter.from) : ""} → ${filter.to ? vnDate(filter.to) : ""} — ${rows.length} buổi · xuất ngày ${vnDate(todayISO())}`,
  ]).font = { bold: true, size: 13 };
  ws.addRow([
    "Sửa ô trắng rồi tải file lên lại (trang Điểm danh → Sửa bằng Excel). Cột xám chỉ để xem, KHÔNG sửa cột ID buổi. " +
      "Xoá buổi (điểm danh trùng/nhầm): gõ X ở cột XOÁ.",
  ]);
  ws.addRow([
    "Thêm buổi bị sót: thêm dòng mới ở cuối, để trống ID buổi, điền ID lớp (xem ở trang lớp hoặc dòng khác của học viên đó) + Ngày học + Trạng thái. " +
      "Buổi được ghi cho giáo viên đang dạy lớp đó.",
  ]);
  const head = ws.addRow(ATT_XLSX_COLUMNS.map((c) => c.header));
  head.eachCell((c) => {
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF142D4B" } };
    c.alignment = { wrapText: true, vertical: "middle" };
  });
  head.height = 46;
  ATT_XLSX_COLUMNS.forEach((c, i) => (ws.getColumn(i + 1).width = c.width));

  rows.forEach((a, i) => {
    const r = ws.addRow([
      i + 1,
      a.id,
      a.class_id,
      vnDate(a.session_date),
      a.student_name,
      a.teacher_name,
      ATTENDANCE_STATUS_LABELS[a.status],
      a.status === "student_absent" ? (a.counts_as_used ? "Có" : "Không") : "",
      a.is_trial ? "x" : "",
      a.is_trial ? "" : (numbers.get(a.id) ?? ""),
      a.lesson_content ?? "",
      a.note ?? "",
      a.rescheduled_to_date ? vnDate(a.rescheduled_to_date) : "",
      a.rescheduled_to_time ?? "",
      a.student_comment ?? "",
      a.homework ?? "",
      "",
      a.class_messenger_url ?? "",
    ]);
    for (const k of READONLY) {
      r.getCell(col(k)).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEFEDE8" } };
      r.getCell(col(k)).font = { color: { argb: "FF5B6577" } };
    }
    r.getCell(col("remove")).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF4DE" } };
  });

  const last = HEADER_ROW + rows.length + 50;
  for (let n = HEADER_ROW + 1; n <= last; n++) {
    // Ô ngày/giờ để dạng chữ, không thì Excel tự đổi "05/01" thành ngày kiểu Mỹ.
    for (const k of ["date", "makeupDate", "makeupTime"] as const) ws.getCell(n, col(k)).numFmt = "@";
    ws.getCell(n, col("status")).dataValidation = { type: "list", allowBlank: true, formulae: [`DanhMuc!$A$1:$A$${STATUSES.length}`] };
    ws.getCell(n, col("counts")).dataValidation = { type: "list", allowBlank: true, formulae: ['"Có,Không"'] };
    ws.getCell(n, col("trial")).dataValidation = { type: "list", allowBlank: true, formulae: ['"x"'] };
    ws.getCell(n, col("remove")).dataValidation = { type: "list", allowBlank: true, formulae: ['"X"'] };
  }
  ws.eachRow((row) => row.eachCell((cell) => (cell.font = { ...(cell.font ?? {}), name: "Times New Roman" })));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Giá trị ô → chữ. Ô Excel tự đổi thành ngày/giờ thì đổi lại thành "yyyy-mm-dd" / "HH:MM". */
function cellText(v: ExcelJS.CellValue, kind: "text" | "date" | "time" = "text"): string {
  if (v == null) return "";
  if (v instanceof Date) {
    if (kind === "time") return `${pad(v.getUTCHours())}:${pad(v.getUTCMinutes())}`;
    return v.toISOString().slice(0, 10);
  }
  if (typeof v === "number") {
    if (kind === "time" && v > 0 && v < 1) {
      const m = Math.round(v * 24 * 60);
      return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
    }
    return String(v);
  }
  if (typeof v === "object") {
    if ("text" in v && typeof v.text === "string") return v.text.trim();
    if ("hyperlink" in v && typeof v.hyperlink === "string") return v.hyperlink.trim();
    if ("result" in v) return v.result == null ? "" : cellText(v.result as ExcelJS.CellValue, kind);
    if ("richText" in v && Array.isArray(v.richText)) return v.richText.map((t) => t.text).join("").trim();
  }
  return String(v).trim();
}

/** "22/12/2026", "2/1/2026", "2026-12-22" → "2026-12-22"; sai → null. Trống → "". */
export function parseSheetDate(raw: string): string | null {
  const s = raw.trim();
  if (!s) return "";
  let y: number, m: number, d: number;
  let hit = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (hit) [y, m, d] = [Number(hit[1]), Number(hit[2]), Number(hit[3])];
  else if ((hit = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(s))) {
    [d, m, y] = [Number(hit[1]), Number(hit[2]), Number(hit[3])];
    if (y < 100) y += 2000;
  } else return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** "19:00", "19h", "7h30", "19.30" → "19:00"/"07:30"; sai → null. Trống → "". */
export function parseSheetTime(raw: string): string | null {
  const s = raw.trim().toLowerCase();
  if (!s) return "";
  const hit = /^(\d{1,2})\s*(?:[:h.]\s*(\d{1,2})?)?\s*$/.exec(s);
  if (!hit) return null;
  const h = Number(hit[1]);
  const m = Number(hit[2] ?? 0);
  if (h > 23 || m > 59) return null;
  return `${pad(h)}:${pad(m)}`;
}

/** Chữ trong ô Trạng thái → mã trạng thái ("Đã dạy" → completed). */
export function parseSheetStatus(raw: string): AttendanceStatus | null {
  const fold = (x: string) =>
    x
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[đĐ]/g, "d")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  const s = fold(raw);
  for (const [k, label] of Object.entries(ATTENDANCE_STATUS_LABELS)) if (fold(label) === s) return k as AttendanceStatus;
  return null;
}

/** Đọc sheet có hàng tiêu đề "ID buổi" — trả về các dòng có ID buổi hoặc ID lớp. */
export async function readAttendanceXlsx(buf: Buffer): Promise<AttXlsxRow[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const out: AttXlsxRow[] = [];
  for (const ws of wb.worksheets) {
    if (ws.name === "DanhMuc") continue;
    let headerAt = 0;
    for (let n = 1; n <= Math.min(10, ws.rowCount); n++) {
      if (String(ws.getCell(n, col("id")).value ?? "").startsWith("ID buổi")) {
        headerAt = n;
        break;
      }
    }
    if (!headerAt) continue;
    for (let n = headerAt + 1; n <= ws.rowCount; n++) {
      const row = ws.getRow(n);
      const rec = { row: n } as AttXlsxRow;
      ATT_XLSX_COLUMNS.forEach((c, i) => {
        const kind = c.key === "date" || c.key === "makeupDate" ? "date" : c.key === "makeupTime" ? "time" : "text";
        rec[c.key] = cellText(row.getCell(i + 1).value, kind);
      });
      if (!rec.id && !rec.classId) continue;
      out.push(rec);
    }
    break;
  }
  return out;
}
