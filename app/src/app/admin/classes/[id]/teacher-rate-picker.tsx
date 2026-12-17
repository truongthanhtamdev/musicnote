"use client";

import { useState, useTransition } from "react";
import { setClassTeacherRateAction } from "@/actions/classes";
import { DURATION_PAY_TABLE, payForDuration } from "@/lib/types";
import { formatVND } from "@/lib/format";

/**
 * Chốt mức lương giáo viên cho lớp ngay lúc phụ huynh đăng ký: bấm một mức của
 * bảng lương (60 phút) — buổi 45/30 phút tự tra bảng. "Theo GV" = dùng mức
 * chung trong hồ sơ giáo viên.
 */
export default function TeacherRatePicker({
  classId,
  classRate,
  teacherRate,
  teacherName,
  minutes,
}: {
  classId: number;
  /** Mức đã chốt cho lớp (60 phút), null = theo mức chung của giáo viên. */
  classRate: number | null;
  teacherRate: number | null;
  teacherName: string | null;
  /** Thời lượng lớp phụ huynh đăng ký. */
  minutes: number;
}) {
  const [value, setValue] = useState<number | null>(classRate);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const effective = value || teacherRate || 0;
  const perSession = payForDuration(effective, minutes);

  function pick(next: number | null) {
    setError("");
    setValue(next);
    startTransition(async () => {
      const r = await setClassTeacherRateAction(classId, next);
      if (r.error) setError(r.error);
    });
  }

  const chip = (active: boolean) =>
    `rounded-lg border px-2.5 py-1 text-xs font-semibold tabular transition disabled:opacity-60 ${
      active ? "border-wood-500 bg-wood-500 text-white" : "border-navy-200 bg-white text-ink-700 hover:border-wood-300"
    }`;

  return (
    <div className="mb-4 rounded-xl border border-navy-100 bg-ivory-50 p-3">
      <p className="text-xs font-semibold text-ink-600 mb-2">
        Lương giáo viên lớp này <span className="font-normal text-ink-400">(bấm chọn theo lúc phụ huynh đăng ký)</span>
      </p>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" disabled={pending} onClick={() => pick(null)} className={chip(value == null)}>
          Theo GV{teacherRate ? ` (${formatVND(teacherRate)})` : ""}
        </button>
        {DURATION_PAY_TABLE.map((r) => (
          <button
            key={r[60]}
            type="button"
            disabled={pending}
            onClick={() => pick(r[60])}
            className={chip(value === r[60])}
            title={`60': ${formatVND(r[60])} · 45': ${formatVND(r[45])} · 30': ${formatVND(r[30])}`}
          >
            {formatVND(r[60])}
          </button>
        ))}
      </div>
      <p className="mt-2 text-sm text-ink-700">
        Lớp {minutes} phút →{" "}
        {effective ? (
          <b className="tabular">{formatVND(perSession)}/buổi</b>
        ) : (
          <span className="text-amber-700">chưa có mức lương{teacherName ? ` cho ${teacherName}` : ""}</span>
        )}
        {value == null && teacherRate ? <span className="text-xs text-ink-400"> · theo mức chung của GV</span> : null}
      </p>
      {error && <p className="text-xs text-coral-700 mt-1">{error}</p>}
    </div>
  );
}
