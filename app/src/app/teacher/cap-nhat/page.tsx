import { getSession } from "@/lib/auth";
import { listClassesForTeacher } from "@/lib/queries";
import { classStage, formatClassSchedule } from "@/lib/types";
import { buildCustomerInfo, customerGroupKey } from "@/lib/customer-info";
import { localFromSqlUtc } from "@/lib/format";
import { PageHeader } from "@/components/ui";
import InfoTable, { type InfoRow } from "./info-table";

/**
 * Giáo viên tự rà thông tin lớp của mình cho khớp với file Excel của trung
 * tâm: mỗi khách một dòng (gộp các buổi trong tuần), đủ các cột như file.
 */
export default async function TeacherClassInfoPage() {
  const session = await getSession();
  const all = listClassesForTeacher(session!.userId);
  const classes = all.filter((c) => c.status !== "ended" && !c.deleted_at);
  // Khách đã xoá (thùng rác) — gom theo khách để khôi phục một lần.
  const trash = new Map<string, { ids: number[]; name: string; subject: string; schedule: string[]; at: string }>();
  for (const c of all.filter((x) => x.deleted_at)) {
    const key = customerGroupKey(c);
    const t = trash.get(key) ?? { ids: [], name: c.guardian_name || c.student_name, subject: c.subject, schedule: [], at: c.deleted_at! };
    t.ids.push(c.id);
    if (c.schedule_type === "fixed" && c.start_time) t.schedule.push(formatClassSchedule(c));
    if (c.deleted_at! > t.at) t.at = c.deleted_at!;
    trash.set(key, t);
  }
  const deleted = [...trash.values()]
    .sort((a, b) => b.at.localeCompare(a.at))
    .map((t) => ({ ...t, at: localFromSqlUtc(t.at) }));
  const rows: InfoRow[] = buildCustomerInfo(classes).map((r) => {
    const st = classStage(r.stage);
    return {
      mainId: r.mainId,
      ids: r.ids,
      code: r.code,
      customer: r.customer,
      child: r.child,
      subject: r.subject,
      flexible: r.flexible,
      slots: r.slots,
      courseCount: r.courseCount,
      total: r.total,
      bonus: r.bonus,
      used: r.used,
      stage: r.stage,
      stageLabel: st.label,
      stageClass: st.className,
      pausedUntil: r.pausedUntil,
      link: r.link,
      personal: r.personal,
      checkedAt: r.checkedAt,
      scheduleFixedAt: r.scheduleFixedAt,
    };
  });
  rows.sort((a, b) => Number(!!a.checkedAt) - Number(!!b.checkedAt) || a.customer.localeCompare(b.customer, "vi"));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Cập nhật lớp"
        subtitle="Rà lịch học và trạng thái từng khách rồi bấm Lưu — lớp nào sửa lịch được tô vàng 2 ngày để quản lý kiểm tra. Tên, mã HV, khóa, số tiết, link nhóm do trung tâm cập nhật; sai thì nhắn quản lý."
      />
      <InfoTable rows={rows} deleted={deleted} />
    </div>
  );
}
