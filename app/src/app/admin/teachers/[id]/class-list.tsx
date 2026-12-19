"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { customerGroupKey, DAY_ORDER, formatClassSchedule, type ClassRow } from "@/lib/types";
import { IconSearch } from "@/components/icons";
import { EmptyState, field } from "@/components/ui";
import { IconClasses } from "@/components/icons";
import { GroupLinkChips } from "@/components/group-link-chips";

/**
 * Danh sách lớp của một giáo viên kèm ô tìm nhanh. Giáo viên dạy vài chục lớp
 * thì cuộn tay tìm rất mệt, nên lọc ngay tại chỗ theo tên học viên, tên khách
 * hàng, bộ môn hoặc lịch học ("T3", "15:00").
 */
export default function TeacherClassList({ classes }: { classes: ClassRow[] }) {
  const [q, setQ] = useState("");

  // Một khách học nhiều buổi/tuần (cùng gói, hoặc cùng bé + phụ huynh + môn) hiện một dòng, ghi đủ các buổi.
  const customers = useMemo(() => {
    const map = new Map<string, ClassRow[]>();
    // Buổi trùng đã ngừng khi gộp lớp thì không hiện.
    for (const c of classes.filter((x) => !x.merged_into)) {
      const k = customerGroupKey(c);
      map.set(k, [...(map.get(k) ?? []), c]);
    }
    return [...map.values()].map((list) =>
      [...list].sort(
        (a, b) =>
          Number(a.status === "ended") - Number(b.status === "ended") ||
          DAY_ORDER.indexOf(a.day_of_week) - DAY_ORDER.indexOf(b.day_of_week) || a.start_time.localeCompare(b.start_time)
      )
    );
  }, [classes]);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return customers;
    return customers.filter((list) =>
      [list[0].student_name, list[0].guardian_name ?? "", list[0].subject, ...list.map(formatClassSchedule)]
        .join(" ")
        .toLowerCase()
        .includes(needle)
    );
  }, [customers, q]);

  return (
    <>
      <div className="px-5 pb-3 pt-1 relative">
        <IconSearch className="w-4 h-4 absolute left-8 top-1/2 -translate-y-1/2 text-ink-400 pointer-events-none" />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Tìm học viên, bộ môn hoặc giờ học..."
          aria-label="Tìm lớp của giáo viên này"
          className={`${field} pl-9`}
        />
      </div>

      {rows.length === 0 ? (
        <EmptyState
          icon={<IconClasses className="w-6 h-6" />}
          title={q ? "Không có lớp nào khớp" : "Chưa được giao lớp nào"}
          description={
            q ? `Không tìm thấy lớp nào cho "${q}".` : "Giao lớp cho giáo viên này ở trang Giao lớp."
          }
        />
      ) : (
        <ul className="divide-y divide-navy-100 max-h-80 overflow-y-auto scroll-thin">
          {rows.map((list) => {
            const c = list[0];
            const fixedAt = list.some((x) => x.schedule_fixed_at);
            const live = list.filter((x) => x.status !== "ended");
            return (
              <li
                key={c.id}
                className={`px-5 py-2 flex items-center gap-2 text-sm transition ${
                  fixedAt ? "bg-amber-50 hover:bg-amber-100" : "hover:bg-ivory-50"
                }`}
                title={fixedAt ? "Giáo viên đã sửa lịch lớp này ở trang Cập nhật lớp" : undefined}
              >
                <Link href={`/admin/classes/${c.id}`} className="min-w-0 flex-1 font-medium text-ink-900 truncate hover:underline">
                  {/* Tên phụ huynh trước, bé sau — quản lý theo khách (người đóng tiền). */}
                  {c.guardian_name && c.guardian_name.trim() !== c.student_name.trim() ? (
                    <>
                      PH {c.guardian_name}
                      <span className="font-normal text-ink-500"> · {c.student_name}</span>
                    </>
                  ) : (
                    c.student_name
                  )}
                  {live.length > 1 && <span className="ml-1.5 text-[11px] font-semibold text-navy-600">{live.length} buổi/tuần</span>}
                  {fixedAt && <span className="ml-1.5 text-[11px] font-semibold text-amber-700">🟨 GV sửa lịch</span>}
                </Link>
                <GroupLinkChips
                  groupUrl={list.find((x) => x.messenger_url)?.messenger_url}
                  facebookUrl={list.find((x) => x.facebook_url)?.facebook_url}
                />
                <span className="text-ink-500 tabular shrink-0 text-right">
                  {list.map((x) => (
                    <span
                      key={x.id}
                      className={`block ${x.status === "ended" ? "line-through text-ink-300" : ""}`}
                      title={x.status === "ended" ? "Buổi đã ngừng" : undefined}
                    >
                      {formatClassSchedule(x)}
                    </span>
                  ))}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {q && rows.length > 0 && (
        <p className="px-5 py-2 text-xs text-ink-400 border-t border-navy-100">
          {rows.length}/{customers.length} khách khớp với &ldquo;{q}&rdquo;
        </p>
      )}
    </>
  );
}
