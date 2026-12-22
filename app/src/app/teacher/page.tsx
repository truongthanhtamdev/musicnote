import Link from "next/link";
import { getSession } from "@/lib/auth";
import {
  listClassesForTeacher,
  getPackageProgress,
  listAttendance,
  listRescheduleRequests,
  listConfirmedClassIdsOn,
  getLateCheckinQuota,
  nextSessionNumbers,
  sessionNumberMap,
  checkedInSlots,
  plannedClassesOn,
  movedClassesOn,
  courseByClass,
} from "@/lib/queries";
import { addDays, formatTimeRange, toISODate, todayISO, now, vnDate } from "@/lib/format";
import { ATTENDANCE_STATUS_LABELS, DAY_LABELS, personKey, teacherSees, scheduleStart } from "@/lib/types";
import { buildBackupMessage } from "@/lib/messenger-backup";
import MessengerBackupList, { type BackupItem } from "./messenger-backup";
import { IconCalendarCheck, IconChat, IconCheckCircle, IconClock, IconMusic } from "@/components/icons";
import { Card, CardHeader, EmptyState, TableShell, Th, btn } from "@/components/ui";
import RescheduleRow from "@/components/reschedule-row";
import TodayClassCard from "./today-class-card";
import MissedCheckinPanel from "./missed-checkin-panel";
import DoneTodayList, { type DoneTodayItem } from "./done-today-list";
import { missedRowsForTeacher } from "./missed-rows";

function classEndMinutes(startTime: string, durationMinutes: number): number {
  const [h, m] = startTime.split(":").map(Number);
  return h * 60 + m + durationMinutes;
}

export default async function TeacherTodayPage() {
  const session = await getSession();
  const teacherId = session!.userId;

  const today = now();
  const dow = today.getDay();
  const todayStr = todayISO();
  const nowMinutes = today.getHours() * 60 + today.getMinutes();

  const todaysAttendance = listAttendance({ teacherId, from: todayStr, to: todayStr });
  // Lớp có lịch đúng hôm nay nhưng ghi "ngày bắt đầu" sau hôm nay (VD lúc tạo
  // lớp chọn ngày học đầu là thứ Năm): không tự hiện vào danh sách, nhưng nêu
  // ra để giáo viên hôm nay có dạy thì bấm điểm danh luôn.
  const notStartedYet = listClassesForTeacher(teacherId)
    .filter(
      (c) =>
        c.schedule_type === "fixed" &&
        c.day_of_week === dow &&
        c.status === "active" &&
        scheduleStart(c) > todayStr &&
        !todaysAttendance.some((a) => a.class_id === c.id)
    )
    .map(teacherSees);
  const attendanceByClassId = new Map(todaysAttendance.map((a) => [a.class_id, a]));
  const classes = [
    ...listClassesForTeacher(teacherId).filter(
      (c) => c.schedule_type === "fixed" && c.day_of_week === dow && c.status === "active" && scheduleStart(c) <= todayStr
    ),
    // Lớp linh động có buổi hẹn hôm nay (giáo viên xếp theo tháng).
    ...plannedClassesOn(todayStr, teacherId),
    // Buổi học bù dời sang hôm nay.
    ...movedClassesOn(todayStr, teacherId),
  ]
    // Một lớp chỉ điểm danh một lần mỗi ngày: lớp vừa đúng lịch vừa có buổi
    // bù dời sang hôm nay thì chỉ hiện một dòng.
    .filter((c, i, all) => all.findIndex((x) => x.id === c.id) === i)
    .sort((a, b) => a.start_time.localeCompare(b.start_time))
    // Khoá "khách|giờ" lấy từ tên thật, trước khi đổi sang tên giáo viên đặt.
    .map((c) => ({ ...teacherSees(c), existing: attendanceByClassId.get(c.id), slot: `${personKey(c)}|${c.start_time}` }));
  // Already-checked-in classes drop off "Hôm nay" — the teacher has
  // finished that session; corrections go through "Lịch sử điểm danh".
  // Khách bị nhập thành hai lớp trùng giờ: một lớp điểm danh rồi thì lớp kia
  // không hiện ra bắt điểm danh lần nữa (điểm danh cả hai = 1 tiết tính 2).
  const slotsDone = checkedInSlots(todayStr, todayStr);
  const pendingClasses = classes.filter(
    (c) => !c.existing && !slotsDone.has(`${c.slot}|${todayStr}`)
  );
  // Số gợi ý cho ô "Buổi thứ mấy": tự nhảy tiếp từ số giáo viên điền lần trước.
  const nextNumbers = nextSessionNumbers(pendingClasses);
  const doneCount = classes.length - pendingClasses.length;
  // Buổi đã điểm danh hôm nay (cả buổi học bù, lớp linh động): vẫn hiện để
  // giáo viên bấm "Sửa" ngay tại đây.
  const doneRows = listAttendance({ teacherId, from: todayStr, to: todayStr }).map(teacherSees);
  const doneNumbers = sessionNumberMap([...new Set(doneRows.map((a) => a.class_id))]);
  const doneCourses = courseByClass([...new Set(doneRows.map((a) => a.class_id))]);
  const doneItems: DoneTodayItem[] = doneRows.map((a) => ({
    classId: a.class_id,
    studentName: a.student_name,
    timeRange: a.class_start_time ? formatTimeRange(a.class_start_time, a.class_duration_minutes ?? 60) : "Linh động",
    statusLabel: ATTENDANCE_STATUS_LABELS[a.status],
    sessionNumber: doneNumbers.get(a.id),
    messengerUrl: a.class_messenger_url ?? null,
    course: doneCourses.get(a.class_id),
    existing: a,
  }));
  const firstName = session!.name.split(" ").pop();
  const pendingReschedules = listRescheduleRequests({ teacherId, status: "pending" }).map(teacherSees);
  const confirmedToday = listConfirmedClassIdsOn(todayStr);
  const missedRows = missedRowsForTeacher(teacherId);

  // Buổi 7 ngày gần đây đã điểm danh trên web nhưng chưa đăng bản sao lên
  // nhóm Messenger — giữ ở đây tới khi giáo viên bấm "Đã gửi".
  const recent = listAttendance({ teacherId, from: toISODate(addDays(today, -7)), to: todayStr })
    .filter((a) => !a.fb_checkin_confirmed)
    .map(teacherSees);
  const recentNumbers = sessionNumberMap([...new Set(recent.map((a) => a.class_id))]);
  const recentCourses = courseByClass([...new Set(recent.map((a) => a.class_id))]);
  const backupItems: BackupItem[] = recent.map((a) => ({
    key: String(a.id),
    classId: a.class_id,
    sessionDate: a.session_date,
    title: `${a.student_name} · ${a.session_date.slice(8, 10)}/${a.session_date.slice(5, 7)}`,
    messengerUrl: a.class_messenger_url ?? null,
    message: buildBackupMessage({
      studentName: a.student_name,
      sessionDate: a.session_date,
      status: a.status,
      statusLabel: ATTENDANCE_STATUS_LABELS[a.status],
      sessionNumber: a.is_trial ? "0" : String(recentNumbers.get(a.id) ?? ""),
      course: recentCourses.get(a.class_id),
      lessonContent: a.lesson_content ?? "",
      studentComment: a.student_comment ?? "",
      homework: a.homework ?? "",
      nextGoal: a.next_goal ?? "",
      rescheduledDate: a.rescheduled_to_date ?? "",
      rescheduledTime: a.rescheduled_to_time ?? "",
      countsAsUsed: a.status === "student_absent" && !!a.counts_as_used,
    }),
  }));

  return (
    <div className="space-y-5">
      {/* Hero — ca làm việc hôm nay */}
      <section className="rounded-2xl bg-navy-950 text-white px-5 py-6 sm:px-7 sm:py-7">
        <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight">Xin chào, {firstName}</h1>
        <p className="text-navy-200 text-sm mt-1">
          {DAY_LABELS[dow]} {todayStr.slice(8, 10)}/{todayStr.slice(5, 7)}/{todayStr.slice(0, 4)} · Bạn có{" "}
          <span className="font-semibold text-white tabular">{classes.length} tiết</span> hôm nay
        </p>

        {classes.length > 0 && (
          <div className="mt-5 max-w-sm">
            <div className="flex items-center justify-between text-sm mb-1.5">
              <span className="text-navy-200">Tiến độ điểm danh</span>
              <span className="font-semibold tabular">
                {doneCount}/{classes.length} tiết
              </span>
            </div>
            <div className="h-2 rounded-full bg-white/15 overflow-hidden">
              <div
                className="h-full rounded-full bg-mint-500 transition-all"
                style={{ width: `${classes.length ? (doneCount / classes.length) * 100 : 0}%` }}
              />
            </div>
          </div>
        )}
      </section>

      {classes.length === 0 ? (
        <Card padded={false}>
          <EmptyState
            icon={<IconMusic className="w-7 h-7" />}
            title="Hôm nay bạn không có lớp nào"
            description="Hôm nay có dạy mà không thấy lớp (lớp linh động, học bù, đổi lịch)? Bấm “Điểm danh lớp ngoài lịch”."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Link href="/teacher/attendance?them=1" className={btn.primary}>
                  Điểm danh lớp ngoài lịch
                </Link>
                <Link href="/teacher/schedule" className={btn.secondary}>
                  Xem lịch dạy
                </Link>
              </div>
            }
          />
        </Card>
      ) : pendingClasses.length === 0 ? (
        <Card padded={false} className="border-mint-200">
          <EmptyState
            icon={<IconCheckCircle className="w-7 h-7" />}
            title="Đã điểm danh xong tất cả lớp hôm nay"
            description="Cần sửa lại buổi nào thì bấm Sửa ở danh sách bên dưới."
          />
        </Card>
      ) : (
        <section>
          <h2 className="font-semibold text-ink-900 flex items-center gap-2 mb-3">
            <IconCalendarCheck className="w-5 h-5 text-wood-500" />
            Lớp cần điểm danh ({pendingClasses.length})
          </h2>
          <ol className="relative">
            {pendingClasses.map((c) => {
              const nextNumber = nextNumbers.get(c.id);
              const progress = getPackageProgress(c);
              return (
                <TodayClassCard
                  key={c.id}
                  cls={c}
                  sessionDate={todayStr}
                  progress={progress}
                  // A class still waiting on its trial prefills "buổi 0", so
                  // the teacher sees the trial rate is what applies today.
                  sessionNumber={nextNumber}
                  overdue={nowMinutes > classEndMinutes(c.start_time, c.duration_minutes)}
                  confirmed={confirmedToday.has(c.id)}
                />
              );
            })}
          </ol>
        </section>
      )}

      {notStartedYet.length > 0 && (
        <Card padded={false} className="border-amber-200">
          <div className="px-4 py-3 border-b border-amber-100 bg-amber-50/60">
            <p className="text-sm font-semibold text-amber-900">Lớp có lịch hôm nay nhưng ghi ngày bắt đầu sau hôm nay</p>
            <p className="text-xs text-amber-800">Hôm nay có dạy thì bấm Điểm danh — ngày bắt đầu sẽ tự lùi về hôm nay.</p>
          </div>
          <ul className="divide-y divide-ivory-200">
            {notStartedYet.map((c) => (
              <li key={c.id} className="px-4 py-2.5 flex flex-wrap items-center gap-2 text-sm">
                <span className="min-w-0 flex-1">
                  <b className="text-ink-900">{c.student_name}</b>
                  <span className="text-ink-500">
                    {" "}
                    · {c.subject} · {c.start_time} · bắt đầu từ {vnDate(scheduleStart(c))}
                  </span>
                </span>
                <Link href={`/teacher/attendance?bu=${c.id}`} className={btn.primary}>
                  Điểm danh hôm nay
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {classes.length > 0 && (
        <p className="text-sm text-ink-500">
          Dạy lớp không có trong danh sách (lớp linh động, học bù, đổi lịch)?{" "}
          <Link href="/teacher/attendance?them=1" className="font-semibold text-wood-700 hover:underline">
            Điểm danh lớp ngoài lịch →
          </Link>
        </p>
      )}

      {doneItems.length > 0 && <DoneTodayList items={doneItems} />}

      {backupItems.length > 0 && (
        <Card padded={false} className="border-[#A033FF]/25">
          <CardHeader
            title="Gửi điểm danh vào nhóm lớp"
            count={backupItems.length}
            icon={<IconChat className="w-5 h-5 text-[#A033FF]" />}
          />
          <p className="px-4 sm:px-5 pt-3 text-sm text-ink-500">
            Buổi đã điểm danh trên web. Bấm <b>Copy &amp; mở nhóm</b>, dán vào nhóm Zalo / Messenger của lớp rồi bấm{" "}
            <b>Đã gửi</b>.
          </p>
          {backupItems.some((it) => !it.messengerUrl) && (
            <p className="px-4 sm:px-5 pt-1 text-xs text-ink-400">
              Lớp nào chưa gắn link nhóm Messenger thì nút chỉ chép tin — gắn link ở Lịch dạy → Sửa để lần
              sau bấm là mở đúng nhóm.
            </p>
          )}
          <MessengerBackupList items={backupItems} />
        </Card>
      )}

      <MissedCheckinPanel rows={missedRows} quota={getLateCheckinQuota()} />

      {pendingReschedules.length > 0 && (
        <Card padded={false} className="border-amber-200">
          <CardHeader
            title="Học viên xin dời lịch"
            count={pendingReschedules.length}
            icon={<IconClock className="w-5 h-5" />}
            tone="warning"
          />
          <TableShell>
            <thead>
              <tr>
                <Th>Học viên</Th>
                <Th>Buổi gốc</Th>
                <Th>Xin dời sang</Th>
                <Th>Lý do</Th>
                <Th>Trạng thái</Th>
                <Th />
              </tr>
            </thead>
            <tbody className="divide-y divide-navy-100">
              {pendingReschedules.map((r) => (
                <RescheduleRow key={r.id} request={r} />
              ))}
            </tbody>
          </TableShell>
        </Card>
      )}


    </div>
  );
}
