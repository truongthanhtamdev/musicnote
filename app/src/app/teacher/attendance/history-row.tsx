"use client";

import type { LateVerdict } from "@/lib/late-label";
import { useState } from "react";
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
  editable = true,
}: {
  row: AttendanceRow & { student_name: string; class_messenger_url?: string | null };
  /** Giáo viên chỉ tự sửa trong ngày; qua ngày thì khoá, nhờ quản lý sửa. */
  editable?: boolean;
  /** Buổi thứ mấy của học viên trong gói học. */
  sessionNumber?: number;
  late?: LateVerdict;
}) {
  const [editing, setEditing] = useState(false);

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
            <button type="button" onClick={() => setEditing(false)} className={`${btn.ghost} mt-2`}>
              Đóng
            </button>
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
        {editable ? (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className={`${inlineAction} text-wood-600 hover:text-wood-700 font-semibold text-sm`}
          >
            Sửa
          </button>
        ) : (
          <span className="text-xs text-ink-400 whitespace-nowrap" title="Đã qua ngày — nhắn quản lý nếu cần sửa">
            🔒 Đã khoá
          </span>
        )}
      </td>
    </tr>
  );
}
