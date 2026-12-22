"use client";

import { useActionState, useState } from "react";
import { markAttendanceAction } from "@/actions/attendance";
import type { FormState } from "@/actions/teachers";
import {
  ATTENDANCE_STATUS_LABELS,
  hasRescheduleInfo,
  type AttendanceStatus,
} from "@/lib/types";
import { todayISO } from "@/lib/format";
import { Modal } from "@/components/modal";
import { AbsentChoice } from "@/components/absent-choice";
import { IconAlert, IconPlus } from "@/components/icons";
import { btn, field, label } from "@/components/ui";
import { TimeSelect } from "@/components/time-select";
import { SessionNumberField } from "@/components/session-number-field";
import { sendToGroupAfterSave } from "@/components/send-to-group";

const initialState: FormState = {};

const STATUS_STYLE: Record<AttendanceStatus, string> = {
  completed: "peer-checked:bg-mint-500 peer-checked:border-mint-500 peer-checked:text-white",
  teacher_absent: "peer-checked:bg-coral-500 peer-checked:border-coral-500 peer-checked:text-white",
  student_absent: "peer-checked:bg-amber-500 peer-checked:border-amber-500 peer-checked:text-white",
  rescheduled: "peer-checked:bg-navy-700 peer-checked:border-navy-700 peer-checked:text-white",
};

export default function MakeupAttendanceForm({
  classes,
  preselect,
  startOpen = false,
}: {
  classes: {
    id: number;
    label: string;
    nextNumber?: number;
    messengerUrl?: string | null;
    studentName?: string;
    course?: number;
  }[];
  /** Mở sẵn form cho lớp này — bấm "Điểm danh buổi vừa học" từ trang Học viên. */
  preselect?: number;
  /** Mở sẵn form (chưa chọn lớp) — bấm "Điểm danh lớp ngoài lịch" ở trang Hôm nay. */
  startOpen?: boolean;
}) {
  const pre = preselect ? classes.find((c) => c.id === preselect) : undefined;
  // Chọn lớp là ô "Buổi thứ mấy" tự điền số tiếp theo, giáo viên vẫn sửa được.
  const [sessionNumber, setSessionNumber] = useState(
    pre?.nextNumber !== undefined && pre.nextNumber > 0 ? String(pre.nextNumber) : ""
  );
  const [isTrial, setIsTrial] = useState(pre?.nextNumber === 0);
  const [open, setOpen] = useState(!!pre || startOpen);
  const [classId, setClassId] = useState(pre ? String(pre.id) : "");
  const [state, formAction, pending] = useActionState(async (prev: FormState, fd: FormData) => {
    const res = await markAttendanceAction(prev, fd);
    const cls = classes.find((c) => String(c.id) === String(fd.get("class_id")));
    if (res.success && cls) sendToGroupAfterSave(fd, { studentName: cls.studentName ?? "", messengerUrl: cls.messengerUrl, saved: res });
    return res;
  }, initialState);
  const [status, setStatus] = useState<AttendanceStatus>("completed");

  // Closing the modal unmounts the form, so there's nothing to reset —
  // adjusting state during render (rather than in an effect) avoids an
  // extra commit-then-rerender pass.
  const [handledState, setHandledState] = useState(state);
  if (state !== handledState) {
    setHandledState(state);
    if (state.success) setOpen(false);
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={btn.secondary}>
        <IconPlus className="w-4 h-4" />
        Điểm danh buổi học bù
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Điểm danh buổi học bù / dời lịch"
        subtitle="Dùng khi buổi học dời sang ngày khác, khi điểm danh lớp linh động, hoặc khi bổ sung cho lớp đã tạm dừng. Buổi này vẫn tính vào gói học của học viên."
      >
        <form action={formAction} className="space-y-4">
          <div className="grid grid-cols-1 [&>*]:min-w-0 sm:grid-cols-2 gap-4">
            <div>
              <label className={label} htmlFor="m-class">
                Lớp học
              </label>
              <select
                id="m-class"
                name="class_id"
                required
                defaultValue={pre ? String(pre.id) : ""}
                className={field}
                onChange={(e) => {
                  setClassId(e.target.value);
                  const next = classes.find((c) => String(c.id) === e.target.value)?.nextNumber;
                  // Lớp đang chờ buổi học thử: tick sẵn ô học thử.
                  setIsTrial(next === 0);
                  setSessionNumber(next !== undefined && next > 0 ? String(next) : "");
                }}
              >
                <option value="">-- Chọn lớp --</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={label} htmlFor="m-date">
                Ngày dạy thực tế
              </label>
              <input
                id="m-date"
                type="date"
                name="session_date"
                required
                defaultValue={todayISO()}
                className={field}
              />
            </div>
          </div>

          <SessionNumberField
            idPrefix="m"
            number={sessionNumber}
            onNumberChange={setSessionNumber}
            trial={isTrial}
            onTrialChange={setIsTrial}
            required={status === "completed"}
            course={classes.find((c) => String(c.id) === classId)?.course}
          />

          <div>
            <p className={label}>Kết quả buổi học</p>
            <div className="grid grid-cols-2 gap-2">
              {(Object.entries(ATTENDANCE_STATUS_LABELS) as [AttendanceStatus, string][]).map(
                ([value, text]) => (
                  <label key={value} className="block">
                    <input
                      type="radio"
                      name="status"
                      value={value}
                      defaultChecked={value === "completed"}
                      onChange={() => setStatus(value)}
                      className="peer sr-only"
                    />
                    <span
                      className={`block text-center border border-navy-200 rounded-xl py-2.5 text-sm font-semibold text-ink-700 transition cursor-pointer hover:border-navy-300 ${STATUS_STYLE[value]}`}
                    >
                      {text}
                    </span>
                  </label>
                )
              )}
            </div>

            {status === "student_absent" && <AbsentChoice idPrefix="m" defaultValue={null} />}

            {hasRescheduleInfo(status) && (
              <div className="grid grid-cols-2 gap-3 mt-3 rounded-2xl border border-navy-100 bg-ivory-50 p-3">
                <div>
                  <label className={label} htmlFor="m-resched-date">
                    Ngày học bù đã chốt
                  </label>
                  <input
                    id="m-resched-date"
                    name="rescheduled_to_date"
                    type="date"
                    className={field}
                  />
                </div>
                <div>
                  <label className={label} htmlFor="m-resched-time">
                    Giờ đã chốt
                  </label>
                  <TimeSelect
                    id="m-resched-time"
                    name="rescheduled_to_time"
                    className={field}
                  />
                </div>
              </div>
            )}
          </div>

          <label className="flex items-center gap-3 rounded-2xl border border-navy-100 bg-ivory-50 px-3.5 py-3 cursor-pointer">
            <input
              type="checkbox"
              name="fb_checkin_confirmed"
              className="w-4.5 h-4.5 rounded border-navy-300 accent-[var(--color-mint-500)]"
            />
            <span className="text-sm text-ink-700">Đã đăng điểm danh lên nhóm lớp rồi</span>
          </label>

          <div>
            <label className={label} htmlFor="m-lesson">
              Nội dung bài học{status === "completed" && <span className="text-coral-600"> *</span>}{" "}
              <span className="font-normal text-ink-400">(mỗi ý một dòng)</span>
            </label>
            <textarea id="m-lesson" name="lesson_content" rows={3} required={status === "completed"} className={field} />
          </div>
          <div>
            <label className={label} htmlFor="m-comment">
              Nhận xét học viên <span className="font-normal text-ink-400">(không bắt buộc · phụ huynh xem được)</span>
            </label>
            <textarea id="m-comment" name="student_comment" rows={2} className={field} />
          </div>
          <div>
            <label className={label} htmlFor="m-homework">
              Bài tập về nhà (BTVN) <span className="font-normal text-ink-400">(không bắt buộc)</span>
            </label>
            <textarea id="m-homework" name="homework" rows={3} className={field} />
          </div>
          <div>
            <label className={label} htmlFor="m-goal">
              Mục tiêu tiếp theo <span className="font-normal text-ink-400">(không bắt buộc)</span>
            </label>
            <textarea id="m-goal" name="next_goal" rows={2} className={field} />
          </div>
          <div>
            <label className={label} htmlFor="m-note">
              Ghi chú <span className="font-normal text-ink-400">(nội bộ)</span>
            </label>
            <input id="m-note" name="note" placeholder="Không bắt buộc" className={field} />
          </div>

          {state.error && (
            <p className="text-sm text-coral-700 bg-coral-50 border border-coral-100 rounded-xl px-3 py-2 flex items-center gap-2">
              <IconAlert className="w-4 h-4 shrink-0" />
              {state.error}
            </p>
          )}

          <button
            type="submit"
            disabled={pending}
            className={`${btn.primary} w-full py-3 text-base`}
          >
            {pending ? "Đang lưu..." : "Lưu điểm danh bù"}
          </button>
        </form>
      </Modal>
    </>
  );
}
