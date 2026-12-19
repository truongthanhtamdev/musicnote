import { getSession } from "@/lib/auth";
import { getPackageProgressForClasses, listClassesForTeacher } from "@/lib/queries";
import { classStage, DAY_ORDER, formatClassSchedule, personKey } from "@/lib/types";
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
    const key = c.package_id ? `p${c.package_id}` : `${personKey(c)}|${c.subject}`;
    const t = trash.get(key) ?? { ids: [], name: c.guardian_name || c.student_name, subject: c.subject, schedule: [], at: c.deleted_at! };
    t.ids.push(c.id);
    if (c.schedule_type === "fixed" && c.start_time) t.schedule.push(formatClassSchedule(c));
    if (c.deleted_at! > t.at) t.at = c.deleted_at!;
    trash.set(key, t);
  }
  const deleted = [...trash.values()]
    .sort((a, b) => b.at.localeCompare(a.at))
    .map((t) => ({ ...t, at: localFromSqlUtc(t.at) }));
  const progress = getPackageProgressForClasses(classes);

  const groups = new Map<string, typeof classes>();
  for (const c of classes) {
    const key = c.package_id ? `p${c.package_id}` : `${personKey(c)}|${c.subject}`;
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }

  const rows: InfoRow[] = [...groups.values()].map((list) => {
    const sorted = [...list].sort(
      (a, b) => DAY_ORDER.indexOf(a.day_of_week) - DAY_ORDER.indexOf(b.day_of_week) || a.start_time.localeCompare(b.start_time)
    );
    const main = sorted.find((c) => c.status === "active") ?? sorted[0];
    const p = main.package_id ? progress.get(main.package_id) : undefined;
    const checked = list.map((c) => c.info_checked_at).filter(Boolean).sort().pop() ?? null;
    const fixed = list.map((c) => c.schedule_fixed_at).filter(Boolean).sort().pop() ?? null;
    const st = classStage(main.stage);
    return {
      mainId: main.id,
      ids: list.map((c) => c.id),
      code: list.find((c) => c.code)?.code ?? null,
      customer: main.guardian_name || main.student_name,
      child: main.guardian_name ? main.student_name : null,
      subject: main.subject,
      flexible: list.every((c) => c.schedule_type === "flexible"),
      slots: sorted
        .filter((c) => c.schedule_type === "fixed")
        .map((c) => ({ id: c.id, day: c.day_of_week, time: c.start_time })),
      courseCount: p?.courseCount ?? null,
      total: p?.registered ?? null,
      bonus: p?.bonus ?? 0,
      used: p?.used ?? null,
      stage: main.stage,
      stageLabel: st.label,
      stageClass: st.className,
      pausedUntil: main.paused_until,
      link: list.find((c) => c.messenger_url)?.messenger_url ?? null,
      personal: list.find((c) => c.facebook_url)?.facebook_url ?? null,
      checkedAt: checked ? localFromSqlUtc(checked) : null,
      scheduleFixedAt: fixed ? localFromSqlUtc(fixed) : null,
    };
  });
  rows.sort((a, b) => Number(!!a.checkedAt) - Number(!!b.checkedAt) || a.customer.localeCompare(b.customer, "vi"));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Cập nhật lớp"
        subtitle="Rà lại từng khách cho khớp với file của trung tâm: mã HV, lịch học, khóa, số tiết, trạng thái và link nhóm lớp. Sửa xong bấm Lưu — lớp nào sửa lịch sẽ được tô vàng để quản lý kiểm tra."
      />
      <InfoTable rows={rows} deleted={deleted} />
    </div>
  );
}
