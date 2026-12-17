import { requireRole } from "@/lib/guard";
import { listBusySlots, listClassesForTeacher, listTeachers } from "@/lib/queries";
import { ADMIN_AREA_ROLES, MANAGE_ROLES, DAY_LABELS, parseLanguages, parseSubjects } from "@/lib/types";
import { comparePriority, teacherScores } from "@/lib/teacher-score";
import { PageHeader } from "@/components/ui";
import TeacherDirectory, { type DirectoryTeacher } from "./teacher-directory";
import WaitingClasses, { type WaitingItem } from "./waiting-classes";
import { rankTeachersFor, waitingCustomers } from "@/lib/assign-suggest";
import { addDays, toISODate, todayISO } from "@/lib/format";

/**
 * Danh bạ giáo viên cho giáo vụ chủ động sắp lớp: xếp theo điểm ưu tiên, lọc
 * theo môn, xem lịch tuần (giờ trống) và bấm vào nhóm Zalo của giáo viên để
 * hỏi nhận lớp.
 */
export default async function TeacherContactPage() {
  const session = await requireRole(ADMIN_AREA_ROLES);
  const teachers = listTeachers(false).filter((t) => !t.archived_at);
  const scores = teacherScores(teachers);
  const list: DirectoryTeacher[] = [...teachers]
    .sort((a, b) => comparePriority(scores.get(a.id), scores.get(b.id)))
    .map((t, i) => ({
      id: t.id,
      rank: i + 1,
      name: t.name,
      phone: t.phone,
      zalo: t.zalo_group_url ?? null,
      subjects: parseSubjects(t.subjects),
      english: parseLanguages(t.languages).includes("en"),
      // Không gửi điểm / ghi chú đánh giá xuống trang: giáo vụ chỉ thấy thứ tự đề xuất.
      active: scores.get(t.id)?.active ?? 0,
      classes: listClassesForTeacher(t.id).filter((c) => c.status === "active" && !c.deleted_at),
      busy: listBusySlots(t.id),
    }));
  // Lớp do chính người này tạo đang chờ giáo viên — tự sắp luôn.
  const today = todayISO();
  const tomorrow = toISODate(addDays(new Date(`${today}T00:00:00`), 1));
  const waiting: WaitingItem[] = waitingCustomers(session.userId).map((w) => ({
    ids: w.ids,
    name: w.name,
    guardian: w.guardian,
    subject: w.subject,
    schedule: w.schedule,
    firstLabel: w.firstDate
      ? `${w.firstDate === today ? "Hôm nay · " : w.firstDate === tomorrow ? "Ngày mai · " : ""}${
          DAY_LABELS[new Date(`${w.firstDate}T00:00:00`).getDay()]
        } ${w.firstDate.slice(8, 10)}/${w.firstDate.slice(5, 7)}`
      : null,
    urgent: !!w.firstDate && w.firstDate <= tomorrow,
    teachers: rankTeachersFor(w, teachers, scores),
  }));
  const subjects = [...new Set(list.flatMap((t) => t.subjects))].sort((a, b) => a.localeCompare(b, "vi"));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Sắp lớp & liên hệ giáo viên"
        subtitle="Tự sắp giáo viên cho lớp bạn tạo: hệ thống đề xuất giáo viên từ trên xuống — liên hệ người ở trên trước."
      />
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-ink-900">
          📌 Lớp bạn tạo đang chờ giáo viên <span className="text-ink-400 font-normal">({waiting.length})</span>
        </h2>
        <p className="text-sm text-ink-500 -mt-2">
          Giáo viên xếp sẵn từ trên xuống — chọn người ở trên trước, bấm Zalo hỏi nhận lớp, đồng ý thì bấm Giao lớp.
        </p>
        <WaitingClasses items={waiting} />
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-ink-900">👩‍🏫 Danh bạ giáo viên</h2>
        <TeacherDirectory teachers={list} subjects={subjects} canEditLinks={MANAGE_ROLES.includes(session.role)} />
      </section>
    </div>
  );
}
