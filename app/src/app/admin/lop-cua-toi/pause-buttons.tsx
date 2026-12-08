"use client";

import { useState, useTransition } from "react";
import { coordinatorSetStageAction } from "@/actions/classes";

type Simple = "studying" | "paused" | "done";
const OPTIONS: { value: Simple; label: string }[] = [
  { value: "studying", label: "Đang học" },
  { value: "paused", label: "Tạm OFF" },
  { value: "done", label: "Xong (DONE)" },
];

/**
 * Trạng thái khách đang học, chỉ 3 lựa chọn. Tạm OFF / Xong là lớp rời lịch
 * dạy của giáo viên (không bị nhắc điểm danh), còn lịch sử điểm danh, học
 * phí, gói học giữ nguyên. Chọn lại Đang học là lớp vào lịch từ buổi tới.
 */
export default function PauseButtons({
  classId,
  name,
  paused,
}: {
  classId: number;
  name: string;
  paused: boolean;
}) {
  const current: Simple = paused ? "paused" : "studying";
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const [value, setValue] = useState<Simple>(current);
  const [until, setUntil] = useState("");

  const save = (stage: Simple, date: string | null) =>
    startTransition(async () => {
      const res = await coordinatorSetStageAction(classId, stage, date);
      setError(res.error ?? "");
      if (res.error) setValue(current);
    });

  return (
    <div className="rounded-xl border border-navy-100 bg-white px-3 py-2 space-y-1.5">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-xs font-semibold text-ink-600">Trạng thái</span>
        <select
          value={value}
          disabled={pending}
          aria-label={`Trạng thái của ${name}`}
          onChange={(e) => {
            const v = e.target.value as Simple;
            setValue(v);
            setError("");
            if (v === "done" && !confirm(`${name} đã học xong? Lớp sẽ rời lịch dạy.`)) return setValue(current);
            if (v === "studying") save("studying", null);
            if (v === "done") save("done", null);
          }}
          className="rounded-lg border border-navy-200 bg-white px-2.5 py-1.5 text-sm font-semibold"
        >
          {OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        {pending && <span className="text-xs text-ink-400">Đang lưu...</span>}
      </div>
      {value === "paused" && !paused && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-ink-600">Dự kiến học lại (không bắt buộc):</span>
          <input
            type="date"
            value={until}
            onChange={(e) => setUntil(e.target.value)}
            className="rounded-md border border-navy-200 bg-white px-1.5 py-0.5"
          />
          <button
            type="button"
            disabled={pending}
            onClick={() => save("paused", until || null)}
            className="rounded-md bg-ink-700 px-2.5 py-1 font-semibold text-white disabled:opacity-60"
          >
            Xác nhận tạm OFF
          </button>
          <button type="button" onClick={() => setValue(current)} className="px-1 text-ink-500">
            Huỷ
          </button>
        </div>
      )}
      <p className="text-[11px] text-ink-500">
        {!paused
          ? "Tạm OFF hoặc Xong: lớp rời lịch dạy, vẫn giữ lịch sử học, học phí, số buổi còn lại."
          : "Lớp không nằm trong lịch dạy. Lịch sử học, học phí, số buổi còn lại vẫn giữ nguyên — chọn Đang học khi khách học lại."}
      </p>
      {error && <p className="text-xs text-coral-600">{error}</p>}
    </div>
  );
}
