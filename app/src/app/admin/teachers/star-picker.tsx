"use client";

import { useState, useTransition } from "react";
import { setTeacherStarsAction } from "@/actions/teachers";

/** Bấm sao là lưu điểm ưu tiên xếp lớp; bấm lại đúng số sao đang chọn để bỏ chấm. */
export default function StarPicker({ teacherId, score, name }: { teacherId: number; score: number | null; name: string }) {
  const [value, setValue] = useState(score);
  const [hover, setHover] = useState(0);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const shown = hover || value || 0;
  return (
    <div className="whitespace-nowrap">
      <div className={`inline-flex ${pending ? "opacity-60" : ""}`} onMouseLeave={() => setHover(0)}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            disabled={pending}
            onMouseEnter={() => setHover(n)}
            onClick={() => {
              const next = value === n ? null : n;
              const prev = value;
              setValue(next);
              startTransition(async () => {
                const res = await setTeacherStarsAction(teacherId, next);
                if (res.error) {
                  setValue(prev);
                  setError(res.error);
                } else setError("");
              });
            }}
            className={`px-0.5 text-xl leading-none transition ${n <= shown ? "text-amber-400" : "text-ink-200 hover:text-amber-200"}`}
            aria-label={`Chấm ${name} ${n} sao`}
            title={value === n ? "Bấm lại để bỏ chấm" : `${n} sao`}
          >
            ★
          </button>
        ))}
      </div>
      {!value && <span className="block text-[10px] text-ink-400">Chưa chấm</span>}
      {error && <span className="block text-[10px] text-coral-600">{error}</span>}
    </div>
  );
}
