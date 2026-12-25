"use client";

import { useActionState, useState } from "react";
import { markAttendanceAction } from "@/actions/attendance";
import type { FormState } from "@/actions/teachers";
import {
  ATTENDANCE_STATUS_LABELS,
  hasRescheduleInfo,
  type AttendanceStatus,
} from "@/lib/types";
import { foldVietnamese, todayISO } from "@/lib/format";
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
  mode = "teacher",
  initialClass,
}: {
  classes: {
    id: number;
    label: string;
    nextNumber?: number;
    messengerUrl?: string | null;
    studentName?: string;
    course?: number;
    /** Chữ để ô tìm lớp khớp thêm (tên phụ huynh, tên giáo viên đặt, mã HV…). */
    search?: string;
  }[];
  /** Mở sẵn form cho lớp này — bấm "Điểm danh buổi vừa học" từ trang Học viên. */
  preselect?: number;
  /** Mở sẵn form (chưa chọn lớp) — bấm "Điểm danh lớp ngoài lịch" ở trang Hôm nay. */
  startOpen?: boolean;
  /** "admin": quản trị / giáo vụ điểm danh hộ giáo viên (buổi ghi cho giáo viên của lớp). */
  mode?: "teacher" | "admin";
  /** Chọn sẵn lớp này nhưng không tự mở form (nút trên trang chi tiết lớp). */
  initialClass?: number;
}) {
  const admin = mode === "admin";
  // Danh sách lớp dài (trang quản trị: cả trung tâm) thì có ô gõ tên để lọc.
  const [q, setQ] = useState("");
  const pre = (preselect ?? initialClass) ? classes.find((c) => c.id === (preselect ?? initialClass)) : undefined;
  // Chọn lớp là ô "Buổi thứ mấy" tự điền số tiếp theo, giáo viên vẫn sửa được.
  const [sessionNumber, setSessionNumber] = useState(
    pre?.nextNumber !== undefined && pre.nextNumber > 0 ? String(pre.nextNumber) : ""
  );
  const [isTrial, setIsTrial] = useState(pre?.nextNumber === 0);
  const [open, setOpen] = useState((!!preselect && !!pre) || startOpen);
  const [classId, setClassId] = useState(pre ? String(pre.id) : "");
  const pick = (value: string) => {
    setClassId(value);
    const next = classes.find((c) => String(c.id) === value)?.nextNumber;
    // Lớp đang chờ buổi học thử: tick sẵn ô học thử.
    setIsTrial(next === 0);
    setSessionNumber(next !== undefined && next > 0 ? String(next) : "");
  };
  const shown = matchClasses(classes, q);
  const search = (value: string) => {
    setQ(value);
    // Gõ ra đúng một lớp thì chọn luôn, khỏi bấm thêm ô chọn lớp.
    const hits = matchClasses(classes, value);
    if (value.trim() && hits.length === 1) pick(String(hits[0].id));
  };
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
      <button type="button" onClick={() => setOpen(true)} className={admin ? btn.primary : btn.secondary}>
        <IconPlus className="w-4 h-4" />
        {admin ? "Điểm danh hộ giáo viên" : "Điểm danh buổi học bù"}
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={admin ? "Điểm danh hộ giáo viên" : "Điểm danh buổi học bù / dời lịch"}
        subtitle={
          admin
            ? "Buổi được ghi cho giáo viên đang dạy lớp (tính công cho giáo viên đó, không tính là điểm danh bù) và đánh dấu “QT điểm danh hộ”. Ngày đã có điểm danh thì lưu lại là sửa buổi đó."
            : "Dùng khi buổi học dời sang ngày khác, khi điểm danh lớp linh động, hoặc khi bổ sung cho lớp đã tạm dừng. Buổi này vẫn tính vào gói học của học viên."
        }
      >
        <form action={formAction} className="space-y-4">
          <div className="grid grid-cols-1 [&>*]:min-w-0 sm:grid-cols-2 gap-4">
            <div>
              <label className={label} htmlFor="m-class">
                Lớp học
              </label>
              {classes.length > 12 && (
                <input
                  type="search"
                  value={q}
                  onChange={(e) => search(e.target.value)}
                  placeholder="Gõ tên học viên, phụ huynh hoặc giáo viên…"
                  aria-label="Tìm lớp"
                  className={`${field} mb-2`}
                />
              )}
              <select
                id="m-class"
                name="class_id"
                required
                value={classId}
                className={field}
                onChange={(e) => pick(e.target.value)}
              >
                <option value="">
                  {q.trim() ? (shown.length ? `-- Chọn lớp (${shown.length} lớp khớp) --` : "-- Không thấy lớp nào, gõ lại tên --") : "-- Chọn lớp --"}
                </option>
                {[...shown, ...classes.filter((c) => String(c.id) === classId && !shown.includes(c))].map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
              {q.trim() && !shown.length && (
                <p className="mt-1 text-xs text-coral-700">
                  Không thấy lớp khớp “{q.trim()}”. Gõ tên bé hoặc tên phụ huynh (VD: chỉ gõ “Michelle”), hoặc xoá ô tìm để xem hết lớp.
                </p>
              )}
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
            {pending ? "Đang lưu..." : admin ? "Lưu điểm danh hộ" : "Lưu điểm danh bù"}
          </button>
        </form>
      </Modal>
    </>
  );
}

/**
 * Lọc lớp theo chữ gõ: không phân biệt dấu / hoa thường, mỗi chữ gõ phải có
 * trong tên lớp (tên bé, phụ huynh, tên GV đặt, mã HV). Không lớp nào chứa đủ
 * mọi chữ (VD gõ thêm "Ms", "bé", sai một chữ) thì lấy các lớp khớp nhiều chữ nhất.
 */
function matchClasses<T extends { label: string; search?: string }>(classes: T[], q: string): T[] {
  const words = foldVietnamese(q).split(/\s+/).filter(Boolean);
  if (!words.length) return classes;
  const scored = classes.map((c) => {
    const hay = foldVietnamese(`${c.label} ${c.search ?? ""}`);
    const hits = words.filter((w) => hay.includes(w));
    return { c, n: hits.length, long: hits.some((w) => w.length >= 3) };
  });
  const best = Math.max(...scored.map((x) => (x.long ? x.n : 0)));
  return best > 0 ? scored.filter((x) => x.long && x.n === best).map((x) => x.c) : [];
}
