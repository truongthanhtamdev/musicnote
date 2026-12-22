import { ATTENDANCE_STATUS_LABELS, hasRescheduleInfo, type AttendanceRow } from "@/lib/types";
import { StatusChip, type ChipTone } from "./ui";
import { IconAlert, IconCheckCircle } from "./icons";
import { lateLabel, type LateVerdict } from "@/lib/late-label";
import { localFromSqlUtc } from "@/lib/format";

/** "2026-12-19 08:51" → "19/12 08:51" */
const dm = (local: string) => `${local.slice(8, 10)}/${local.slice(5, 7)} ${local.slice(11, 16)}`;

const STATUS_TONE: Record<string, ChipTone> = {
  completed: "mint",
  teacher_absent: "coral",
  student_absent: "amber",
  rescheduled: "navy",
};

/** Status label + số buổi/buổi thử + buổi vắng không báo + ngày giờ học bù đã chốt — dùng chung cho mọi bảng điểm danh. */
export function AttendanceStatusCell({
  row,
  sessionNumber,
  late,
}: {
  row: Pick<
    AttendanceRow,
    "status" | "is_trial" | "rescheduled_to_date" | "rescheduled_to_time" | "counts_as_used" | "teacher_edited_at" | "proxy_by"
  >;
  /** Buổi thứ mấy của học viên, tính từ sessionNumberMap(). */
  sessionNumber?: number;
  /** Buổi điểm danh bù: trễ bao lâu, có được tha không (lateVerdictsFor). */
  late?: LateVerdict;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <StatusChip
        tone={STATUS_TONE[row.status] ?? "neutral"}
        icon={
          row.status === "completed" ? (
            <IconCheckCircle className="w-3.5 h-3.5" />
          ) : (
            <IconAlert className="w-3.5 h-3.5" />
          )
        }
      >
        {ATTENDANCE_STATUS_LABELS[row.status]}
      </StatusChip>

      {row.counts_as_used ? <StatusChip tone="amber">Off không phép · tính 1 buổi</StatusChip> : null}

      {row.is_trial ? (
        <StatusChip tone="wood">Buổi học thử</StatusChip>
      ) : sessionNumber !== undefined ? (
        <StatusChip tone="navy">Buổi {sessionNumber}</StatusChip>
      ) : null}

      {row.teacher_edited_at && (
        <span className="basis-full text-[11px] font-semibold text-amber-700" title="Giáo viên tự sửa lại sau ngày học — xem chi tiết ở Nhật ký">
          ✎ GV sửa lại {dm(localFromSqlUtc(row.teacher_edited_at))}
        </span>
      )}

      {row.proxy_by ? (
        <span className="basis-full text-[11px] font-semibold text-navy-600" title="Quản trị điểm danh hộ giáo viên — xem chi tiết ở Nhật ký">
          ✓ QT điểm danh hộ
        </span>
      ) : null}

      {late && (
        <span
          className={`basis-full text-[11px] font-semibold ${late.verdict === "free" ? "text-amber-700" : "text-coral-600"}`}
        >
          {late.verdict === "free" ? "⏰ " : "⛔ "}
          {lateLabel(late)}
        </span>
      )}

      {hasRescheduleInfo(row.status) && row.rescheduled_to_date && (
        <span className="basis-full text-xs text-ink-500 tabular">
          → {row.rescheduled_to_date}
          {row.rescheduled_to_time ? ` ${row.rescheduled_to_time}` : ""}
        </span>
      )}
    </div>
  );
}
