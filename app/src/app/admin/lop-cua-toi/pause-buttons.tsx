"use client";

import { useState, useTransition } from "react";
import { coordinatorSetStageAction } from "@/actions/classes";

/**
 * Khách đang học xin nghỉ một thời gian: bấm Tạm OFF là lớp rời lịch dạy của
 * giáo viên (không bị nhắc điểm danh), còn lịch sử điểm danh, học phí, gói
 * học giữ nguyên. Khách quay lại thì bấm Cho học lại.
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
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [until, setUntil] = useState("");

  const run = (stage: "paused" | "studying") =>
    startTransition(async () => {
      const res = await coordinatorSetStageAction(classId, stage, stage === "paused" ? until || null : null);
      setError(res.error ?? "");
      if (!res.error) setOpen(false);
    });

  if (paused) {
    return (
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            if (confirm(`${name} học lại? Lớp sẽ vào lại lịch dạy từ buổi tới.`)) run("studying");
          }}
          className="rounded-lg bg-mint-600 hover:bg-mint-700 px-2.5 py-1 font-semibold text-white disabled:opacity-60"
        >
          ▶ Cho học lại
        </button>
        {error && <span className="text-coral-600">{error}</span>}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="rounded-lg border border-navy-200 bg-white px-2.5 py-1 font-semibold text-ink-600 hover:bg-ivory-100"
        >
          ⏸ Khách tạm OFF
        </button>
      ) : (
        <span className="flex flex-wrap items-center gap-1.5 rounded-lg bg-ivory-100 px-2 py-1.5">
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
            onClick={() => run("paused")}
            className="rounded-md bg-ink-700 px-2.5 py-1 font-semibold text-white disabled:opacity-60"
          >
            {pending ? "Đang lưu..." : "Xác nhận tạm OFF"}
          </button>
          <button type="button" onClick={() => setOpen(false)} className="px-1 text-ink-500">
            Huỷ
          </button>
          <span className="w-full text-[11px] text-ink-500">
            Lớp rời khỏi lịch dạy, giáo viên không bị nhắc điểm danh. Lịch sử học, học phí, số buổi còn lại giữ nguyên.
          </span>
        </span>
      )}
      {error && <span className="text-coral-600">{error}</span>}
    </div>
  );
}
