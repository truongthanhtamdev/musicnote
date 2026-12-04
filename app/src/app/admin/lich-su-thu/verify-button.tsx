"use client";

import { useTransition } from "react";
import { setPaymentVerifiedAction } from "@/actions/finance";

/** Ô đối chiếu: bấm một lần là đánh dấu đã kiểm tra với sao kê, bấm lại là bỏ. */
export default function VerifyButton({ id, verified, by }: { id: number; verified: boolean; by?: string }) {
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      title={verified && by ? `Đối chiếu: ${by}` : undefined}
      onClick={() =>
        startTransition(async () => {
          const res = await setPaymentVerifiedAction(id, !verified);
          if (res.error) alert(res.error);
        })
      }
      className={`whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold border transition disabled:opacity-60 ${
        verified
          ? "bg-mint-50 border-mint-200 text-mint-700 hover:bg-mint-100"
          : "bg-white border-navy-200 text-ink-600 hover:bg-ivory-100"
      }`}
    >
      {pending ? "..." : verified ? "✓ Đã đối chiếu" : "Đối chiếu"}
    </button>
  );
}
