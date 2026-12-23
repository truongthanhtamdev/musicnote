import Link from "next/link";
import { lateVerdictsFor } from "@/lib/late-rules";
import { ReportLinkButton } from "@/components/report-link-button";
import { GroupNameCopy } from "@/components/group-name-copy";
import { getLeadSources } from "@/lib/leads";
import { requireClassEditorFor } from "@/lib/guard";
import { notFound } from "next/navigation";
import { getSession, getUserById } from "@/lib/auth";
import {
  getClass,
  listTeachers,
  listAttendance,
  isTeacherAvailable,
  listStudents,
  getPackageProgress,
  listSiblingClasses,
  listClasses,
  listPackageSlots,
  sessionNumberMap,
  sessionPoolClassIds,
  getLateCheckinQuota,
  getTuitionStatusForClasses,
  listStaff,
  nextSessionNumbers,
  looseUsedCounts,
  courseByClass,
} from "@/lib/queries";
import { LANGUAGE_LABELS, SOURCE_LABELS, childName, facebookGroupName, parentKeys, formatClassSchedule, getSuggestedPackagePrice, parentName } from "@/lib/types";
import { db } from "@/lib/db";
import { AttendanceStatusCell } from "@/components/attendance-status-cell";
import { IconCalendarCheck, IconChevronLeft, SubjectIcon } from "@/components/icons";
import {
  Avatar,
  Card,
  CardHeader,
  EmptyState,
  CustomerName,
  StatusChip,
  TableShell,
  Th,
} from "@/components/ui";
import EditClassForm from "./edit-class-form";
import WeeklySlots from "./weekly-slots";
import ClassActions from "./class-actions";
import PackageWidget from "./package-widget";
import TeacherRatePicker from "./teacher-rate-picker";
import MergeWidget from "./merge-widget";
import PaymentWidget, { type PaymentHistoryRow } from "./payment-widget";
import RestoreButton from "./restore-button";
import { localFromSqlUtc, vnDate } from "@/lib/format";
import { customerClassIds } from "@/lib/bonus";
import { wheelBonusForPhone } from "@/lib/wheel-state";
import { contactEmailOf } from "@/lib/mail";
import CoordinatorWidget from "./coordinator-widget";
import MakeupAttendanceForm from "@/app/teacher/attendance/makeup-attendance-form";
import { customerBonusStatus } from "@/lib/bonus";
import StudentLinkWidget from "./student-link-widget";
import { JoinClassLink } from "@/components/join-class-link";

export default async function ClassDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const classId = Number(id);
  // Quản lý trở lên; nhân viên đặt hẹn có quyền sửa lớp thì chỉ lớp của chính mình.
  await requireClassEditorFor(classId);
  const cls = getClass(classId);
  if (!cls) notFound();
  // Email khách để trung tâm tự gửi link học (gửi tay, chưa bật gửi tự động).
  const studentEmail = contactEmailOf(cls.student_user_id);

  const session = await getSession();
  // Quản lý làm được mọi việc trên lớp, kể cả thu học phí và xoá lớp —
  // chỉ sổ doanh thu và chi phí tổng là của riêng chủ trung tâm.
  const isAdmin = session?.role === "admin" || session?.role === "manager";
  const canManage = session?.role === "admin" || session?.role === "manager";
  const staffList = canManage ? listStaff().filter((u) => u.active) : [];

  // Người đang gắn với lớp luôn có trong ô chọn — kể cả đã nghỉ hay không còn
  // là giáo viên — để ô chọn không giả vờ "Chưa xếp GV" trong khi lớp vẫn
  // đang gắn với người đó (chọn lại "Chưa xếp GV" lúc ấy sẽ không lưu gì).
  const teachers: { id: number; name: string; available: boolean }[] = listTeachers(true)
    .filter((t) => t.active || t.id === cls.teacher_id)
    .map((t) => ({
      id: t.id,
      name: t.active ? t.name : `${t.name} (đã nghỉ)`,
      available:
        cls.schedule_type === "flexible" ||
        isTeacherAvailable(t.id, cls.day_of_week, cls.start_time, cls.duration_minutes, cls.id),
    }));
  if (cls.teacher_id && !teachers.some((t) => t.id === cls.teacher_id)) {
    const current = getUserById(cls.teacher_id);
    teachers.unshift({
      id: cls.teacher_id,
      name: `${current?.name ?? "Tài khoản đã xoá"} (không còn là giáo viên)`,
      // Không ghi thêm "(bận giờ này)" — người này không còn dạy nữa.
      available: true,
    });
  }
  // Lịch sử gồm cả các buổi trong tuần dùng chung gói (khách học T5 + CN…), để
  // số buổi đọc liền nhau thay vì nhảy cóc 6 → 8 → 10.
  const poolIds = sessionPoolClassIds(classId);
  const history = listAttendance({ classIds: poolIds }).slice(0, 40);
  const sessionNumbers = sessionNumberMap(poolIds);
  const lates = lateVerdictsFor(history, getLateCheckinQuota());
  const slotLabel = new Map(
    poolIds.map((id) => {
      const c = id === classId ? cls : getClass(id);
      return [id, c ? formatClassSchedule(c) : ""] as const;
    })
  );
  const students = listStudents();
  const progress = getPackageProgress(cls);
  const tuition = getTuitionStatusForClasses([cls]).get(cls.id) ?? null;
  // Lịch sử đóng tiền của cả khách (mọi buổi trong tuần dùng chung gói).
  const payIds = [...new Set([cls.id, ...customerClassIds(cls.id)])];
  const paymentHistory = db
    .prepare(
      `SELECT p.id, p.amount, p.paid_at, p.note, u.name AS recorded_by_name
         FROM payments p LEFT JOIN users u ON u.id = p.recorded_by
        WHERE p.class_id IN (${payIds.map(() => "?").join(",")})
        ORDER BY p.paid_at DESC, p.id DESC`
    )
    .all(...payIds) as PaymentHistoryRow[];
  const suggestedPrice = progress ? getSuggestedPackagePrice(cls.subject, progress.registered) : null;
  const weeklySlots = listPackageSlots(cls);
  // Điểm danh hộ giáo viên ngay trên trang lớp: các buổi trong tuần còn học và đã có giáo viên.
  const proxyPool = (weeklySlots.some((x) => x.id === cls.id) ? weeklySlots : [cls, ...weeklySlots]).filter(
    (x) => x.teacher_id && x.status !== "ended" && !x.deleted_at && !x.merged_into
  );
  const proxyNext = nextSessionNumbers(proxyPool);
  const proxyCourses = courseByClass(proxyPool.map((x) => x.id));
  const proxySlots = proxyPool.map((x) => ({
    id: x.id,
    nextNumber: proxyNext.get(x.id),
    messengerUrl: x.messenger_url ?? null,
    course: proxyCourses.get(x.id),
    studentName: x.student_name,
    label: `${x.student_name} · ${x.subject} · ${formatClassSchedule(x)} · GV ${getUserById(x.teacher_id!)?.name ?? ""}`,
  }));
  // Lớp có gói để dùng chung: buổi khác của cùng học viên, hoặc lớp của bé
  // khác cùng phụ huynh (VD gói Piano 20 buổi chia cho 2 bé). Mỗi gói một dòng.
  const myParent = new Set(parentKeys(cls));
  const seenPkg = new Set<number>(cls.package_id ? [cls.package_id] : []);
  const siblings = [
    // Trùng tên học viên mà khác phụ huynh (SĐT / tên phụ huynh khác) là hai
    // khách khác nhau — không gợi ý dùng chung gói.
    ...listSiblingClasses(cls).filter((s) => {
      const ks = parentKeys(s);
      return !ks.length || !myParent.size || ks.some((k) => myParent.has(k));
    }),
    ...listClasses().filter((c) => c.id !== cls.id && !c.deleted_at && parentKeys(c).some((k) => myParent.has(k))),
  ]
    .filter((s) => s.package_id && !seenPkg.has(s.package_id) && (seenPkg.add(s.package_id), true))
    .map((s) => ({
      id: s.id,
      label: [
        s.student_name !== cls.student_name ? s.student_name : null,
        s.subject,
        formatClassSchedule(s),
        s.teacher_name,
      ]
        .filter(Boolean)
        .join(" · "),
      progress: getPackageProgress(s)!,
    }));

  // Khách khác (chưa cùng khách) — để gộp hai lớp ghi nhầm thành hai khách.
  // Quản lý gộp được với khách của bất kỳ giáo viên nào; mỗi khách một dòng.
  const sameCustomer = new Set(customerClassIds(cls.id));
  const seenCustomer = new Set<string>();
  const mergeCandidates = canManage
    ? listClasses()
        .filter((c) => c.status !== "ended" && !sameCustomer.has(c.id) && c.id !== cls.id)
        .filter((c) => !(cls.package_id && c.package_id === cls.package_id))
        .filter((c) => {
          const k = c.package_id ? `p${c.package_id}` : `c${c.id}`;
          if (seenCustomer.has(k)) return false;
          seenCustomer.add(k);
          return true;
        })
        .sort((a, b) => parentName(a).localeCompare(parentName(b), "vi"))
        .map((c) => ({
          id: c.id,
          label: `${parentName(c)}${childName(c) ? ` (HV: ${childName(c)})` : ""} · ${c.subject} · ${formatClassSchedule(c)} · ${c.teacher_name || "chưa có GV"}${c.code ? ` · ${c.code}` : ""}`,
        }))
    : [];

  return (
    <div className="space-y-5">
      <Link
        href="/admin/classes"
        className="inline-flex items-center gap-1 py-2 -my-2 text-sm font-medium text-ink-500 hover:text-ink-900"
      >
        <IconChevronLeft className="w-4 h-4" />
        Danh sách lớp học
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <Avatar name={cls.student_name} className="w-12 h-12 text-sm" />
          <div className="min-w-0">
            <h1 className="text-2xl font-bold text-ink-900 tracking-tight">{cls.student_name}</h1>
            {cls.teacher_label && (
              <p className="text-ink-500 text-sm">Giáo viên ghi là: {cls.teacher_label}</p>
            )}
            {(cls.guardian_name || cls.facebook_url) && (
              <p className="text-ink-500 text-sm flex flex-wrap items-center gap-1.5">
                Khách hàng:
                <CustomerName name={cls.guardian_name} facebookUrl={cls.facebook_url} />
              </p>
            )}
            {/^https?:\/\//i.test(cls.messenger_url?.trim() ?? "") && (
              <p className="text-ink-500 text-sm flex flex-wrap items-center gap-1.5 mt-0.5">
                Nhóm lớp:
                <a
                  href={cls.messenger_url!.trim()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-700 ring-1 ring-sky-200 hover:bg-sky-100"
                >
                  💬 Mở nhóm Facebook / Zalo
                </a>
              </p>
            )}
            <div className="mt-1.5">
              <ReportLinkButton classId={cls.id} compact />
            </div>
            {studentEmail && (
              <p className="text-ink-500 text-sm">
                Email:{" "}
                <a href={`mailto:${studentEmail}`} className="text-navy-600 hover:underline break-all">
                  {studentEmail}
                </a>
              </p>
            )}
            <p className="text-ink-500 text-sm flex flex-wrap items-center gap-x-1.5 mt-0.5">
              <SubjectIcon subject={cls.subject} className="w-4 h-4 text-wood-500" />
              <span className="tabular">{formatClassSchedule(cls)}</span>
              <span className="text-ink-300">·</span>
              {cls.subject}
              <span className="text-ink-300">·</span>
              {LANGUAGE_LABELS[cls.language]}
              <span className="text-ink-300">·</span>
              {SOURCE_LABELS[cls.source]}
              {progress && (
                <>
                  <span className="text-ink-300">·</span>
                  <span className="rounded-md bg-navy-700 px-1.5 py-0.5 text-xs font-bold text-white">
                    Khóa {progress.courseCount || 1}
                  </span>
                  <span className="tabular">
                    Buổi {progress.used}/{progress.total}
                  </span>
                </>
              )}
              {cls.country && (
                <>
                  <span className="text-ink-300">·</span>
                  <span>
                    🌏 <b className="font-semibold text-ink-700">{cls.country}</b>
                  </span>
                </>
              )}
              {cls.student_phone && (
                <>
                  <span className="text-ink-300">·</span>
                  <a
                    href={`tel:${cls.student_phone.replace(/[^\d+]/g, "")}`}
                    className="font-semibold text-navy-700 hover:underline tabular"
                  >
                    📞 {cls.student_phone}
                  </a>
                </>
              )}
              {cls.customer_channel && (
                <>
                  <span className="text-ink-300">·</span>
                  <span title={cls.customer_channel_note ?? undefined}>
                    Kênh: <b className="font-semibold text-ink-700">{cls.customer_channel}</b>
                    {cls.customer_channel_note ? ` (${cls.customer_channel_note})` : ""}
                  </span>
                </>
              )}
            </p>
            <div className="mt-1.5">
              <GroupNameCopy name={facebookGroupName(cls)} />
            </div>
          </div>
        </div>
        <JoinClassLink url={cls.meeting_url} />
        <ClassActions
          classId={cls.id}
          stage={cls.stage}
          siblingSlots={listSiblingClasses(cls)
            .filter((s) => s.subject === cls.subject && s.stage === cls.stage)
            .map((s) => formatClassSchedule(s))}
          pausedUntil={cls.paused_until}
          hasSchedule={cls.schedule_type === "fixed" && !!cls.start_time}
          teacherId={cls.teacher_id}
          teachers={teachers}
          canDelete={isAdmin}
          canOpenAssign={canManage}
        />
      </div>

      {cls.deleted_at && (
        <div className="rounded-2xl border border-coral-200 bg-coral-50 px-4 py-3 text-sm text-coral-800 flex flex-wrap items-center gap-3">
          <span>
            🗑 Khách này đã bị xoá{cls.deleted_by ? ` bởi ${getUserById(cls.deleted_by)?.name ?? "?"}` : ""} lúc{" "}
            {localFromSqlUtc(cls.deleted_at).slice(0, 16)} — lịch sử điểm danh, học phí vẫn còn.
          </span>
          <RestoreButton ids={customerClassIds(cls.id)} />
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 [&>*]:min-w-0">
        <div className="space-y-5">
          <Card padded={false}>
            <CardHeader title="Thông tin lớp" />
            <div className="p-5">
              <EditClassForm cls={cls} channels={getLeadSources()} />
            </div>
          </Card>
          {cls.schedule_type === "fixed" && (
            <Card padded={false}>
              <CardHeader title="Buổi học trong tuần" count={weeklySlots.length} />
              <WeeklySlots classId={cls.id} slots={weeklySlots} />
            </Card>
          )}
          {mergeCandidates.length > 0 && (
            <Card padded={false}>
              <CardHeader title="Gộp lớp" />
              <MergeWidget classId={cls.id} name={cls.student_name} candidates={mergeCandidates} />
            </Card>
          )}
        </div>
        <div className="space-y-5">
          <PackageWidget
            // Số gói đổi ở chỗ khác (gia hạn cộng buổi, chỉnh số đã học) thì dựng
            // lại widget để các ô trong form không giữ số cũ — lỡ bấm "Cập nhật
            // gói học" là ghi đè gói về số cũ.
            key={progress ? `${progress.packageId}-${progress.registered}-${progress.bonus}-${progress.courseCount}-${progress.used}` : "none"}
            classId={cls.id}
            subject={cls.subject}
            progress={progress}
            siblingsWithPackage={siblings}
            tuition={tuition}
            canRecordPayment={isAdmin}
            wheelBonus={wheelBonusForPhone(cls.student_phone)}
            looseUsed={progress ? 0 : (looseUsedCounts([cls]).get(cls.id) ?? 0)}
            rateSlot={
              canManage ? (
                <TeacherRatePicker
                  classId={cls.id}
                  classRate={cls.teacher_rate60 ?? null}
                  teacherRate={cls.teacher_id ? (getUserById(cls.teacher_id)?.pay_per_session ?? null) : null}
                  teacherName={cls.teacher_id ? (getUserById(cls.teacher_id)?.name ?? null) : null}
                  minutes={cls.duration_minutes || 60}
                />
              ) : null
            }
          />
          <PaymentWidget
            classId={cls.id}
            history={paymentHistory}
            suggestedPrice={suggestedPrice}
            suggestedLabel={progress ? `${cls.subject} ${progress.registered} tiết` : cls.subject}
            canRecord={isAdmin}
            canDelete={session?.role === "admin"}
          />
          <StudentLinkWidget
            classId={cls.id}
            currentStudentUserId={cls.student_user_id}
            students={students}
          />
          {canManage && (
            <Card padded={false}>
              <CardHeader title="Giáo vụ phụ trách" />
              <div className="p-5">
                <CoordinatorWidget
                  classId={cls.id}
                  current={cls.coordinator_id}
                  staff={staffList.map((u) => ({ id: u.id, name: u.name }))}
                  status={customerBonusStatus(cls.id)}
                />
              </div>
            </Card>
          )}
        </div>
      </div>

      <Card padded={false}>
        <CardHeader
          title="Lịch sử điểm danh"
          count={history.length}
          icon={<IconCalendarCheck className="w-4.5 h-4.5 text-navy-600" />}
          action={
            canManage && proxySlots.length > 0 ? (
              <MakeupAttendanceForm
                mode="admin"
                classes={proxySlots}
                initialClass={proxySlots.some((x) => x.id === cls.id) ? cls.id : proxySlots[0].id}
              />
            ) : undefined
          }
        />
        {history.length === 0 ? (
          <EmptyState
            icon={<IconCalendarCheck className="w-6 h-6" />}
            title="Chưa có dữ liệu điểm danh"
            description="Các buổi học được điểm danh sẽ hiển thị tại đây."
          />
        ) : (
          <TableShell>
            <thead>
              <tr>
                <Th>Ngày</Th>
                {poolIds.length > 1 && <Th>Lịch</Th>}
                <Th>Giáo viên</Th>
                <Th>Trạng thái</Th>
                <Th>Check-in FB</Th>
                <Th>Nội dung bài học</Th>
                <Th>Ghi chú</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-navy-100">
              {history.map((a) => (
                <tr key={a.id} className="hover:bg-ivory-50">
                  <td className="px-4 py-3 tabular text-ink-700 whitespace-nowrap">
                    {vnDate(a.session_date)}
                  </td>
                  {poolIds.length > 1 && (
                    <td className="px-4 py-3 whitespace-nowrap text-xs">
                      {a.class_id === classId ? (
                        <span className="text-ink-500">{slotLabel.get(a.class_id)}</span>
                      ) : (
                        <Link href={`/admin/classes/${a.class_id}`} className="font-semibold text-sky-700 hover:underline">
                          {slotLabel.get(a.class_id) || "Lịch khác"}
                        </Link>
                      )}
                    </td>
                  )}
                  <td className="px-4 py-3 text-ink-700 whitespace-nowrap">{a.teacher_name}</td>
                  <td className="px-4 py-3">
                    <AttendanceStatusCell row={a} sessionNumber={sessionNumbers.get(a.id)} late={lates.get(a.id)} />
                  </td>
                  <td className="px-4 py-3">
                    {a.fb_checkin_confirmed ? (
                      <StatusChip tone="mint">Đã check-in</StatusChip>
                    ) : (
                      <span className="text-ink-400">Chưa</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-ink-600">{a.lesson_content || "–"}</td>
                  <td className="px-4 py-3 text-ink-500">{a.note || "–"}</td>
                </tr>
              ))}
            </tbody>
          </TableShell>
        )}
      </Card>
    </div>
  );
}
