"use client";

import { useActionState } from "react";
import { updateTeacherAction, type FormState } from "@/actions/teachers";
import { durationPayLabel, parseLanguages, parseSubjects, SUBJECT_SUGGESTIONS, type UserRow } from "@/lib/types";
import { MoneyInput } from "@/components/money-input";

const initialState: FormState = {};

export default function EditTeacherForm({ teacher }: { teacher: UserRow }) {
  const [state, formAction, pending] = useActionState(updateTeacherAction, initialState);
  const langs = parseLanguages(teacher.languages);
  const subjects = parseSubjects(teacher.subjects);
  const otherSubjects = subjects.filter((s) => !SUBJECT_SUGGESTIONS.includes(s));

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="id" value={teacher.id} />
      <div>
        <label className="block text-xs text-ink-500 mb-1">Họ tên</label>
        <input
          name="name"
          defaultValue={teacher.name}
          required
          className="w-full rounded-xl border border-navy-200 px-3 py-2 text-sm"
        />
      </div>
      <div>
        <label className="block text-xs text-ink-500 mb-1">Email đăng nhập</label>
        <input
          name="email"
          type="text"
          autoCapitalize="none"
          defaultValue={teacher.email}
          required
          className="w-full rounded-xl border border-navy-200 px-3 py-2 text-sm"
        />
      </div>
      <div>
        <label className="block text-xs text-ink-500 mb-1">
          Số điện thoại <span className="text-ink-400">(cũng dùng để đăng nhập được)</span>
        </label>
        <input
          name="phone"
          defaultValue={teacher.phone || ""}
          className="w-full rounded-xl border border-navy-200 px-3 py-2 text-sm"
        />
      </div>
      <div>
        <label className="block text-xs text-ink-500 mb-1">
          Nhóm Zalo nội bộ <span className="text-ink-400">(giáo vụ bấm vào để hỏi nhận lớp)</span>
        </label>
        <input
          name="zalo_group_url"
          defaultValue={teacher.zalo_group_url || ""}
          placeholder="https://zalo.me/g/... (hoặc link nhóm Messenger)"
          className="w-full rounded-xl border border-navy-200 px-3 py-2 text-sm"
        />
      </div>
      <div>
        <label className="block text-xs text-ink-500 mb-1">
          Lương/buổi 60 phút (VNĐ) <span className="text-ink-400">— lớp 45 / 30 phút tự tính theo bảng lương</span>
        </label>
        <MoneyInput
          name="pay_per_session"
          defaultValue={teacher.pay_per_session || ""}
          className="w-full rounded-xl border border-navy-200 px-3 py-2 text-sm tabular"
        />
        {teacher.pay_per_session ? (
          <p className="mt-1 text-xs text-ink-500 tabular">{durationPayLabel(teacher.pay_per_session)}</p>
        ) : null}
      </div>
      <div>
        <label className="block text-xs text-ink-500 mb-1">Ngôn ngữ dạy được</label>
        <div className="flex gap-4 text-sm">
          <label className="flex items-center gap-2 py-1.5 cursor-pointer">
            <input type="checkbox" className="w-[18px] h-[18px] accent-wood-600" name="languages" value="vi" defaultChecked={langs.includes("vi")} /> Tiếng Việt
          </label>
          <label className="flex items-center gap-2 py-1.5 cursor-pointer">
            <input type="checkbox" className="w-[18px] h-[18px] accent-wood-600" name="languages" value="en" defaultChecked={langs.includes("en")} /> Tiếng Anh
          </label>
        </div>
      </div>
      <div>
        <label className="block text-xs text-ink-500 mb-1">Chuyên môn (chọn được nhiều môn)</label>
        <div className="flex flex-wrap gap-4 text-sm">
          {SUBJECT_SUGGESTIONS.map((s) => (
            <label key={s} className="flex items-center gap-2 py-1.5 cursor-pointer">
              <input type="checkbox" className="w-[18px] h-[18px] accent-wood-600" name="subjects" value={s} defaultChecked={subjects.includes(s)} /> {s}
            </label>
          ))}
        </div>
        <input
          name="subjects_other"
          defaultValue={otherSubjects.join(", ")}
          placeholder="Môn khác (nếu có, cách nhau bởi dấu phẩy)"
          className="mt-2 w-full rounded-xl border border-navy-200 px-3 py-2 text-sm"
        />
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
