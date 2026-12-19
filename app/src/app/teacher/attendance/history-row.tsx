"use client";

import type { LateVerdict } from "@/lib/late-label";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { deleteAttendanceAction } from "@/actions/attendance";
import { vnDate } from "@/lib/format";
import AttendanceForm from "../attendance-form";
import { AttendanceStatusCell } from "@/components/attendance-status-cell";
import { Avatar, btn, inlineAction } from "@/components/ui";
import { DAY_LABELS, type AttendanceRow } from "@/lib/types";

/** "T2 28/09" */
function dayLabel(iso: string): string {
  return `${DAY_LABELS[new Date(`${iso}T00:00:00`).getDay()]} ${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}

export default function TeacherAttendanceHistoryRow({
  row,
  sessionNumber,
  late,
  lockReason = null,
}: {
  row: AttendanceRow & { student_name: string; class_messenger_url?: string | null };
  /** Lý do không tự sửa được nữa (tháng đã chốt công); null = được sửa / xoá. */
  lockReason?: string | null;
  /** Buổi thứ mấy của học viên trong gói học. */
  sessionNumber?: number;
  late?: LateVerdict;
}) {
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const remove = () => {
    if (!confirm(`Xoá buổi điểm danh ngày ${vnDate(row.session_date)} của ${row.student_name}? Chỉ xoá khi điểm danh nhầm (nhầm lớp, nhầm ngày, bị trùng).`)) return;
    startTransition(async () => {
      const res = await deleteAttendanceAction(row.id);
      if (res.error) setError(res.error);
      else {
        setEditing(false);
        router.refresh();
      }
    });
  };

  if (editing) {
    return (
      <tr className="bg-wood-50/50">
        <td className="px-2.5 sm:px-4 py-3 tabular whitespace-nowrap align-top hidden sm:table-cell">
          {dayLabel(row.session_date)}
        </td>
        <td className="px-2.5 sm:px-4 py-3 font-medium text-ink-900 align-top">
          {row.student_name}
          <span className="sm:hidden block text-xs font-normal text-ink-500 tabular">{dayLabel(row.session_date)}</span>
        </td>
        <td colSpan={5} className="px-2.5 sm:px-4 py-3">
          <div className="max-w-xl">
            <AttendanceForm
              classId={row.class_id}
              sessionDate={row.session_date}
              existing={row}
              sessionNumber={sessionNumber}
              messengerUrl={row.class_messenger_url}
              studentName={row.student_name}
              onSuccess={() => setEditing(false)}
            />
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => setEditing(false)} className={btn.ghost}>
                Đóng
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={remove}
                className="ml-auto rounded-lg border border-coral-100 bg-white px-3 py-1.5 text-xs font-semibold text-coral-600 hover:bg-coral-50 disabled:opacity-60"
              >
                {pending ? "Đang xoá..." : "🗑 Xoá buổi điểm danh nhầm"}
              </button>
            </div>
            {error && <p className="mt-1 text-xs text-coral-700">{error}</p>}
          </div>
        </td>
      </tr>
    );
  }

  return (
    <tr className="hover:bg-ivory-50">
      <td className="px-2.5 sm:px-4 py-3 tabular text-ink-700 whitespace-nowrap hidden sm:table-cell">
        {dayLabel(row.session_date)}
      </td>
      <td className="px-2.5 sm:px-4 py-3 min-w-0">
        <span className="flex items-center gap-2 font-medium text-ink-900">
          <span className="hidden sm:inline-flex">
            <Avatar name={row.student_name} className="w-7 h-7 text-[10px]" />
          </span>
          {row.student_name}
        </span>
        {/* Điện thoại: ngày + nội dung bài nằm ngay dưới tên, khỏi cuộn ngang. */}
        <span className="sm:hidden block text-xs text-ink-500 tabular mt-0.5">{dayLabel(row.session_date)}</span>
        {row.lesson_content && (
          <span className="sm:hidden block text-xs text-ink-600 mt-0.5 line-clamp-2">{row.lesson_content}</span>
        )}
      </td>
      <td className="px-2.5 sm:px-4 py-3">
        <AttendanceStatusCell row={row} sessionNumber={sessionNumber} late={late} />
      </td>
      <td className="px-2.5 sm:px-4 py-3 tabular text-ink-500 hidden sm:table-cell">{row.check_in_time || "–"}</td>
      <td className="px-2.5 sm:px-4 py-3 text-ink-600 max-w-[220px] hidden sm:table-cell">
        <span className="block truncate" title={row.lesson_content || undefined}>
          {row.lesson_content || "–"}
        </span>
      </td>
      <td className="px-2.5 sm:px-4 py-3 text-ink-500 max-w-[160px] hidden sm:table-cell">
        <span className="block truncate" title={row.note || undefined}>
          {row.note || "–"}
        </span>
      </td>
      <td className="px-2.5 sm:px-4 py-3 text-right">
        {!lockReason ? (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className={`${inlineAction} text-wood-600 hover:text-wood-700 font-semibold text-sm`}
          >
            Sửa
          </button>
        ) : (
          <span className="text-xs text-ink-400 whitespace-nowrap" title={lockReason}>
            🔒 Đã khoá
          </span>
        )}
      </td>
    </tr>
  );
}
