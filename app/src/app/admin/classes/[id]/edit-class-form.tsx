"use client";

import { ChannelField } from "@/components/channel-field";
import { CountryField } from "@/components/country-field";
import { useActionState, useState } from "react";
import { updateClassAction } from "@/actions/classes";
import type { FormState } from "@/actions/teachers";
import {
  DAY_LABELS,
  DAY_ORDER,
  SUBJECT_SUGGESTIONS,
  LANGUAGE_LABELS,
  SCHEDULE_TYPE_LABELS,
  type ClassRow,
  type ClassScheduleType,
} from "@/lib/types";
import { TimeSelect } from "@/components/time-select";

const initialState: FormState = {};

export default function EditClassForm({ cls, channels = [] }: { cls: ClassRow; channels?: string[] }) {
  const [state, formAction, pending] = useActionState(updateClassAction, initialState);
  const [scheduleType, setScheduleType] = useState<ClassScheduleType>(cls.schedule_type);

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="id" value={cls.id} />
      <div className="grid grid-cols-2 gap-3">
        {/* Tên PH/Học viên (người đóng học phí) bắt buộc; Tên học sinh chỉ điền khi
            học viên là bé (khác người đóng tiền). */}
        <div>
          <label className="block text-xs text-ink-500 mb-1" htmlFor="ec-customer">
            Tên PH/Học viên <span className="text-coral-500">*</span>
          </label>
          <input
            id="ec-customer"
            name="customer_name"
            defaultValue={cls.guardian_name || cls.student_name}
            required
            placeholder="VD: MS Trần Thị Thủy"
            className="w-full rounded-xl border border-navy-200 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs text-ink-500 mb-1" htmlFor="ec-child">
            Tên học sinh <span className="text-ink-400">(không bắt buộc)</span>
          </label>
          <input
            id="ec-child"
            name="child_name"
            defaultValue={cls.guardian_name ? cls.student_name : ""}
            placeholder="Điền khi học viên là bé"
            className="w-full rounded-xl border border-navy-200 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs text-ink-500 mb-1" htmlFor="ec-phone">
            SĐT học sinh / phụ huynh
          </label>
          <input
            id="ec-phone"
            name="student_phone"
            defaultValue={cls.student_phone || ""}
            placeholder="SĐT học sinh/PH"
            className="w-full rounded-xl border border-navy-200 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs text-ink-500 mb-1" htmlFor="ec-fb">
            Facebook khách hàng
          </label>
          <input
            id="ec-fb"
            name="facebook_url"
            defaultValue={cls.facebook_url || ""}
            placeholder="Facebook khách hàng (link hoặc tên tài khoản)"
            className="w-full rounded-xl border border-navy-200 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs text-ink-500 mb-1" htmlFor="ec-level">
            Trình độ
          </label>
          <input
            id="ec-level"
            name="level"
            defaultValue={cls.level || ""}
            placeholder="Trình độ"
            className="w-full rounded-xl border border-navy-200 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs text-ink-500 mb-1" htmlFor="ec-subject">
            Môn học
          </label>
          <input
            id="ec-subject"
            name="subject"
            list="subject-suggestions"
            defaultValue={cls.subject}
            placeholder="Môn học"
            className="w-full rounded-xl border border-navy-200 px-3 py-2 text-sm"
          />
        </div>
        <datalist id="subject-suggestions">
          {SUBJECT_SUGGESTIONS.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
        <div>
          <label className="block text-xs text-ink-500 mb-1" htmlFor="ec-lang">
            Ngôn ngữ dạy
          </label>
          <select
            id="ec-lang"
            name="language"
            defaultValue={cls.language}
            className="w-full rounded-xl border border-navy-200 px-3 py-2 text-sm"
          >
            {Object.entries(LANGUAGE_LABELS).map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="col-span-2">
          <label className="block text-xs text-ink-500 mb-1">Lịch học</label>
          <div className="flex gap-4 text-sm">
            {(Object.entries(SCHEDULE_TYPE_LABELS) as [ClassScheduleType, string][]).map(
              ([v, label]) => (
                <label key={v} className="flex items-center gap-1.5">
                  <input
                    type="radio"
                    name="schedule_type"
                    value={v}
                    checked={scheduleType === v}
                    onChange={() => setScheduleType(v)}
                  />{" "}
                  {label}
                </label>
              )
            )}
          </div>
        </div>
        {scheduleType === "fixed" && (
          <>
            <div>
              <label className="block text-xs text-ink-500 mb-1" htmlFor="ec-day">
                Thứ
              </label>
              <select
                id="ec-day"
                name="day_of_week"
                defaultValue={cls.day_of_week}
                className="w-full rounded-xl border border-navy-200 px-3 py-2 text-sm"
              >
                {DAY_ORDER.map((d) => (
                  <option key={d} value={d}>
                    {DAY_LABELS[d]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-ink-500 mb-1" htmlFor="ec-time">
                Giờ học
              </label>
              <TimeSelect
                id="ec-time"
                name="start_time"
                defaultValue={cls.start_time}
                required
                className="w-full rounded-xl border border-navy-200 px-3 py-2 text-sm"
                emptyLabel="Giờ học"
              />
            </div>
          </>
        )}
        <div className="col-span-2">
          <label className="block text-xs text-ink-500 mb-1" htmlFor="ec-duration">
            Thời lượng buổi học
          </label>
          <select
            id="ec-duration"
            name="duration_minutes"
            defaultValue={String(cls.duration_minutes)}
            className="w-full rounded-xl border border-navy-200 px-3 py-2 text-sm"
          >
            <option value="30">30 phút</option>
            <option value="45">45 phút</option>
            <option value="60">60 phút</option>
            <option value="90">90 phút</option>
          </select>
        </div>
        <div className="col-span-2">
          <label className="block text-xs text-ink-500 mb-1" htmlFor="cls-meeting">
            Link phòng học online
          </label>
          <input
            id="cls-meeting"
            name="meeting_url"
            defaultValue={cls.meeting_url || ""}
            placeholder="VD: meet.google.com/abc-defg-hij"
            className="w-full rounded-xl border border-navy-200 px-3 py-2 text-sm"
          />
          <p className="text-xs text-ink-400 mt-1">
            Dán link Google Meet, Zoom hoặc Zalo. Giáo viên và học viên sẽ thấy nút “Vào lớp”
            trong lịch của mình.
          </p>
        </div>
        <div className="col-span-2">
          <label className="block text-xs text-ink-500 mb-1" htmlFor="cls-messenger">
            Link nhóm Messenger của lớp
          </label>
          <input
            id="cls-messenger"
            name="messenger_url"
            defaultValue={cls.messenger_url || ""}
            placeholder="VD: m.me/j/AbCdEf... (mở nhóm → Chia sẻ link nhóm)"
            className="w-full rounded-xl border border-navy-200 px-3 py-2 text-sm"
          />
          <p className="text-xs text-ink-400 mt-1">
            Điểm danh xong, giáo viên bấm một nút là mở đúng nhóm này để dán tin điểm danh backup.
          </p>
        </div>
        {channels.length > 0 && (
          <ChannelField
            channels={channels}
            defaultChannel={cls.customer_channel}
            defaultNote={cls.customer_channel_note}
            compact
          />
        )}
        <div>
          <label className="block text-xs text-ink-500 mb-1" htmlFor="cls-country">
            Khách đang ở nước nào
          </label>
          <CountryField
            id="cls-country"
            defaultValue={cls.country}
            className="w-full rounded-xl border border-navy-200 px-3 py-2 text-sm"
          />
        </div>
        <div className="col-span-2">
          <label className="block text-xs text-ink-500 mb-1" htmlFor="ec-notes">
            Ghi chú
          </label>
          <input
            id="ec-notes"
            name="notes"
            defaultValue={cls.notes || ""}
            placeholder="Ghi chú"
            className="w-full rounded-xl border border-navy-200 px-3 py-2 text-sm"
          />
        </div>
      </div>
      {state.error && <p className="text-sm text-coral-600">{state.error}</p>}
      {state.success && <p className="text-sm text-mint-600">Đã lưu thay đổi.</p>}
      <button
        type="submit"
        disabled={pending}
        className="bg-wood-500 hover:bg-wood-600 disabled:opacity-60 text-white text-sm font-medium rounded-lg px-4 py-2"
      >
        {pending ? "Đang lưu..." : "Lưu thay đổi"}
      </button>
    </form>
  );
}
