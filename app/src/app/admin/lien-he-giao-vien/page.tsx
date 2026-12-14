import { requireRole } from "@/lib/guard";
import { listBusySlots, listClassesForTeacher, listTeachers } from "@/lib/queries";
import { ADMIN_AREA_ROLES, parseLanguages, parseSubjects } from "@/lib/types";
import { comparePriority, teacherScores } from "@/lib/teacher-score";
import { PageHeader } from "@/components/ui";
import TeacherDirectory, { type DirectoryTeacher } from "./teacher-directory";

/**
 * Danh bạ giáo viên cho giáo vụ chủ động sắp lớp: xếp theo điểm ưu tiên, lọc
 * theo môn, xem lịch tuần (giờ trống) và bấm vào nhóm Zalo của giáo viên để
 * hỏi nhận lớp.
 */
export default async function TeacherContactPage() {
  await requireRole(ADMIN_AREA_ROLES);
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
  const subjects = [...new Set(list.flatMap((t) => t.subjects))].sort((a, b) => a.localeCompare(b, "vi"));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Liên hệ giáo viên"
        subtitle="Hệ thống đề xuất giáo viên theo thứ tự từ trên xuống — liên hệ người ở trên trước. Lọc theo môn, xem giờ trống, rồi bấm nhóm Zalo để hỏi giáo viên nhận lớp."
      />
      <TeacherDirectory teachers={list} subjects={subjects} />
    </div>
  );
}
