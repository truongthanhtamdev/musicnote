"use client";

import { useState } from "react";

/** Nút sao chép link (đủ tên miền) để dán gửi phụ huynh qua Messenger / Zalo. */
export default function CopyLink({ path }: { path: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        const url = `${window.location.origin}${path}${window.location.search}`;
        try {
          await navigator.clipboard.writeText(url);
        } catch {
          window.prompt("Sao chép link này gửi phụ huynh:", url);
        }
        setDone(true);
        setTimeout(() => setDone(false), 2500);
      }}
      className="mt-2 rounded-xl bg-navy-800 px-3.5 py-2 text-sm font-semibold text-white hover:bg-navy-700"
    >
      {done ? "✓ Đã sao chép link" : "📋 Sao chép link gửi phụ huynh"}
    </button>
  );
}
