"use client";

import { useActionState } from "react";
import { submitWeeklyReportAction, type SubmitState } from "@/actions/weekly-submit";
import type { Submission } from "@/lib/weekly-report";

const initial: SubmitState = {};
const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const area = "w-full rounded-xl border border-navy-200 bg-white px-3 py-2 text-sm";

/** Giáo vụ tự điền báo cáo tuần — nộp xong quản lý nhận thông báo ngay. */
export default function SubmitForm({
  monday,
  pending,
  existing,
}: {
  monday: string;
  pending: { classId: number; name: string; guardian: string | null; label: string; days: number }[];
  existing: Submission | null;
}) {
  const [state, action, isPending] = useActionState(submitWeeklyReportAction, initial);
  const noteOf = (id: number) => existing?.items.find((i) => i.classId === id);
  return (
    <form action={action} className="rounded-2xl border border-wood-200 bg-wood-50/40 p-4 sm:p-5 space-y-4">
      <input type="hidden" name="week" value={monday} />
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold text-ink-900">📝 Báo cáo tuần của bạn</h2>
        {existing ? (
          <span className="rounded-full bg-mint-50 px-2.5 py-0.5 text-xs font-semibold text-mint-700">
            ✓ Đã nộp lúc {existing.submittedAt.slice(11, 16)} {dm(existing.submittedAt)} — sửa rồi nộp lại được
          </span>
        ) : (
          <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">Chưa nộp</span>
        )}
      </div>

      {pending.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-semibold text-ink-700">Tình hình từng khách chưa chốt</p>
          <ul className="space-y-2">
            {pending.map((p) => (
              <li key={p.classId} className="rounded-xl border border-navy-100 bg-white p-3 space-y-2">
                <p className="text-sm">
                  <b className="text-ink-900">{p.name}</b>
                  {p.guardian && p.guardian !== p.name && <span className="text-ink-500"> · PH {p.guardian}</span>}
                  <span className="ml-2 text-xs text-ink-500">
                    {p.label} · {p.days} ngày
                  </span>
                </p>
                <div className="grid gap-2 sm:grid-cols-[1fr_170px]">
                  <input
                    name={`note_${p.classId}`}
                    defaultValue={noteOf(p.classId)?.note ?? ""}
                    placeholder="VD: khách bận đi công tác, hẹn tuần sau chốt khóa 20 buổi"
                    className={area}
                  />
                  <label className="text-xs text-ink-500">
                    Hẹn liên hệ lại
                    <input
                      type="date"
                      name={`next_${p.classId}`}
                      defaultValue={noteOf(p.classId)?.next ?? ""}
                      className={`${area} mt-0.5`}
                    />
                  </label>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-sm font-semibold text-ink-700">
          Kết quả tuần
          <textarea
            name="summary"
            rows={4}
            defaultValue={existing?.summary ?? ""}
            placeholder="VD: đặt 6 lịch học thử, chốt 2 khách Piano"
            className={`${area} mt-1 font-normal`}
          />
        </label>
        <label className="text-sm font-semibold text-ink-700">
          Khó khăn / cần hỗ trợ
          <textarea
            name="problems"
            rows={4}
            defaultValue={existing?.problems ?? ""}
            placeholder="VD: thiếu giáo viên Violin buổi tối"
            className={`${area} mt-1 font-normal`}
          />
        </label>
        <label className="text-sm font-semibold text-ink-700">
          Kế hoạch tuần sau
          <textarea
            name="plan"
            rows={4}
            defaultValue={existing?.plan ?? ""}
            placeholder="VD: gọi lại 3 khách đã học thử, xin 3 clip học viên"
            className={`${area} mt-1 font-normal`}
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={isPending}
          className="rounded-xl bg-wood-500 hover:bg-wood-600 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
        >
          {isPending ? "Đang nộp..." : existing ? "Nộp lại báo cáo" : "📤 Nộp báo cáo tuần"}
        </button>
        {state.error && <span className="text-sm text-coral-700">{state.error}</span>}
        {state.success && <span className="text-sm text-mint-700">✓ Đã nộp — quản lý đã nhận được báo cáo.</span>}
      </div>
    </form>
  );
}
