import {
  annotateSchedule,
  getPackageProgress,
  listClasses,
  looseUsedCounts,
  type ClassWithSchedule,
  type PackageProgress,
} from "@/lib/queries";

export type PackageSP = {
  q?: string;
  subject?: string;
  teacherId?: string;
  /** Số tiết của gói (20/50/100), hoặc "none" để xem các lớp chưa đăng ký gói. */
  pkg?: string;
  remaining?: string;
  /** "1" = chỉ học viên đã học vượt số tiết của gói (cần thu thêm / gia hạn). */
  over?: string;
  /** "1" = xem các lớp đã tick DONE (mặc định ẩn đi). */
  done?: string;
  /** Lọc theo trạng thái học (Đang học, chưa đóng HP…). */
  stage?: string;
  /** Lọc theo ngày bắt đầu khóa (YYYY-MM-DD): từ ngày … đến ngày. */
  from?: string;
  to?: string;
  page?: string;
};

export interface PackageRow {
  cls: ClassWithSchedule;
  /** null khi lớp chưa đăng ký gói học nào. */
  progress: PackageProgress | null;
  /** Lớp chưa có gói: số buổi chính thức đã học (vẫn đếm khi chưa đăng ký gói). */
  looseUsed: number | null;
  /** Mọi buổi trong tuần của khách (dùng chung gói) — gộp lại thành một dòng. */
  slots: ClassWithSchedule[];
}

export function listPackageRows(): PackageRow[] {
  // Một khách học nhiều buổi/tuần (đã gộp lớp, dùng chung gói) chỉ hiện một
  // dòng — số tiết là của cả gói, không lặp lại mỗi buổi một dòng. Buổi đã
  // "Ngừng" riêng có trạng thái khác nên vẫn tách dòng.
  const rows: PackageRow[] = [];
  const byPackage = new Map<string, PackageRow>();
  // Buổi trùng thứ + giờ đã ngừng khi gộp lớp (merged_into) không hiện thành dòng riêng.
  const classes = annotateSchedule(listClasses().filter((c) => !c.merged_into));
  const loose = looseUsedCounts(classes);
  for (const cls of classes) {
    const key = cls.package_id ? `${cls.package_id}|${cls.stage}` : null;
    const existing = key ? byPackage.get(key) : undefined;
    if (existing) {
      existing.slots.push(cls);
      continue;
    }
    const row: PackageRow = { cls, progress: getPackageProgress(cls), looseUsed: loose.get(cls.id) ?? null, slots: [cls] };
    if (key) byPackage.set(key, row);
    rows.push(row);
  }
  return rows;
}

/**
 * Lọc và sắp xếp đúng như trên màn hình, dùng chung cho cả trang và file CSV
 * để file xuất ra luôn khớp với những gì đang xem.
 */
export function filterPackageRows(rows: PackageRow[], sp: PackageSP): PackageRow[] {
  const wantsNoPackage = sp.pkg === "none";
  const q = (sp.q || "").trim().toLowerCase();

  return rows
    .filter(({ cls, progress, slots }) => {
      // Tick DONE xong thì ẩn khỏi danh sách; bấm "Đã DONE" mới xem lại.
      if (sp.done ? cls.stage !== "done" : cls.stage === "done") return false;
      if (!sp.done && !sp.stage && (wantsNoPackage ? progress !== null : progress === null)) return false;
      if (
        q &&
        !cls.student_name.toLowerCase().includes(q) &&
        !(cls.guardian_name || "").toLowerCase().includes(q)
      ) {
        return false;
      }
      if (sp.stage && cls.stage !== sp.stage) return false;
      if (sp.subject && cls.subject !== sp.subject) return false;
      if (sp.teacherId && !slots.some((c) => String(c.teacher_id ?? "") === sp.teacherId)) return false;
      // Ngày bắt đầu khóa; lớp chưa có gói thì lấy ngày tạo lớp.
      const start = progress?.startedAt ?? cls.created_at.slice(0, 10);
      if (sp.from && start < sp.from) return false;
      if (sp.to && start > sp.to) return false;
      if (!progress) return true;
      if (sp.pkg && !wantsNoPackage && String(progress.total) !== sp.pkg) return false;
      if (sp.remaining && progress.remaining > Number(sp.remaining)) return false;
      if (sp.over && progress.used <= progress.total) return false;
      return true;
    })
    // Còn ít tiết nhất lên đầu vì đó là lớp cần gia hạn trước. Nhóm chưa có
    // gói thì xếp lớp mới tạo lên đầu — đó là lớp cần điền gói ngay.
    .sort((a, b) =>
      a.progress && b.progress
        ? a.progress.remaining - b.progress.remaining
        : b.cls.created_at.localeCompare(a.cls.created_at)
    );
}
