import Link from "next/link";
import { requireRole } from "@/lib/guard";
import { MANAGE_ROLES, isPaidSession } from "@/lib/types";
import { getClass, getLateCheckinQuota, listAttendance, listTeachers, sessionNumberMap, sessionPoolClassIds } from "@/lib/queries";
import { lateVerdictsFor } from "@/lib/late-rules";
import { todayISO, addDays, toISODate, now, nameGivenFirst, sortByGivenName } from "@/lib/format";
import {
  IconAlert,
  IconCalendarCheck,
  IconCheckCircle,
  IconDownload,
  IconFilter,
} from "@/components/icons";
import {
  Card,
  EmptyState,
  MetricCard,
  PageHeader,
  TableShell,
  Th,
  btn,
  field,
  label,
} from "@/components/ui";
import AttendanceRow from "./attendance-row";
import AttendanceExcelPanel from "./attendance-excel-panel";

export default async function AttendancePage({
  searchParams,
}: {
  searchParams: Promise<{ teacherId?: string; from?: string; to?: string; status?: string; classId?: string }>;
}) {
  // Trang lớp học: nhân viên đặt hẹn không vào, chỉ Quản lý trở lên.
  await requireRole(MANAGE_ROLES);
  const sp = await searchParams;
  const teachers = listTeachers(true);

  const defaultFrom = toISODate(addDays(now(), -7));
  const from = sp.from || defaultFrom;
  const to = sp.to || todayISO();
  const teacherId = sp.teacherId ? Number(sp.teacherId) : undefined;

  // Lọc theo một học viên: gồm mọi buổi trong tuần dùng chung gói (đếm buổi liền nhau).
  const studentClassId = sp.classId ? Number(sp.classId) : undefined;
  const studentClass = studentClassId ? getClass(studentClassId) : undefined;
  const studentIds = studentClass ? sessionPoolClassIds(studentClass.id) : undefined;
  const all = listAttendance({ teacherId: studentIds ? undefined : teacherId, from, to, classIds: studentIds });
  const qs = (extra: Record<string, string | number | undefined>) =>
    "?" +
    Object.entries({ from, to, status: sp.status, ...extra })
      .filter(([, v]) => v != null && v !== "")
      .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
      .join("&");
  const rows = sp.status
    ? all.filter((a) =>
        sp.status === "abnormal"
          ? a.status !== "completed"
          : sp.status === "late"
            ? !!a.late_checkin
          : sp.status === "no_fb"
            ? a.status === "completed" && !a.fb_checkin_confirmed
            : a.status === "completed"
      )
    : all;

  const sessionNumbers = sessionNumberMap([...new Set(all.map((a) => a.class_id))]);
  const lates = lateVerdictsFor(all, getLateCheckinQuota());
  const doneCount = all.filter((a) => a.status === "completed").length;
  const abnormal = all.length - doneCount;
  const noFb = all.filter((a) => a.status === "completed" && !a.fb_checkin_confirmed).length;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Lịch & điểm danh"
        subtitle="Đối chiếu ghi nhận của hệ thống với check-in trên nhóm Facebook. Trang này để kiểm tra, không dùng để duyệt công."
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <MetricCard
          label="Tổng số tiết ghi nhận"
          value={all.length}
          unit="tiết"
          hint={`${from} → ${to}`}
          icon={<IconCalendarCheck className="w-5 h-5" />}
        />
        <MetricCard
          label="Đã dạy"
          value={doneCount}
          unit="tiết"
          hint={all.length ? `${Math.round((doneCount / all.length) * 100)}% số tiết` : undefined}
          tone="mint"
          icon={<IconCheckCircle className="w-5 h-5" />}
        />
        <MetricCard
          label="Bất thường"
          value={abnormal}
          unit="tiết"
          hint="GV vắng, HS vắng hoặc dời lịch"
          tone={abnormal ? "coral" : "navy"}
          icon={<IconAlert className="w-5 h-5" />}
        />
        <MetricCard
          label="Chưa gửi Messenger"
          value={noFb}
          unit="tiết"
          hint="Đã dạy nhưng chưa có bản backup trên nhóm Messenger — bấm để xem"
          href={`?status=no_fb&from=${from}&to=${to}${teacherId ? `&teacherId=${teacherId}` : ""}`}
          tone={noFb ? "amber" : "navy"}
          icon={<IconAlert className="w-5 h-5" />}
        />
      </div>

      {studentClass && (
        <div className="rounded-2xl border border-wood-200 bg-wood-50 px-4 py-3 text-sm text-ink-700 flex flex-wrap items-center gap-x-4 gap-y-2">
          <span>
            Đang xem học viên <b className="text-ink-900">{studentClass.student_name}</b>
            {studentClass.guardian_name && studentClass.guardian_name !== studentClass.student_name && (
              <> · PH {studentClass.guardian_name}</>
            )}{" "}
            · {studentClass.subject}
            {studentIds && studentIds.length > 1 && <> · gồm {studentIds.length} lịch trong tuần dùng chung gói</>}
          </span>
          <span className="tabular">
            <b>{all.filter((a) => isPaidSession(a) && !a.is_trial).length}</b> buổi tính ·{" "}
            <b>{all.filter((a) => a.is_trial && a.status === "completed").length}</b> học thử ·{" "}
            <b>{all.filter((a) => a.status === "student_absent").length}</b> HS vắng ·{" "}
            <b>{all.filter((a) => a.status === "rescheduled").length}</b> dời lịch
          </span>
          <a
            href={`/admin/attendance/hoc-vien?from=${from}&to=${to}&classId=${studentClass.id}`}
            className="font-semibold text-wood-700 hover:underline"
          >
            ⬇ Xuất buổi học của học viên này
          </a>
          <Link href={`/admin/classes/${studentClass.id}`} className="font-semibold text-wood-700 hover:underline">
            Mở trang lớp →
          </Link>
          <Link href={qs({ teacherId })} className="font-semibold text-ink-500 hover:underline">
            ✕ Bỏ lọc học viên
          </Link>
        </div>
      )}

      <AttendanceExcelPanel
        from={from}
        to={to}
        extraQuery={[
          !studentClass && teacherId ? `&teacherId=${teacherId}` : "",
          studentClass ? `&classId=${studentClass.id}` : "",
          sp.status ? `&status=${encodeURIComponent(sp.status)}` : "",
        ].join("")}
      />

      <Card padded={false}>
        <form className="p-4 border-b border-navy-100 flex flex-wrap gap-3 items-end">
          {studentClass && <input type="hidden" name="classId" value={studentClass.id} />}
          <div>
            <label className={label} htmlFor="f-teacher">
              Giáo viên
            </label>
            <select
              id="f-teacher"
              name="teacherId"
              defaultValue={teacherId || ""}
              className={`${field} w-auto`}
            >
              <option value="">Tất cả</option>
              {sortByGivenName(teachers).map((t) => (
                <option key={t.id} value={t.id}>
                  {nameGivenFirst(t.name)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={label} htmlFor="f-status">
              Trạng thái
            </label>
            <select
              id="f-status"
              name="status"
              defaultValue={sp.status || ""}
              className={`${field} w-auto`}
            >
              <option value="">Tất cả</option>
              <option value="completed">Đã dạy</option>
              <option value="abnormal">Bất thường</option>
              <option value="no_fb">Chưa gửi Messenger</option>
              <option value="late">Điểm danh bù (quên điểm danh)</option>
            </select>
          </div>
          <div>
            <label className={label} htmlFor="f-from">
              Từ ngày
            </label>
            <input
              id="f-from"
              type="date"
              name="from"
              defaultValue={from}
              className={`${field} w-auto`}
            />
          </div>
          <div>
            <label className={label} htmlFor="f-to">
              Đến ngày
            </label>
            <input id="f-to" type="date" name="to" defaultValue={to} className={`${field} w-auto`} />
          </div>
          <button type="submit" className={btn.primary}>
            <IconFilter className="w-4 h-4" />
            Lọc
          </button>
          <a
            href={`/admin/payroll/export-detail?from=${from}&to=${to}${teacherId ? `&teacherId=${teacherId}` : ""}`}
            className={btn.secondary}
            title="Mỗi giáo viên một sheet: học viên theo hàng, ngày theo cột, tô màu buổi điểm danh sai quy định"
          >
            <IconDownload className="w-4 h-4" />
            Xuất Excel
          </a>
          <a
            href={`/admin/attendance/hoc-vien?from=${from}&to=${to}${teacherId ? `&teacherId=${teacherId}` : ""}${
              studentClass ? `&classId=${studentClass.id}` : ""
            }`}
            className={btn.secondary}
            title="Mỗi học viên một dòng: gói bao nhiêu buổi, đã dùng, còn lại, các buổi xếp ngang + sheet chi tiết từng buổi"
          >
            <IconDownload className="w-4 h-4" />
            Xuất theo học viên
          </a>
          <a
            href={`/admin/attendance/export?from=${from}&to=${to}${
              teacherId ? `&teacherId=${teacherId}` : ""
            }${sp.status ? `&status=${sp.status}` : ""}`}
            className={btn.ghost}
            title="Danh sách từng buổi (dạng dọc)"
          >
            CSV
          </a>
          <Link href="/admin/attendance" className={btn.ghost}>
            Xoá lọc
          </Link>
        </form>

        {rows.length === 0 ? (
          <EmptyState
            icon={<IconCalendarCheck className="w-6 h-6" />}
            title="Không có dữ liệu trong khoảng thời gian này"
            description="Thử mở rộng khoảng ngày hoặc bỏ bớt bộ lọc giáo viên."
          />
        ) : (
          <TableShell>
            <thead>
              <tr>
                <Th className="hidden sm:table-cell">Ngày & giờ</Th>
                <Th>Học viên</Th>
                <Th className="hidden sm:table-cell">Giáo viên</Th>
                <Th>Trạng thái</Th>
                <Th className="hidden sm:table-cell">Messenger</Th>
                <Th className="hidden sm:table-cell">Nội dung</Th>
                <Th className="hidden sm:table-cell">Ghi chú</Th>
                <Th className="hidden sm:table-cell">Khách chấm</Th>
                <Th />
              </tr>
            </thead>
            <tbody className="divide-y divide-navy-100">
              {rows.map((a) => (
                <AttendanceRow
                  key={a.id}
                  row={a}
                  sessionNumber={sessionNumbers.get(a.id)}
                  late={lates.get(a.id)}
                  studentHref={studentClass ? undefined : qs({ classId: a.class_id })}
                />
              ))}
            </tbody>
          </TableShell>
        )}

        {rows.length > 0 && (
          <div className="px-4 py-3 border-t border-navy-100 text-sm text-ink-500 tabular">
            Hiển thị {rows.length} bản ghi
          </div>
        )}
      </Card>
    </div>
  );
}
