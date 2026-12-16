"use client";

import { useState, useTransition } from "react";
import { getReportLinkAction } from "@/actions/report";

/**
 * Nút "Link nhận xét gửi phụ huynh": tạo (nếu chưa có) link riêng của khách,
 * sao chép để dán vào Messenger / Zalo, kèm nút mở xem trước / viết tổng kết.
 */
export function ReportLinkButton({ classId, compact = false }: { classId: number; compact?: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const get = () =>
    start(async () => {
      const r = await getReportLinkAction(classId);
      if (!r.path) return setMsg(r.error ?? "Không lấy được link");
      const full = `${window.location.origin}${r.path}`;
      setUrl(full);
      try {
        await navigator.clipboard.writeText(full);
        setMsg("✓ Đã sao chép link — dán gửi phụ huynh");
      } catch {
        setMsg("Bấm giữ link bên dưới để sao chép");
      }
    });

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={get}
          disabled={pending}
          className={`inline-flex items-center gap-1.5 rounded-xl border border-wood-300 bg-wood-50 font-semibold text-wood-700 hover:bg-wood-100 disabled:opacity-60 ${
            compact ? "px-2.5 py-1 text-xs" : "px-3 py-1.5 text-sm"
          }`}
        >
          📄 {pending ? "Đang lấy link…" : "Link nhận xét gửi phụ huynh"}
        </button>
        {url && (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className={`rounded-xl border border-navy-200 bg-white font-semibold text-ink-700 hover:bg-ivory-100 ${
              compact ? "px-2.5 py-1 text-xs" : "px-3 py-1.5 text-sm"
            }`}
          >
            Xem / viết tổng kết tháng
          </a>
        )}
      </div>
      {msg && <p className="text-xs text-mint-700">{msg}</p>}
      {url && <p className="break-all text-[11px] text-ink-400 select-all">{url}</p>}
    </div>
  );
}
