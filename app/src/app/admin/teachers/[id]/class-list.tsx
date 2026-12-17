"use client";

import { openZaloApp } from "@/lib/open-app";
import Link from "next/link";
import { useMemo, useState } from "react";
import { formatClassSchedule, type ClassRow } from "@/lib/types";
import { IconSearch } from "@/components/icons";
import { EmptyState, field } from "@/components/ui";
import { IconClasses } from "@/components/icons";
import { normalizeFacebookUrl } from "@/lib/format";

/** Chỉ nhận link http(s) — link nhập tay có thể là chữ bất kỳ. */
function httpUrl(url: string | null | undefined): string | null {
  const v = url?.trim();
  return v && /^https?:\/\//i.test(v) ? v : null;
}

/** Nút mở nhóm / Facebook khách ở tab mới; chưa có link thì hiện mờ để biết còn thiếu. */
function OpenLink({ href, label, title, tone }: { href: string | null; label: string; title: string; tone: "sky" | "wood" }) {
  const cls =
    tone === "sky"
      ? "bg-sky-50 text-sky-700 ring-sky-200 hover:bg-sky-100"
      : "bg-wood-50 text-wood-700 ring-wood-200 hover:bg-wood-100";
  if (!href)
    return (
      <span className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold text-ink-400 opacity-50 ring-1 ring-ivory-200" title={`${title} — chưa có link`}>
        {label}
      </span>
    );
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" title={title} onClick={(e) => openZaloApp(e, href)} className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${cls}`}>
      {label}
    </a>
  );
}

/**
 * Danh sách lớp của một giáo viên kèm ô tìm nhanh. Giáo viên dạy vài chục lớp
 * thì cuộn tay tìm rất mệt, nên lọc ngay tại chỗ theo tên học viên, tên khách
 * hàng, bộ môn hoặc lịch học ("T3", "15:00").
 */
export default function TeacherClassList({ classes }: { classes: ClassRow[] }) {
  const [q, setQ] = useState("");

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return classes;
    return classes.filter((c) =>
      [c.student_name, c.guardian_name ?? "", c.subject, formatClassSchedule(c)]
        .join(" ")
        .toLowerCase()
        .includes(needle)
    );
  }, [classes, q]);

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
          {rows.map((c) => (
            <li
              key={c.id}
              className={`px-5 py-2 flex items-center gap-2 text-sm transition ${
                c.schedule_fixed_at ? "bg-amber-50 hover:bg-amber-100" : "hover:bg-ivory-50"
              }`}
              title={c.schedule_fixed_at ? "Giáo viên đã sửa lịch lớp này ở trang Cập nhật lớp" : undefined}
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
                {c.schedule_fixed_at && <span className="ml-1.5 text-[11px] font-semibold text-amber-700">🟨 GV sửa lịch</span>}
              </Link>
              <OpenLink href={httpUrl(c.messenger_url)} label="💬 Nhóm" title="Mở nhóm Facebook/Zalo của lớp" tone="sky" />
              <OpenLink
                href={c.facebook_url ? httpUrl(normalizeFacebookUrl(c.facebook_url)) : null}
                label="👤 Khách"
                title="Mở Facebook cá nhân của khách"
                tone="wood"
              />
              <span className="text-ink-500 tabular shrink-0">{formatClassSchedule(c)}</span>
            </li>
          ))}
        </ul>
      )}

      {q && rows.length > 0 && (
        <p className="px-5 py-2 text-xs text-ink-400 border-t border-navy-100">
          {rows.length}/{classes.length} lớp khớp với &ldquo;{q}&rdquo;
        </p>
      )}
    </>
  );
}
