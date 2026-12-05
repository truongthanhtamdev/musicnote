"use client";

import { useState, useTransition } from "react";
import { coordinatorSetStageAction } from "@/actions/classes";

/** Học thử xong mà khách không học / hẹn sau: đánh dấu để còn chăm lại, khỏi nằm mãi ở "Học thử xong". */
export default function StageButtons({ classId, name }: { classId: number; name: string }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const set = (stage: "not_studying" | "study_later", label: string) => {
    if (!confirm(`Đánh dấu ${name}: ${label}?`)) return;
    startTransition(async () => {
      const res = await coordinatorSetStageAction(classId, stage);
      setError(res.error ?? "");
    });
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <span className="text-ink-500">Khách không chốt?</span>
      <button
        type="button"
        disabled={pending}
        onClick={() => set("study_later", "Hẹn học sau")}
        className="rounded-lg border border-navy-200 bg-white px-2 py-1 font-semibold text-ink-700 hover:bg-ivory-100 disabled:opacity-60"
      >
        Hẹn học sau
      </button>
      <button
        type="button"
        disabled={pending}
        onClick={() => set("not_studying", "Không học")}
        className="rounded-lg border border-navy-200 bg-white px-2 py-1 font-semibold text-coral-600 hover:bg-coral-50 disabled:opacity-60"
      >
        Không học
      </button>
      {error && <span className="text-coral-600">{error}</span>}
    </div>
  );
}
