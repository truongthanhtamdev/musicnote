"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { restoreCustomerAction } from "@/actions/classes";

/** Khôi phục khách đã xoá về trạng thái trước khi xoá. */
export default function RestoreButton({ ids }: { ids: number[] }) {
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          await restoreCustomerAction(ids);
          router.refresh();
        })
      }
      className="ml-auto rounded-lg bg-mint-600 hover:bg-mint-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60"
    >
      {pending ? "Đang khôi phục..." : "↩ Khôi phục"}
    </button>
  );
}
