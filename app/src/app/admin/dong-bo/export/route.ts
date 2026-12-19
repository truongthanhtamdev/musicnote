import ExcelJS from "exceljs";
import { NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { classStage, DAY_LABELS, MANAGE_ROLES } from "@/lib/types";
import { todayISO } from "@/lib/format";
import { filterSyncRows, listSyncRows, scheduleText, sheetTime } from "../data";

/**
 * Tải file Excel đúng mẫu QUANLY_HV_GIAOVIEN của trung tâm, lấy theo dữ liệu
 * giáo viên vừa rà ở trang Cập nhật lớp. Cột A..V giữ đúng thứ tự file gốc
 * (lib/center-sheet.ts) để nhập lại vẫn khớp; thêm vài cột ở cuối để đối chiếu.
 */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session || ![...MANAGE_ROLES, "coordinator"].includes(session.role)) return new Response("Forbidden", { status: 403 });

  const p = new URL(req.url).searchParams;
  const rows = filterSyncRows(listSyncRows(), {
    gv: p.get("gv") || undefined,
    tt: p.get("tt") || undefined,
    q: p.get("q") || undefined,
  }).sort((a, b) => a.teacherName.localeCompare(b.teacherName, "vi") || a.customer.localeCompare(b.customer, "vi"));

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("QUANLY_HV_GIAOVIEN");
  ws.addRow([
    "STT", "MÃ", "TÊN KHÁCH HÀNG", "TÊN HỌC SINH", "GV", "THỨ", "THỨ", "THỨ", "GIO HOC",
    "KHÓA 1", "KHÓA 2", "KHÓA 3", "KHÓA 4", "KHÓA 5", "KHÓA 6", "KHÓA 7", "KHÓA 8",
    "KHÓA ĐANG HỌC", "SỐ TIẾT ĐÃ HỌC KHÓA HIỆN TẠI", "TRANG THAI KHOA HOC", "NGÀY HỌC THỬ", "NGÀY BẮT ĐẦU",
    "CÒN LẠI", "LINK NHÓM LỚP", "LINK FACEBOOK", "GV RÀ LÚC", "GV SỬA LỊCH", "LỊCH ĐẦY ĐỦ",
  ]);
  rows.forEach((r, i) => {
    const slots = r.slots.slice(0, 3);
    const times = [...new Set(slots.map((s) => sheetTime(s.time)))];
    const courses: (number | string)[] = Array(8).fill("");
    if (r.total && r.courseCount && r.courseCount <= 8) courses[r.courseCount - 1] = r.total;
    const start = r.classes.map((c) => c.start_date).filter(Boolean).sort()[0] ?? "";
    ws.addRow([
      i + 1,
      r.code ?? "",
      r.customer,
      r.child ?? r.customer,
      r.teacherName,
      ...[0, 1, 2].map((k) => (slots[k] ? DAY_LABELS[slots[k].day] : "")),
      r.flexible ? "LINH ĐỘNG" : times.length > 1 ? slots.map((s) => sheetTime(s.time)).join(" / ") : (times[0] ?? ""),
      ...courses,
      r.courseCount ?? "",
      r.used ?? "",
      classStage(r.stage).label.toUpperCase(),
      "",
      start ? `${start.slice(8, 10)}/${start.slice(5, 7)}/${start.slice(0, 4)}` : "",
      r.total != null && r.used != null ? r.total + r.bonus - r.used : "",
      r.link ?? "",
      r.personal ?? "",
      r.checkedAt ? `${r.checkedAt.slice(8, 10)}/${r.checkedAt.slice(5, 7)} ${r.checkedAt.slice(11, 16)}` : "CHƯA RÀ",
      r.scheduleFixedAt ? "CÓ" : "",
      // File gốc chỉ có 3 cột THỨ — khách học 4 buổi trở lên xem đủ lịch ở cột này.
      scheduleText(r),
    ]);
  });
  ws.getRow(1).font = { name: "Times New Roman", bold: true };
  ws.eachRow((row, n) => {
    if (n > 1) row.font = { name: "Times New Roman" };
  });
  ws.views = [{ state: "frozen", ySplit: 1 }];
  ws.columns.forEach((col, idx) => {
    col.width = [6, 12, 26, 22, 18][idx] ?? (idx >= 23 ? 30 : 10);
  });

  return new Response(new Uint8Array(await wb.xlsx.writeBuffer()), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="QUANLY_HV_GIAOVIEN_${todayISO()}.xlsx"`,
    },
  });
}
