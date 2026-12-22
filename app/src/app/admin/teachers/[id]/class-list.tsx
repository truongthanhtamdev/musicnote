"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { customerGroupKey, DAY_ORDER, familyKey, formatClassSchedule, type ClassRow } from "@/lib/types";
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
    // Gom theo bé + phụ huynh + môn, kể cả khi mỗi buổi đang ghi một gói riêng
    // (chưa gộp gói) — để một bé học 2 buổi/tuần không trông như 2 lớp.
    for (const c of classes.filter((x) => !x.merged_into)) {
      const k = customerGroupKey({ ...c, package_id: null });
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

  // Một phụ huynh có nhiều bé (mỗi bé gói / lịch riêng) gom thành một khối —
  // quản lý theo khách là người đóng tiền. Khoá: tên phụ huynh, không có thì số
  // điện thoại, không có nữa thì chính khách đó.
  const families = useMemo(() => {
    const map = new Map<string, ClassRow[][]>();
    for (const list of customers) {
      const k = familyKey(list.find((x) => x.guardian_name?.trim()) ?? list[0]);
      map.set(k, [...(map.get(k) ?? []), list]);
    }
    return [...map.values()];
  }, [customers]);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return families;
    return families.filter((fam) =>
      fam
        .flat()
        .flatMap((c) => [c.student_name, c.guardian_name ?? "", c.subject, formatClassSchedule(c)])
        .join(" ")
        .toLowerCase()
        .includes(needle)
    );
  }, [families, q]);

  // Khách mà mọi buổi đều đã ngừng thì không còn "đang phụ trách": dồn xuống mục
  // "Đã ngừng" gập lại ở cuối để danh sách chính chỉ còn lớp đang dạy.
  const stopped = (fam: ClassRow[][]) => fam.flat().every((x) => x.status === "ended");
  const activeRows = rows.filter((fam) => !stopped(fam));
  const stoppedRows = rows.filter(stopped);

  const renderFamily = (fam: ClassRow[][]) => {
    const all = fam.flat();
    const head = all.find((x) => x.guardian_name?.trim()) ?? all[0];
    const parent = head.guardian_name?.trim() && head.guardian_name.trim() !== head.student_name.trim() ? head.guardian_name.trim() : null;
    const fixedAt = all.some((x) => x.schedule_fixed_at);
    const kids = [...new Set(all.map((x) => x.student_name))];
    // "Chưa rà": giáo viên chưa bấm lưu khách này ở trang Cập nhật lớp lần nào.
    const unchecked = !stopped(fam) && fam.some((list) => !list.some((x) => x.info_checked_at));
    return (
      <li
        key={head.id}
        className={`px-5 py-2 flex items-start gap-2 text-sm transition ${
          fixedAt ? "bg-amber-50 hover:bg-amber-100" : "hover:bg-ivory-50"
        }`}
        title={fixedAt ? "Giáo viên đã sửa lịch lớp này ở trang Cập nhật lớp" : undefined}
      >
        <div className="min-w-0 flex-1">
          {/* Tên phụ huynh trước, bé sau — quản lý theo khách (người đóng tiền). */}
          <Link href={`/admin/classes/${fam[0][0].id}`} className="font-medium text-ink-900 hover:underline">
            {parent ? `PH ${parent}` : head.student_name}
            {parent && fam.length === 1 && <span className="font-normal text-ink-500"> · {kids.join(", ")}</span>}
          </Link>
          {fam.length > 1 && <span className="ml-1.5 text-[11px] font-semibold text-wood-700">{kids.length} bé · {fam.length} lớp</span>}
          {fam.length === 1 && liveOf(fam[0]).length > 1 && (
            <span className="ml-1.5 text-[11px] font-semibold text-navy-600">{liveOf(fam[0]).length} buổi/tuần</span>
          )}
          {fixedAt && <span className="ml-1.5 text-[11px] font-semibold text-amber-700">🟨 GV sửa lịch</span>}
          {unchecked && (
            <span
              className="ml-1.5 inline-block whitespace-nowrap rounded-md bg-coral-50 px-1.5 py-0.5 text-[11px] font-semibold text-coral-600"
              title="Giáo viên chưa rà (chưa bấm lưu) khách này ở trang Cập nhật lớp"
            >
              Chưa rà
            </span>
          )}
          {fam.length > 1 && (
            <ul className="mt-1 space-y-1 border-l-2 border-wood-200 pl-2.5">
              {fam.map((list) => (
                <li key={list[0].id} className="flex items-start gap-2 text-[13px]">
                  <Link href={`/admin/classes/${list[0].id}`} className="min-w-0 flex-1 text-ink-800 hover:underline">
                    {[...new Set(list.map((x) => x.student_name))].join(", ")}
                    <span className="text-ink-500"> · {list[0].subject}</span>
                    {liveOf(list).length > 1 && (
                      <span className="ml-1 text-[11px] font-semibold text-navy-600">{liveOf(list).length} buổi/tuần</span>
                    )}
                  </Link>
                  <Schedules list={list} />
                </li>
              ))}
            </ul>
          )}
        </div>
        <GroupLinkChips
          groupUrl={all.find((x) => x.messenger_url)?.messenger_url}
          facebookUrl={all.find((x) => x.facebook_url)?.facebook_url}
        />
        {fam.length === 1 && <Schedules list={fam[0]} />}
      </li>
    );
  };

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
        <>
          {activeRows.length > 0 ? (
            <ul className="divide-y divide-navy-100">{activeRows.map(renderFamily)}</ul>
          ) : (
            <p className="px-5 py-3 text-sm text-ink-400">Không có lớp nào đang học.</p>
          )}
          {stoppedRows.length > 0 && (
            <details className="border-t border-navy-100">
              <summary className="cursor-pointer px-5 py-2 text-xs font-semibold text-ink-500 hover:text-ink-700">
                Đã ngừng học ({stoppedRows.length}) — mọi buổi đều đã ngừng, không tính vào số lớp
              </summary>
              <ul className="divide-y divide-navy-100 opacity-70">{stoppedRows.map(renderFamily)}</ul>
            </details>
          )}
        </>
      )}

      {q && rows.length > 0 && (
        <p className="px-5 py-2 text-xs text-ink-400 border-t border-navy-100">
          {rows.length}/{families.length} khách khớp với &ldquo;{q}&rdquo;
        </p>
      )}
    </>
  );
}

const liveOf = (list: ClassRow[]) => list.filter((x) => x.status !== "ended");

/** Lịch các buổi của một lớp; buổi đã ngừng gạch ngang. */
function Schedules({ list }: { list: ClassRow[] }) {
  return (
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
  );
}
