"use client";

import { GroupNameCopy } from "@/components/group-name-copy";
import { useActionState, useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { updateClassAction, deleteClassAction, endWeeklySlotAction } from "@/actions/classes";
import { UsedSessionsEditor } from "@/components/used-sessions-editor";
import { MonthPlanner } from "@/components/month-planner";
import AddSlotForm from "./add-slot-form";
import type { FormState } from "@/actions/teachers";
import {
  DAY_LABELS,
  DAY_ORDER,
  DURATION_OPTIONS,
  SUBJECT_SUGGESTIONS,
  LANGUAGE_LABELS,
  SCHEDULE_TYPE_LABELS,
  facebookGroupName,
  formatClassSchedule,
  type ClassRow,
  type ClassScheduleType,
} from "@/lib/types";
import type { PackageProgress } from "@/lib/queries";
import { IconAlert, SubjectIcon } from "@/components/icons";
import { ProgressBar, btn, field, packageTone, inlineAction } from "@/components/ui";
import { TimeSelect } from "@/components/time-select";

const initialState: FormState = {};

export default function TeacherClassRow({
  cls,
  progress,
  autoEdit = false,
  planned,
  today,
}: {
  cls: ClassRow;
  progress?: PackageProgress | null;
  /** Lớp linh động: buổi hẹn đầu tháng này → cuối tháng sau, để xếp lịch tháng. */
  planned?: { session_date: string; start_time: string }[];
  today?: string;
  /** Mở sẵn form sửa — khi giáo viên bấm vào ô lớp trên lưới "Lịch tuần". */
  autoEdit?: boolean;
}) {
  const [editing, setEditing] = useState(autoEdit);
  const [copied, setCopied] = useState(false);

  // Mở từ lưới "Lịch tuần" (?edit=…): bỏ tham số khỏi URL ngay, không thì lưu
  // xong đổi sang thứ khác, lớp hiện ở cột mới lại tự mở form sửa lần nữa.
  useEffect(() => {
    if (autoEdit) window.history.replaceState(null, "", `${window.location.pathname}#class-${cls.id}`);
  }, [autoEdit, cls.id]);
  const [scheduleType, setScheduleType] = useState<ClassScheduleType>(cls.schedule_type);
  const [state, formAction, pending] = useActionState(updateClassAction, initialState);
  const [isDeleting, startDeleteTransition] = useTransition();

  const [handledState, setHandledState] = useState(state);
  if (state !== handledState) {
    setHandledState(state);
    if (state.success) setEditing(false);
  }

  if (!editing) {
    return (
      <li id={`class-${cls.id}`} className="px-4 py-3 scroll-mt-20">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-medium text-ink-900 truncate">
              {cls.student_name}
              {cls.language === "en" && (
                <span className="ml-1.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-navy-50 text-navy-700 align-middle">
                  EN
                </span>
              )}
            </p>
            <p className="text-sm text-ink-500 flex items-center gap-1.5 mt-0.5">
              <SubjectIcon subject={cls.subject} className="w-4 h-4 text-wood-500" />
              <span className="tabular">{formatClassSchedule(cls)}</span>
              <span className="text-ink-300">·</span>
              {cls.subject}
            </p>
            <div className="mt-1">
              {/* Lớp trong lịch dạy luôn kèm tên giáo viên (listClassesForTeacher). */}
              <GroupNameCopy compact name={facebookGroupName(cls as ClassRow & { teacher_name?: string | null })} />
            </div>
            {cls.meeting_url ? (
              <p className="text-xs mt-1 flex flex-wrap items-center gap-x-2">
                <a
                  href={cls.meeting_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-navy-700 hover:underline"
                >
                  🎥 Link Google Meet
                </a>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(cls.meeting_url!);
                      setCopied(true);
                    } catch {
                      window.prompt("Chép link này gửi cho khách:", cls.meeting_url!);
                    }
                  }}
                  className="text-wood-600 hover:text-wood-700 font-semibold"
                >
                  {copied ? "Đã chép ✓" : "Chép gửi khách"}
                </button>
              </p>
            ) : (
              <p className="text-xs mt-1 text-ink-400">Chưa có link Google Meet — bấm Sửa để gắn.</p>
            )}
            {progress && (
              <div className="mt-2 max-w-[220px]">
                <p className="text-xs text-ink-500 mb-1">
                  <UsedSessionsEditor progress={progress} size="xs" />
                  <span
                    className={
                      progress.remaining <= 3 ? "text-coral-600 font-medium" : "text-ink-500"
                    }
                  >
                    {" "}
                    · còn {progress.remaining}
                  </span>
                </p>
                <ProgressBar
                  value={progress.used}
                  max={progress.total}
                  tone={packageTone(progress.remaining)}
                />
              </div>
            )}
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {planned && today && (
              <MonthPlanner
                classId={cls.id}
                name={cls.student_name}
                today={today}
                planned={planned}
                defaultTime={planned.at(-1)?.start_time ?? "19:00"}
                compact
              />
            )}
            <Link
              href={`/teacher/attendance?classId=${cls.id}`}
              className={`${inlineAction} text-sm font-semibold text-ink-500 hover:text-wood-600`}
            >
              Lịch sử
            </Link>
            <button
              type="button"
              onClick={() => setEditing(true)}
              className={`${inlineAction} text-sm font-semibold text-wood-600 hover:text-wood-700`}
            >
              Sửa
            </button>
          </div>
        </div>
      </li>
    );
  }

  return (
    <li id={`class-${cls.id}`} className="px-4 py-3 bg-ivory-50 scroll-mt-20">
      <form action={formAction} className="space-y-3">
        <input type="hidden" name="id" value={cls.id} />
        <input
          name="student_name"
          defaultValue={cls.student_name}
          required
          className={field}
          placeholder="Tên học viên"
          aria-label="Tên học viên"
        />
        <p className="-mt-2 text-xs text-ink-400">
          Tên này chỉ bạn thấy cho dễ nhìn lịch — trung tâm vẫn giữ tên khách hàng gốc.
        </p>

        <div className="grid grid-cols-2 gap-2">
          {(Object.entries(SCHEDULE_TYPE_LABELS) as [ClassScheduleType, string][]).map(
            ([v, text]) => (
              <label key={v} className="block">
                <input
                  type="radio"
                  name="schedule_type"
                  value={v}
                  checked={scheduleType === v}
                  onChange={() => setScheduleType(v)}
                  className="peer sr-only"
                />
                <span className="block text-center border border-navy-200 rounded-xl py-2 px-2 text-xs font-semibold text-ink-700 transition cursor-pointer hover:border-navy-300 peer-checked:border-wood-400 peer-checked:bg-wood-50 peer-checked:text-wood-700">
                  {text}
                </span>
              </label>
            )
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          {scheduleType === "fixed" && (
            <>
              <select
                name="day_of_week"
                defaultValue={cls.day_of_week}
                className={field}
                aria-label="Thứ học"
              >
                {DAY_ORDER.map((d) => (
                  <option key={d} value={d}>
                    {DAY_LABELS[d]}
                  </option>
                ))}
              </select>
              <TimeSelect
                name="start_time"
                defaultValue={cls.start_time}
                required
                className={field}
                aria-label="Giờ bắt đầu"
                emptyLabel="Giờ học"
              />
            </>
          )}
          <select
            name="duration_minutes"
            defaultValue={String(cls.duration_minutes)}
            className={`${field} col-span-2`}
            aria-label="Thời lượng"
          >
            {DURATION_OPTIONS.map((n) => (
              <option key={n} value={n}>
                {n} phút
              </option>
            ))}
          </select>
          <input
            readOnly
            value={cls.student_phone || ""}
            placeholder="🔒 SĐT"
            title="Trung tâm cập nhật — sai thì nhắn quản lý"
            className={`${field} bg-ivory-100 text-ink-500 cursor-not-allowed`}
            aria-label="Số điện thoại (trung tâm cập nhật)"
          />
          <input
            readOnly
            value={cls.guardian_name || ""}
            placeholder="🔒 Tên khách hàng"
            title="Trung tâm cập nhật — sai thì nhắn quản lý"
            className={`${field} bg-ivory-100 text-ink-500 cursor-not-allowed`}
            aria-label="Tên khách hàng (trung tâm cập nhật)"
          />
          <input
            readOnly
            value={cls.facebook_url || ""}
            placeholder="🔒 Facebook khách hàng"
            title="Trung tâm cập nhật — sai thì nhắn quản lý"
            className={`${field} bg-ivory-100 text-ink-500 cursor-not-allowed`}
            aria-label="Facebook khách hàng (trung tâm cập nhật)"
          />
          <input
            name="level"
            defaultValue={cls.level || ""}
            placeholder="Trình độ"
            className={field}
            aria-label="Trình độ"
          />
          <input
            name="subject"
            list="subject-suggestions"
            defaultValue={cls.subject}
            placeholder="Bộ môn"
            className={field}
            aria-label="Bộ môn"
          />
          <datalist id="subject-suggestions">
            {SUBJECT_SUGGESTIONS.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
          <select
            name="language"
            defaultValue={cls.language}
            className={field}
            aria-label="Ngôn ngữ"
          >
            {Object.entries(LANGUAGE_LABELS).map(([v, text]) => (
              <option key={v} value={v}>
                {text}
              </option>
            ))}
          </select>
          <input
            name="notes"
            defaultValue={cls.notes || ""}
            placeholder="Ghi chú"
            className={`${field} col-span-2`}
            aria-label="Ghi chú"
          />
          <div className="col-span-2 space-y-1">
            <div className="flex gap-2">
              <input
                name="meeting_url"
                defaultValue={cls.meeting_url || ""}
                placeholder="Link Google Meet (meet.google.com/...)"
                className={`${field} min-w-0 flex-1`}
                aria-label="Link Google Meet"
              />
              <a
                href="https://meet.google.com/new"
                target="_blank"
                rel="noopener noreferrer"
                className={`${btn.secondary} shrink-0 px-3`}
              >
                Tạo phòng
              </a>
            </div>
            <p className="text-xs text-ink-400">
              Bấm &quot;Tạo phòng&quot; → Google Meet mở phòng mới → chép link trên thanh địa chỉ dán
              vào đây rồi Lưu. Khách thấy link ngay trong tài khoản của họ, nút &quot;Vào lớp&quot;.
            </p>
          </div>
          <input
            readOnly
            value={cls.messenger_url || ""}
            placeholder="🔒 Link nhóm lớp — trung tâm cập nhật"
            title="Trung tâm cập nhật — sai thì nhắn quản lý"
            className={`${field} col-span-2 bg-ivory-100 text-ink-500 cursor-not-allowed`}
            aria-label="Link nhóm lớp (trung tâm cập nhật)"
          />
        </div>

        {state.error && (
          <p className="text-xs text-coral-700 flex items-center gap-1.5">
            <IconAlert className="w-3.5 h-3.5" />
            {state.error}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" disabled={pending} className={btn.primary}>
            {pending ? "Đang lưu..." : "Lưu"}
          </button>
          <button type="button" onClick={() => setEditing(false)} className={btn.ghost}>
            Huỷ
          </button>
          {/* Học viên bỏ buổi này mà xoá lớp là mất luôn lịch sử điểm danh và
              tiền công đã chấm. Nên để "Ngừng lớp" ngay cạnh, cùng cỡ chữ, và
              nói rõ cái nào giữ sổ sách. */}
          <button
            type="button"
            disabled={isDeleting}
            onClick={() => {
              if (
                confirm(
                  `Ngừng lớp ${cls.student_name}? Lớp biến khỏi lịch dạy từ giờ trở đi, còn lịch sử điểm danh và tiền công đã chấm vẫn giữ nguyên.`
                )
              ) {
                startDeleteTransition(() => endWeeklySlotAction(cls.id, true));
              }
            }}
            className={`${btn.secondary} ml-auto`}
          >
            Ngừng lớp (giữ lịch sử)
          </button>
          <button
            type="button"
            disabled={isDeleting}
            onClick={() => {
              if (
                confirm(
                  "Xoá hẳn lớp này? Toàn bộ lịch sử điểm danh và tiền công đã chấm của lớp sẽ mất. Nếu học viên chỉ nghỉ buổi này thì bấm Huỷ rồi chọn \"Ngừng lớp\"."
                )
              ) {
                startDeleteTransition(() => deleteClassAction(cls.id));
              }
            }}
            className={btn.danger}
          >
            {isDeleting ? "Đang xoá..." : "Xoá hẳn"}
          </button>
        </div>
      </form>
      {cls.schedule_type === "fixed" && (
        <div className="mt-3 border-t border-navy-100 pt-3">
          <AddSlotForm classId={cls.id} defaultDuration={cls.duration_minutes} defaultTime={cls.start_time} />
        </div>
      )}
    </li>
  );
}
