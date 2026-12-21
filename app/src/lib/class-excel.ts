import ExcelJS from "exceljs";
import { db } from "./db";
import { getPackageProgressForClasses, listClassesForTeacher } from "./queries";
import { CLASS_STAGES, DAY_LABELS, DAY_ORDER, DURATION_OPTIONS, classStage, type ClassRow } from "./types";
import { todayISO } from "./format";

/**
 * Excel "Lớp của giáo viên": mỗi giáo viên một sheet, mỗi buổi trong tuần
 * (một dòng lớp) một hàng, đủ các ô như hồ sơ lớp. Quản lý sửa trên file rồi
 * tải lên lại để cập nhật hàng loạt (actions/classes.ts importTeacherClassesAction).
 *
 * Cột ID lớp là khoá khớp — không sửa. Hàng mới (ID để trống) chỉ dùng để
 * THÊM BUỔI cho một lớp có sẵn (điền cột "Thêm buổi cho lớp ID").
 */
export const CLASS_XLSX_COLUMNS = [
  { key: "id", header: "ID lớp (đừng sửa)", width: 9 },
  { key: "stage", header: "Trạng thái", width: 26 },
  { key: "child", header: "Tên học sinh", width: 22 },
  { key: "customer", header: "Tên PH/Học viên (*)", width: 28 },
  { key: "type", header: "Lịch (Cố định / Linh động)", width: 14 },
  { key: "day", header: "Thứ", width: 7 },
  { key: "time", header: "Giờ (HH:MM)", width: 10 },
  { key: "duration", header: "Thời lượng (phút)", width: 10 },
  { key: "link", header: "Link nhóm Messenger", width: 40 },
  { key: "total", header: "Số buổi đã đăng ký", width: 11 },
  { key: "used", header: "Đã học đến hiện tại", width: 11 },
  { key: "bonus", header: "Số buổi tặng", width: 9 },
  { key: "course", header: "Số khóa đã đăng ký", width: 9 },
  { key: "stop", header: "Ngừng buổi này (ghi x)", width: 10 },
  { key: "addTo", header: "Thêm buổi cho lớp ID", width: 10 },
  { key: "mergeTo", header: "Gộp vào lớp ID", width: 10 },
  { key: "subject", header: "Môn (chỉ xem)", width: 11 },
  { key: "code", header: "Mã HV (chỉ xem)", width: 12 },
  { key: "teacher", header: "Giáo viên (chỉ xem)", width: 18 },
] as const;

export type ClassXlsxKey = (typeof CLASS_XLSX_COLUMNS)[number]["key"];
export type ClassXlsxRow = { sheet: string; row: number } & Record<ClassXlsxKey, string>;

const HEADER_ROW = 4;
const FILLS = {
  head: "FF142D4B",
  readonly: "FFEFEDE8",
  action: "FFFFF4DE",
};

function sheetName(name: string, used: Set<string>): string {
  const base = name.replace(/[\\/*?:[\]]/g, " ").trim().slice(0, 28) || "Giáo viên";
  let n = base;
  let k = 2;
  while (used.has(n.toLowerCase())) n = `${base.slice(0, 25)} ${k++}`;
  used.add(n.toLowerCase());
  return n;
}

/** Thứ tự hiện: khách (PH/HV) rồi thứ trong tuần rồi giờ, để các buổi của một khách nằm liền nhau. */
function sortRows(list: ClassRow[]): ClassRow[] {
  return [...list].sort(
    (a, b) =>
      (a.guardian_name || a.student_name).localeCompare(b.guardian_name || b.student_name, "vi") ||
      (a.package_id ?? 0) - (b.package_id ?? 0) ||
      DAY_ORDER.indexOf(a.day_of_week) - DAY_ORDER.indexOf(b.day_of_week) ||
      a.start_time.localeCompare(b.start_time)
  );
}

export async function teacherClassesXlsx(teacherIds: number[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Piano Guitar Đệm Hát";
  // Danh mục cho ô chọn (trạng thái có dấu phẩy trong tên nên không ghi thẳng vào công thức được).
  const lists = wb.addWorksheet("DanhMuc", { state: "veryHidden" });
  CLASS_STAGES.forEach((s, i) => (lists.getCell(i + 1, 1).value = s.label));
  ["Cố định", "Linh động"].forEach((s, i) => (lists.getCell(i + 1, 2).value = s));
  DAY_ORDER.forEach((d, i) => (lists.getCell(i + 1, 3).value = DAY_LABELS[d]));
  DURATION_OPTIONS.forEach((d, i) => (lists.getCell(i + 1, 4).value = d));

  const used = new Set<string>(["danhmuc"]);
  const teachers = db
    .prepare(`SELECT id, name FROM users WHERE id IN (${teacherIds.map(() => "?").join(",") || "0"}) ORDER BY name`)
    .all(...teacherIds) as { id: number; name: string }[];

  for (const t of teachers) {
    const classes = sortRows(
      listClassesForTeacher(t.id).filter((c) => c.status !== "ended" && !c.deleted_at && !c.merged_into)
    );
    const progress = getPackageProgressForClasses(classes);
    const ws = wb.addWorksheet(sheetName(t.name, used), { views: [{ state: "frozen", xSplit: 4, ySplit: HEADER_ROW }] });
    ws.addRow([`LỚP CỦA GIÁO VIÊN: ${t.name} — ${classes.length} buổi trong tuần · xuất ngày ${todayISO()}`]).font = {
      bold: true,
      size: 13,
    };
    ws.addRow([
      "Sửa ô trắng rồi tải file lên lại (trang Giáo viên → Nhập Excel lớp). Cột xám chỉ để xem. KHÔNG sửa cột ID lớp. " +
        "Tên PH/Học viên bắt buộc; Tên học sinh điền khi học viên là bé. Các buổi chung một gói ghi cùng số buổi.",
    ]);
    ws.addRow([
      "Ngừng buổi: ghi x. Thêm buổi: thêm hàng mới, để trống ID, điền 'Thêm buổi cho lớp ID' + Thứ + Giờ + Thời lượng. " +
        "Gộp: ghi ID lớp của khách muốn gộp vào.",
    ]);
    const head = ws.addRow(CLASS_XLSX_COLUMNS.map((c) => c.header));
    head.eachCell((c) => {
      c.font = { bold: true, color: { argb: "FFFFFFFF" } };
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: FILLS.head } };
      c.alignment = { wrapText: true, vertical: "middle" };
    });
    head.height = 34;
    CLASS_XLSX_COLUMNS.forEach((c, i) => (ws.getColumn(i + 1).width = c.width));

    for (const c of classes) {
      const p = c.package_id ? progress.get(c.package_id) : undefined;
      const fixed = c.schedule_type === "fixed";
      const r = ws.addRow([
        c.id,
        classStage(c.stage).label,
        c.guardian_name ? c.student_name : "",
        c.guardian_name || c.student_name,
        fixed ? "Cố định" : "Linh động",
        fixed ? DAY_LABELS[c.day_of_week] : "",
        fixed ? c.start_time : "",
        c.duration_minutes || 60,
        c.messenger_url ?? "",
        p?.registered ?? "",
        p?.used ?? "",
        p?.bonus ?? "",
        p?.courseCount ?? "",
        "",
        "",
        "",
        c.subject,
        c.code ?? "",
        t.name,
      ]);
      r.getCell(7).numFmt = "@";
      for (const i of [1, 17, 18, 19]) {
        r.getCell(i).fill = { type: "pattern", pattern: "solid", fgColor: { argb: FILLS.readonly } };
        r.getCell(i).font = { color: { argb: "FF5B6577" } };
      }
      for (const i of [14, 15, 16]) r.getCell(i).fill = { type: "pattern", pattern: "solid", fgColor: { argb: FILLS.action } };
    }
    // Ô chọn sẵn cho vài trăm hàng (kể cả hàng thêm mới phía dưới).
    const last = HEADER_ROW + classes.length + 50;
    for (let n = HEADER_ROW + 1; n <= last; n++) {
      ws.getCell(n, 2).dataValidation = { type: "list", allowBlank: true, formulae: [`DanhMuc!$A$1:$A$${CLASS_STAGES.length}`] };
      ws.getCell(n, 5).dataValidation = { type: "list", allowBlank: true, formulae: ["DanhMuc!$B$1:$B$2"] };
      ws.getCell(n, 6).dataValidation = { type: "list", allowBlank: true, formulae: ["DanhMuc!$C$1:$C$7"] };
      ws.getCell(n, 8).dataValidation = { type: "list", allowBlank: true, formulae: [`DanhMuc!$D$1:$D$${DURATION_OPTIONS.length}`] };
      ws.getCell(n, 7).numFmt = "@";
    }
    ws.eachRow((row) => {
      row.eachCell((cell) => {
        cell.font = { ...(cell.font ?? {}), name: "Times New Roman" };
      });
    });
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Giá trị ô → chữ (ô giờ Excel tự đổi thành Date / số thập phân thì đổi lại HH:MM). */
function cellText(v: ExcelJS.CellValue, key: ClassXlsxKey): string {
  if (v == null) return "";
  if (v instanceof Date) {
    if (key === "time") return `${String(v.getUTCHours()).padStart(2, "0")}:${String(v.getUTCMinutes()).padStart(2, "0")}`;
    return v.toISOString().slice(0, 10);
  }
  if (typeof v === "number") {
    if (key === "time" && v < 1) {
      const m = Math.round(v * 24 * 60);
      return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
    }
    return String(v);
  }
  if (typeof v === "object") {
    if ("text" in v && typeof v.text === "string") return v.text.trim();
    if ("hyperlink" in v && typeof v.hyperlink === "string") return v.hyperlink.trim();
    if ("result" in v) return v.result == null ? "" : String(v.result).trim();
    if ("richText" in v && Array.isArray(v.richText)) return v.richText.map((t) => t.text).join("").trim();
  }
  return String(v).trim();
}

/** Đọc mọi sheet có hàng tiêu đề "ID lớp" — trả về các hàng có dữ liệu. */
export async function readTeacherClassesXlsx(buf: Buffer): Promise<ClassXlsxRow[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const out: ClassXlsxRow[] = [];
  for (const ws of wb.worksheets) {
    if (ws.name === "DanhMuc") continue;
    let headerAt = 0;
    for (let n = 1; n <= Math.min(10, ws.rowCount); n++) {
      if (String(ws.getCell(n, 1).value ?? "").startsWith("ID lớp")) {
        headerAt = n;
        break;
      }
    }
    if (!headerAt) continue;
    for (let n = headerAt + 1; n <= ws.rowCount; n++) {
      const row = ws.getRow(n);
      const rec = { sheet: ws.name, row: n } as ClassXlsxRow;
      CLASS_XLSX_COLUMNS.forEach((c, i) => (rec[c.key] = cellText(row.getCell(i + 1).value, c.key)));
      if (!rec.id && !rec.addTo) continue;
      out.push(rec);
    }
  }
  return out;
}
