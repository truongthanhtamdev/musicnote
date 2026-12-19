import { getPackageProgressForClasses } from "./queries";
import { foldVietnamese, localFromSqlUtc } from "./format";
import { classStage, DAY_ORDER, personKey, type ClassRow } from "./types";

/**
 * Một khách = một dòng, đúng như file Excel của trung tâm: gộp các buổi trong
 * tuần (cùng gói, hoặc cùng người + môn khi chưa có gói). Dùng chung cho trang
 * Cập nhật lớp của giáo viên và trang "GV cập nhật học viên" của quản trị, để
 * hai bên nhìn đúng một bộ số.
 */
export interface CustomerInfo {
  mainId: number;
  ids: number[];
  code: string | null;
  customer: string;
  child: string | null;
  subject: string;
  teacherId: number | null;
  flexible: boolean;
  slots: { id: number; day: number; time: string }[];
  courseCount: number | null;
  total: number | null;
  bonus: number;
  used: number | null;
  stage: string;
  pausedUntil: string | null;
  link: string | null;
  personal: string | null;
  /** Giờ địa phương "YYYY-MM-DD HH:MM" lần giáo viên rà gần nhất. */
  checkedAt: string | null;
  scheduleFixedAt: string | null;
}

export function customerGroupKey(c: ClassRow): string {
  // Chưa có gói: cùng bé + cùng phụ huynh + cùng môn (khớp listPackageSlots trong lib/queries).
  return c.package_id
    ? `p${c.package_id}`
    : `${personKey(c)}|${foldVietnamese((c.guardian_name ?? "").trim().toLowerCase())}|${c.subject}`;
}

export function buildCustomerInfo<T extends ClassRow>(classes: T[]): (CustomerInfo & { classes: T[] })[] {
  const progress = getPackageProgressForClasses(classes);
  const groups = new Map<string, T[]>();
  for (const c of classes) {
    const key = customerGroupKey(c);
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }
  return [...groups.values()].map((list) => {
    const sorted = [...list].sort(
      (a, b) => DAY_ORDER.indexOf(a.day_of_week) - DAY_ORDER.indexOf(b.day_of_week) || a.start_time.localeCompare(b.start_time)
    );
    const main = sorted.find((c) => c.status === "active") ?? sorted[0];
    const p = main.package_id ? progress.get(main.package_id) : undefined;
    const checked = list.map((c) => c.info_checked_at).filter(Boolean).sort().pop() ?? null;
    const fixed = list.map((c) => c.schedule_fixed_at).filter(Boolean).sort().pop() ?? null;
    return {
      mainId: main.id,
      ids: list.map((c) => c.id),
      classes: sorted,
      code: list.find((c) => c.code)?.code ?? null,
      customer: main.guardian_name || main.student_name,
      child: main.guardian_name ? main.student_name : null,
      subject: main.subject,
      teacherId: main.teacher_id ?? null,
      flexible: list.every((c) => c.schedule_type === "flexible"),
      slots: sorted
        .filter((c) => c.schedule_type === "fixed")
        .map((c) => ({ id: c.id, day: c.day_of_week, time: c.start_time })),
      courseCount: p?.courseCount ?? null,
      total: p?.registered ?? null,
      bonus: p?.bonus ?? 0,
      used: p?.used ?? null,
      stage: main.stage,
      pausedUntil: main.paused_until,
      link: list.find((c) => c.messenger_url)?.messenger_url ?? null,
      personal: list.find((c) => c.facebook_url)?.facebook_url ?? null,
      checkedAt: checked ? localFromSqlUtc(checked) : null,
      scheduleFixedAt: fixed ? localFromSqlUtc(fixed) : null,
    };
  });
}

/** Nhãn trạng thái đúng chữ trong file trung tâm (nhập lại file vẫn khớp). */
export const stageLabel = (stage: string) => classStage(stage).label;
