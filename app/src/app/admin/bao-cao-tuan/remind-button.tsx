"use client";

import { useState, useTransition } from "react";
import { remindStaffAction } from "@/actions/weekly";

export default function RemindButton({ staffId, monday, name }: { staffId: number; monday: string; name: string }) {
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState("");
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const res = await remindStaffAction(staffId, monday);
            setMsg(res.error ?? `✓ Đã nhắc ${name} (${res.sent} khách)`);
          })
        }
        className="rounded-lg bg-wood-500 hover:bg-wood-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60"
      >
        {pending ? "Đang gửi..." : "🔔 Nhắc"}
      </button>
      {msg && <span className="text-xs text-mint-700">{msg}</span>}
    </span>
  );
}
