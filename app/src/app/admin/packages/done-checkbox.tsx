"use client";

import { useState, useTransition } from "react";
import { setClassStageAction } from "@/actions/classes";

/**
 * Ô tick DONE ở bảng Học viên & gói học: tick = học viên học xong (trạng thái
 * DONE), bỏ tick = quay lại "Đang học". Còn tiết chưa học mà tick DONE thì hỏi
 * lại cho chắc.
 */
export default function DoneCheckbox({
  classId,
  done,
  remaining,
  name,
}: {
  classId: number;
  done: boolean;
  remaining: number;
  name: string;
}) {
  const [checked, setChecked] = useState(done);
  const [pending, startTransition] = useTransition();
  return (
    <input
      type="checkbox"
      checked={checked}
      disabled={pending}
      aria-label={`Đánh dấu DONE cho ${name}`}
      title={checked ? "Bỏ tick để chuyển lại Đang học" : "Tick khi học viên đã học xong"}
      onChange={(e) => {
        const next = e.target.checked;
        if (next && remaining > 0 && !confirm(`${name} còn ${remaining} tiết chưa học. Vẫn đánh DONE?`)) return;
        if (!next && !confirm(`Bỏ DONE, chuyển ${name} về "Đang học"?`)) return;
        setChecked(next);
        startTransition(() => setClassStageAction(classId, next ? "done" : "studying"));
      }}
      className="w-5 h-5 cursor-pointer accent-[#e81123] disabled:opacity-50"
    />
  );
}
