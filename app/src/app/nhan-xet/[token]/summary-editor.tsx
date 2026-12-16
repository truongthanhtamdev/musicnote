"use client";

import { useState, useTransition } from "react";
import { saveReportSummaryAction } from "@/actions/report";

/** Ô giáo viên viết nhận xét tổng kết tháng — chỉ hiện khi giáo viên / trung tâm đang đăng nhập. */
export default function SummaryEditor({ token, month, initial }: { token: string; month: string; initial: string }) {
  const [text, setText] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="mt-2 space-y-2 print:hidden">
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={4}
        placeholder="VD: Tháng này con tiến bộ rõ ở phần ghép vần, đọc được đoạn văn ngắn. Tháng sau cô sẽ tập trung luyện dấu thanh…"
        className="w-full rounded-xl border border-navy-200 bg-white px-3.5 py-2.5 text-sm focus:border-wood-400 focus:outline-none focus:ring-2 focus:ring-wood-500/20"
      />
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={pending || text === saved}
          onClick={() =>
            start(async () => {
              const r = await saveReportSummaryAction(token, month, text);
              if (r.error) return setMsg(r.error);
              setSaved(text);
              setMsg("Đã lưu — phụ huynh mở link là thấy.");
            })
          }
          className="rounded-xl bg-wood-500 px-4 py-2 text-sm font-semibold text-white hover:bg-wood-600 disabled:opacity-50"
        >
          {pending ? "Đang lưu…" : "Lưu tổng kết"}
        </button>
        {msg && <span className="text-sm text-ink-500">{msg}</span>}
      </div>
    </div>
  );
}
