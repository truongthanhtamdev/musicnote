import ExcelJS from "exceljs";
import { db } from "./db";
import { getPackageProgressForClasses, listClassesForTeacher } from "./queries";
import { CLASS_STAGES, DAY_LABELS, DAY_ORDER, DURATION_OPTIONS, classStage, customerGroupKey, type ClassRow } from "./types";
import { todayISO } from "./format";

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
  { key: "schedule", header: "Lịch học (VD: T2 19:00, T5 19:30 — hoặc Linh động)", width: 30 },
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

const PART = /^(T[2-7]|CN|THỨ ?[2-7]|CHỦ ?NHẬT)\s*[-:]?\s*(\d{1,2})(?:[:hH.](\d{2}))?$/i;

/** Đọc ô lịch học: null = sai định dạng; [] = Linh động. */
export function parseScheduleText(text: string): { day: number; time: string }[] | null {
  const t = text.trim();
  if (!t || /linh/i.test(t)) return [];
  const out: { day: number; time: string }[] = [];
  const parts = t
    .split(/[,;\n]+/)
    .map((x) => x.trim())
    .filter(Boolean);
  for (const part of parts) {
    const m = PART.exec(part);
    if (!m) return null;
    const dayRaw = m[1].toUpperCase().replace(/ /g, "");
    const day = dayRaw === "CN" || dayRaw === "CHỦNHẬT" ? 0 : Number(dayRaw.replace(/\D/g, "")) - 1;
    const h = Number(m[2]);
    const mm = Number(m[3] ?? 0);
    if (h > 23 || mm > 59 || day < 0 || day > 6) return null;
    out.push({ day, time: `${String(h).padStart(2, "0")}:${String(mm).padStart(2, "0")}` });
  }
  return out;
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

  const used = new Set<string>(["danhmuc"]);
  const teachers = db
    .prepare(`SELECT id, name FROM users WHERE id IN (${teacherIds.map(() => "?").join(",") || "0"}) ORDER BY name`)
    .all(...teacherIds) as { id: number; name: string }[];

  for (const t of teachers) {
    const classes = listClassesForTeacher(t.id).filter((c) => c.status !== "ended" && !c.deleted_at && !c.merged_into);
    const groups = sortGroups(groupCustomers(classes));
    const progress = getPackageProgressForClasses(classes);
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
      "Lịch học: các buổi cách nhau dấu phẩy, VD 'T2 19:00, T5 19:30' — thêm buổi thì ghi thêm, bỏ buổi thì xoá đi, đổi giờ thì sửa giờ; " +
        "khách hẹn từng buổi thì ghi 'Linh động'. Gộp: ghi ID lớp của khách muốn gộp vào.",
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
      const r = ws.addRow([
        list.map((x) => x.id).join(", "),
        classStage(c.stage).label,
        child,
        c.guardian_name || c.student_name,
        scheduleText(list),
        c.duration_minutes || 60,
        list.find((x) => x.messenger_url)?.messenger_url ?? "",
        p?.registered ?? "",
        p?.used ?? "",
        p?.bonus ?? "",
        p?.courseCount ?? "",
        "",
        c.subject,
        list.find((x) => x.code)?.code ?? "",
        t.name,
      ]);
      r.getCell(1).numFmt = "@";
      r.getCell(5).numFmt = "@";
      for (const i of [1, 13, 14, 15]) {
        r.getCell(i).fill = { type: "pattern", pattern: "solid", fgColor: { argb: FILLS.readonly } };
        r.getCell(i).font = { color: { argb: "FF5B6577" } };
      }
      r.getCell(12).fill = { type: "pattern", pattern: "solid", fgColor: { argb: FILLS.action } };
    }
    const last = HEADER_ROW + groups.length + 20;
    for (let n = HEADER_ROW + 1; n <= last; n++) {
      ws.getCell(n, 2).dataValidation = { type: "list", allowBlank: true, formulae: [`DanhMuc!$A$1:$A$${CLASS_STAGES.length}`] };
      ws.getCell(n, 6).dataValidation = { type: "list", allowBlank: true, formulae: [`DanhMuc!$B$1:$B$${DURATION_OPTIONS.length}`] };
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
