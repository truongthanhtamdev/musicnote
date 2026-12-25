import Link from "next/link";
import { lateVerdictsFor } from "@/lib/late-rules";
import { getSession } from "@/lib/auth";
import {
  listAttendance,
  listClassesForTeacher,
  getClass,
  sessionNumberMap,
  sessionPoolClassIds,
  nextSessionNumbers,
  getLateCheckinQuota,
  courseByClass,
  teacherAttendanceLock,
} from "@/lib/queries";
import { addDays, now, teacherCanEditAttendance, toISODate, todayISO } from "@/lib/format";
import { formatClassSchedule, CLASS_STATUS_LABELS, teacherSees } from "@/lib/types";
import { IconCalendarCheck, IconCheckCircle, IconFilter } from "@/components/icons";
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
import MakeupAttendanceForm from "./makeup-attendance-form";
import TeacherAttendanceHistoryRow from "./history-row";
import MissedCheckinPanel from "../missed-checkin-panel";
import { missedRowsForTeacher } from "../missed-rows";

export default async function TeacherAttendanceHistoryPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; classId?: string; bu?: string; them?: string }>;
}) {
  const session = await getSession();
  const sp = await searchParams;
  const classId = sp.classId ? Number(sp.classId) : undefined;
  // Filtering to one student's own history should show all of it, not
  // just the default 30-day window everyone else's combined log uses —
  // omitting `from` entirely (rather than a fake early sentinel date)
  // already means "no lower bound" to listAttendance.
  const from = sp.from || (classId ? undefined : toISODate(addDays(now(), -30)));
  const to = sp.to || todayISO();

  // Xem một học viên: gồm cả các lịch khác trong tuần dùng chung gói, để số buổi đọc liền nhau.
  const rows = listAttendance({
    teacherId: session!.userId,
    from,
    to,
    classIds: classId ? sessionPoolClassIds(classId) : undefined,
  }).map(teacherSees);
  const sessionNumbers = sessionNumberMap([...new Set(rows.map((r) => r.class_id))]);
  const lates = lateVerdictsFor(rows, getLateCheckinQuota());
  // Not filtered to active classes — a teacher may still need to add or
  // correct attendance for a class that has since paused or ended.
  const allMine = listClassesForTeacher(session!.userId);
  const nextNumbers = nextSessionNumbers(allMine);
  const courses = courseByClass(allMine.map((c) => c.id));
  const raw = new Map(allMine.map((c) => [c.id, c]));
  const myClasses = allMine.map(teacherSees).map((c) => ({
    id: c.id,
    nextNumber: nextNumbers.get(c.id),
    messengerUrl: c.messenger_url ?? null,
    course: courses.get(c.id),
    studentName: c.student_name,
    // Ghi kèm tên phụ huynh: giáo viên hay nhớ khách theo tên phụ huynh (VD "Ms Michelle").
    label: `${c.student_name}${
      c.guardian_name && c.guardian_name.trim() !== c.student_name.trim() ? ` (PH ${c.guardian_name})` : ""
    } · ${formatClassSchedule(c)}${c.status === "active" ? "" : ` (${CLASS_STATUS_LABELS[c.status]})`}`,
    search: [raw.get(c.id)?.student_name, raw.get(c.id)?.teacher_label, c.code, c.subject].filter(Boolean).join(" "),
  }));
  // The filtered rows already carry the student's name; only fall back to
  // a lookup when there's no attendance yet to read it from.
  const filteredClass = classId && !rows[0] ? getClass(classId) : undefined;
  const filteredStudentName = classId
    ? (rows[0]?.student_name ?? (filteredClass && teacherSees(filteredClass).student_name))
    : null;

  // Cùng tháng thì cùng một lý do khoá — hỏi DB một lần mỗi tháng.
  const locks = new Map<string, string | null>();
  const lockOf = (date: string) => {
    const k = date.slice(0, 7);
    if (!locks.has(k)) locks.set(k, teacherAttendanceLock(session!.userId, date));
    return locks.get(k)!;
  };

  const missedRows = missedRowsForTeacher(session!.userId);
  const taught = rows.filter((r) => r.status === "completed").length;
  const trials = rows.filter((r) => r.is_trial).length;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Lịch sử điểm danh"
        subtitle={
          filteredStudentName ? (
            <>
              Đang xem riêng học viên{" "}
              <span className="font-semibold text-wood-700">{filteredStudentName}</span> ·{" "}
              <Link href="/teacher/attendance" className="text-wood-600 hover:underline">
                xem tất cả học viên
              </Link>
            </>
          ) : (
            "Toàn bộ buổi bạn đã ghi nhận, kể cả buổi học bù và buổi học thử. Ghi sai thì bấm Sửa (đổi trạng thái, số buổi, nội dung) hoặc Xoá buổi điểm danh nhầm. Buổi đã qua ngày vẫn sửa được tới khi bạn xác nhận Công đúng của tháng đó; sửa sau ngày học thì quản lý sẽ thấy dấu “GV sửa lại”."
          )
        }
        action={
          <MakeupAttendanceForm classes={myClasses} preselect={sp.bu ? Number(sp.bu) : undefined} startOpen={sp.them === "1"} />
        }
      />

      <MissedCheckinPanel rows={missedRows} quota={getLateCheckinQuota()} />

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
        <MetricCard
          label="Tổng buổi ghi nhận"
          value={rows.length}
          unit="buổi"
          icon={<IconCalendarCheck className="w-5 h-5" />}
        />
        <MetricCard
          label="Đã dạy"
          value={taught}
          unit="buổi"
          tone="mint"
          icon={<IconCheckCircle className="w-5 h-5" />}
        />
        <MetricCard label="Buổi học thử" value={trials} unit="buổi" tone="wood" />
      </div>

      <Card padded={false}>
        <form className="p-4 border-b border-navy-100 flex flex-wrap gap-3 items-end">
          {classId && <input type="hidden" name="classId" value={classId} />}
          <div>
            <label className={label} htmlFor="t-from">
              Từ ngày
            </label>
            <input
              id="t-from"
              type="date"
              name="from"
              defaultValue={from || ""}
              className={`${field} w-auto`}
            />
          </div>
          <div>
            <label className={label} htmlFor="t-to">
              Đến ngày
            </label>
            <input id="t-to" type="date" name="to" defaultValue={to} className={`${field} w-auto`} />
          </div>
          <button type="submit" className={btn.primary}>
            <IconFilter className="w-4 h-4" />
            Lọc
          </button>
        </form>

        {rows.length === 0 ? (
          <EmptyState
            icon={<IconCalendarCheck className="w-6 h-6" />}
            title="Chưa có buổi nào trong khoảng này"
            description="Thử mở rộng khoảng ngày, hoặc thêm buổi học bù nếu bạn vừa dạy ngoài lịch."
          />
        ) : (
          <TableShell>
            <thead>
              <tr>
                <Th className="hidden sm:table-cell">Ngày</Th>
                <Th>Học viên</Th>
                <Th>Trạng thái</Th>
                <Th className="hidden sm:table-cell">Giờ điểm danh</Th>
                <Th className="hidden sm:table-cell">Nội dung bài học</Th>
                <Th className="hidden sm:table-cell">Ghi chú</Th>
                <Th />
              </tr>
            </thead>
            <tbody className="divide-y divide-navy-100">
              {rows.map((a) => (
                <TeacherAttendanceHistoryRow
                  key={a.id}
                  row={a}
                  sessionNumber={sessionNumbers.get(a.id)}
                  late={lates.get(a.id)}
                  lockReason={
                    teacherCanEditAttendance(a.session_date, a.created_at, {
                      start_time: a.class_start_time,
                      duration_minutes: a.class_duration_minutes,
                    })
                      ? null
                      : lockOf(a.session_date)
                  }
                />
              ))}
            </tbody>
          </TableShell>
        )}
      </Card>
    </div>
  );
}
