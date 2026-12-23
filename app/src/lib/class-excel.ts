import ExcelJS from "exceljs";
import { db } from "./db";
import { getPackageProgressForClasses, listClassesForTeacher, looseUsedCounts } from "./queries";
import { CLASS_STAGES, DAY_LABELS, DAY_ORDER, DURATION_OPTIONS, classStage, customerGroupKey, type ClassRow } from "./types";
import { todayISO } from "./format";
import { parseDay, parseTimes } from "./center-sheet";

/**
 * Excel "Lớp của giáo viên": mỗi giáo viên một sheet, MỖI HỌC VIÊN MỘT DÒNG
 * (học nhiều buổi/tuần thì các buổi ghi chung ô "Lịch học"), đủ các ô như hồ
 * sơ lớp. Quản lý sửa trên file rồi tải lên lại để cập nhật hàng loạt
 * (actions/classes.ts importTeacherClassesAction).
 *
 * Cột ID lớp (các ID buổi của học viên, cách nhau dấu phẩy) là khoá khớp —
 * không sửa.
 */
export const CLASS_XLSX_COLUMNS = [
  { key: "id", header: "ID lớp (đừng sửa)", width: 12 },
  { key: "stage", header: "Trạng thái", width: 26 },
  { key: "child", header: "Tên học sinh", width: 22 },
  { key: "customer", header: "Tên PH/Học viên (*)", width: 28 },
  { key: "day1", header: "LỊCH 1", width: 7 },
  { key: "day2", header: "LỊCH 2", width: 7 },
  { key: "day3", header: "LỊCH 3", width: 7 },
  { key: "day4", header: "LỊCH 4", width: 7 },
  { key: "time", header: "GIỜ HỌC (VD 9H / 8H — hoặc LINH ĐỘNG)", width: 16 },
  { key: "duration", header: "Thời lượng (phút)", width: 10 },
  { key: "link", header: "Link nhóm Messenger", width: 40 },
  { key: "total", header: "Số buổi đã đăng ký", width: 11 },
  { key: "used", header: "Đã học đến hiện tại", width: 11 },
  { key: "bonus", header: "Số buổi tặng", width: 9 },
  { key: "course", header: "Số khóa đã đăng ký", width: 9 },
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

/**
 * Một học viên = một dòng: các buổi cùng gói, hoặc (chưa có gói) cùng bé +
 * phụ huynh + môn. Bé học hai gói riêng thì mỗi gói một dòng (số buổi khác nhau).
 */
export function groupCustomers<T extends ClassRow>(classes: T[]): T[][] {
  const map = new Map<string, T[]>();
  for (const c of classes) {
    const k = customerGroupKey(c);
    map.set(k, [...(map.get(k) ?? []), c]);
  }
  return [...map.values()];
}

/** "T2 19:00, T5 19:30" — hoặc "Linh động" khi không có buổi cố định nào. */
export function scheduleText(list: ClassRow[]): string {
  const fixed = list
    .filter((c) => c.schedule_type === "fixed")
    .sort((a, b) => DAY_ORDER.indexOf(a.day_of_week) - DAY_ORDER.indexOf(b.day_of_week) || a.start_time.localeCompare(b.start_time));
  return fixed.length ? fixed.map((c) => `${DAY_LABELS[c.day_of_week]} ${c.start_time}`).join(", ") : "Linh động";
}

/** "19:00" → "19H", "08:30" → "8H30" — đúng kiểu ô GIỜ HỌC trong file trung tâm. */
function hourLabel(t: string): string {
  const [h, m] = t.split(":");
  return `${Number(h)}H${m === "00" ? "" : m}`;
}

/**
 * Lịch theo mẫu file trung tâm: LỊCH 1..4 là thứ (T2…CN), GIỜ HỌC một giờ
 * chung ("9H") hoặc mỗi buổi một giờ theo thứ tự ("9H / 8H"); không có buổi cố
 * định thì GIỜ HỌC ghi "LINH ĐỘNG".
 */
export function scheduleCells(list: ClassRow[]): { days: string[]; time: string } {
  const fixed = list
    .filter((c) => c.schedule_type === "fixed")
    .sort((a, b) => DAY_ORDER.indexOf(a.day_of_week) - DAY_ORDER.indexOf(b.day_of_week) || a.start_time.localeCompare(b.start_time));
  if (!fixed.length) return { days: ["", "", "", ""], time: "LINH ĐỘNG" };
  const days = fixed.map((c) => DAY_LABELS[c.day_of_week]);
  const times = fixed.map((c) => hourLabel(c.start_time));
  return {
    days: [...days.slice(0, 3), days.slice(3).join(", "), "", "", ""].slice(0, 4),
    time: new Set(times).size === 1 ? times[0] : times.join(" / "),
  };
}

/** Đọc LỊCH 1..4 + GIỜ HỌC: null = sai (kèm lý do); [] = Linh động. */
export function parseScheduleCells(
  dayCells: string[],
  timeCell: string
): { slots: { day: number; time: string }[] } | { error: string } {
  const days: number[] = [];
  for (const raw of dayCells) {
    for (const part of raw.split(/[,;/]+/).map((x) => x.trim()).filter(Boolean)) {
      const d = parseDay(part.replace(/^THỨ\s*/i, "T").replace(/^CHỦ\s*NHẬT$/i, "CN"));
      if (d === null) return { error: `“${part}” không phải thứ — ghi T2…T7 hoặc CN` };
      days.push(d);
    }
  }
  if (!days.length) {
    if (!timeCell.trim() || /linh/i.test(timeCell)) return { slots: [] };
    return { error: "Có GIỜ HỌC nhưng chưa ghi LỊCH (thứ) — khách hẹn từng buổi thì ghi LINH ĐỘNG" };
  }
  // "19:00" cũng nhận như "19H00".
  const times = parseTimes(timeCell.replace(/(\d{1,2}):(\d{2})/g, "$1H$2"));
  if (!times.length) return { error: `GIỜ HỌC “${timeCell}” chưa đúng — ghi kiểu 9H, 16H30 hoặc 9H / 8H` };
  if (times.length > 1 && times.length !== days.length) {
    return { error: `Có ${days.length} buổi nhưng GIỜ HỌC ghi ${times.length} giờ — ghi một giờ chung hoặc đủ giờ từng buổi` };
  }
  return { slots: days.map((day, i) => ({ day, time: times[i] ?? times[0] })) };
}

/** Thứ tự hiện: theo tên khách để dễ tìm. */
function sortGroups(groups: ClassRow[][]): ClassRow[][] {
  const name = (g: ClassRow[]) => g[0].guardian_name || g[0].student_name;
  return [...groups].sort((a, b) => name(a).localeCompare(name(b), "vi"));
}

export async function teacherClassesXlsx(teacherIds: number[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Piano Guitar Đệm Hát";
  // Danh mục cho ô chọn (trạng thái có dấu phẩy trong tên nên không ghi thẳng vào công thức được).
  const lists = wb.addWorksheet("DanhMuc", { state: "veryHidden" });
  CLASS_STAGES.forEach((s, i) => (lists.getCell(i + 1, 1).value = s.label));
  DURATION_OPTIONS.forEach((d, i) => (lists.getCell(i + 1, 2).value = d));
  DAY_ORDER.forEach((d, i) => (lists.getCell(i + 1, 3).value = DAY_LABELS[d]));

  const used = new Set<string>(["danhmuc"]);
  const teachers = db
    .prepare(`SELECT id, name FROM users WHERE id IN (${teacherIds.map(() => "?").join(",") || "0"}) ORDER BY name`)
    .all(...teacherIds) as { id: number; name: string }[];

  for (const t of teachers) {
    const classes = listClassesForTeacher(t.id).filter((c) => c.status !== "ended" && !c.deleted_at && !c.merged_into);
    const groups = sortGroups(groupCustomers(classes));
    const progress = getPackageProgressForClasses(classes);
    // Khách chưa đăng ký gói vẫn ghi số buổi đã học, nhập lại file thì giữ đúng số này.
    const loose = looseUsedCounts(classes);
    const ws = wb.addWorksheet(sheetName(t.name, used), { views: [{ state: "frozen", xSplit: 4, ySplit: HEADER_ROW }] });
    ws.addRow([`LỚP CỦA GIÁO VIÊN: ${t.name} — ${groups.length} học viên · xuất ngày ${todayISO()}`]).font = {
      bold: true,
      size: 13,
    };
    ws.addRow([
      "Mỗi học viên một dòng. Sửa ô trắng rồi tải file lên lại (trang Giáo viên → Excel lớp). Cột xám chỉ để xem. " +
        "KHÔNG sửa cột ID lớp. Tên PH/Học viên bắt buộc; Tên học sinh chỉ điền khi học viên là bé.",
    ]);
    ws.addRow([
      "LỊCH 1-4: thứ học (T2…CN). GIỜ HỌC: một giờ chung (9H) hoặc mỗi buổi một giờ theo thứ tự (9H / 8H). Thêm buổi thì ghi thêm thứ, " +
        "bỏ buổi thì xoá thứ đi; khách hẹn từng buổi thì để trống LỊCH và ghi LINH ĐỘNG. Gộp: ghi ID lớp của khách muốn gộp vào.",
    ]);
    const head = ws.addRow(CLASS_XLSX_COLUMNS.map((c) => c.header));
    head.eachCell((c) => {
      c.font = { bold: true, color: { argb: "FFFFFFFF" } };
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: FILLS.head } };
      c.alignment = { wrapText: true, vertical: "middle" };
    });
    head.height = 46;
    CLASS_XLSX_COLUMNS.forEach((c, i) => (ws.getColumn(i + 1).width = c.width));

    for (const list of groups) {
      const c = list.find((x) => x.status === "active") ?? list[0];
      const p = c.package_id ? progress.get(c.package_id) : undefined;
      // Tên bé chỉ ghi khi khác tên phụ huynh (không lặp tên ở hai cột).
      const child = c.guardian_name && c.guardian_name.trim() !== c.student_name.trim() ? c.student_name : "";
      const sc = scheduleCells(list);
      const r = ws.addRow([
        list.map((x) => x.id).join(", "),
        classStage(c.stage).label,
        child,
        c.guardian_name || c.student_name,
        ...sc.days,
        sc.time,
        c.duration_minutes || 60,
        list.find((x) => x.messenger_url)?.messenger_url ?? "",
        p?.registered ?? "",
        p?.used ?? loose.get(c.id) ?? "",
        p?.bonus ?? "",
        p?.courseCount ?? "",
        "",
        c.subject,
        list.find((x) => x.code)?.code ?? "",
        t.name,
      ]);
      r.getCell(1).numFmt = "@";
      r.getCell(9).numFmt = "@";
      for (const i of [1, 17, 18, 19]) {
        r.getCell(i).fill = { type: "pattern", pattern: "solid", fgColor: { argb: FILLS.readonly } };
        r.getCell(i).font = { color: { argb: "FF5B6577" } };
      }
      r.getCell(16).fill = { type: "pattern", pattern: "solid", fgColor: { argb: FILLS.action } };
    }
    const last = HEADER_ROW + groups.length + 20;
    for (let n = HEADER_ROW + 1; n <= last; n++) {
      ws.getCell(n, 2).dataValidation = { type: "list", allowBlank: true, formulae: [`DanhMuc!$A$1:$A$${CLASS_STAGES.length}`] };
      for (const col of [5, 6, 7, 8]) {
        ws.getCell(n, col).dataValidation = { type: "list", allowBlank: true, formulae: ["DanhMuc!$C$1:$C$7"] };
      }
      ws.getCell(n, 9).numFmt = "@";
      ws.getCell(n, 10).dataValidation = { type: "list", allowBlank: true, formulae: [`DanhMuc!$B$1:$B$${DURATION_OPTIONS.length}`] };
    }
    ws.eachRow((row) => {
      row.eachCell((cell) => {
        cell.font = { ...(cell.font ?? {}), name: "Times New Roman" };
      });
    });
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Giá trị ô → chữ (ô ngày giờ Excel tự đổi thì đổi lại thành chữ). */
function cellText(v: ExcelJS.CellValue): string {
  if (v == null) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "number") return String(v);
  if (typeof v === "object") {
    if ("text" in v && typeof v.text === "string") return v.text.trim();
    if ("hyperlink" in v && typeof v.hyperlink === "string") return v.hyperlink.trim();
    if ("result" in v) return v.result == null ? "" : String(v.result).trim();
    if ("richText" in v && Array.isArray(v.richText)) return v.richText.map((t) => t.text).join("").trim();
  }
  return String(v).trim();
}

/** Đọc mọi sheet có hàng tiêu đề "ID lớp" — trả về các hàng có ID. */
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
      CLASS_XLSX_COLUMNS.forEach((c, i) => (rec[c.key] = cellText(row.getCell(i + 1).value)));
      if (!rec.id) continue;
      out.push(rec);
    }
  }
  return out;
}
