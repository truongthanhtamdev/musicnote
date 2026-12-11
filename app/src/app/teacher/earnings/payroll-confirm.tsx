"use client";

import { useActionState, useState } from "react";
import { confirmPayrollAction, type ConfirmState } from "@/actions/payroll-confirm";

const initial: ConfirmState = {};

/**
 * Đối chiếu công tháng: tải file (mỗi khách một nhóm, có cột tick), so với
 * nhóm Messenger, rồi bấm Công đúng — hoặc Báo sai kèm ghi chú buổi nào lệch.
 */
export default function PayrollConfirm({
  period,
  from,
  to,
  paid,
  noMess,
  latest,
}: {
  period: string;
  from: string;
  to: string;
  paid: number;
  noMess: number;
  latest: { status: string; note: string | null; at: string } | null;
}) {
  const [state, action, pending] = useActionState(confirmPayrollAction, initial);
  const [mode, setMode] = useState<"" | "issue">("");
  const label = `${period.slice(5, 7)}/${period.slice(0, 4)}`;

  return (
    <div className="rounded-2xl border border-navy-100 bg-white p-4 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold text-ink-900">🧾 Đối chiếu công tháng {label}</h2>
        {latest && (
          <span
            className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
              latest.status === "ok" ? "bg-mint-50 text-mint-700" : "bg-amber-100 text-amber-800"
            }`}
          >
            {latest.status === "ok" ? "✓ Bạn đã xác nhận đúng" : "⚠ Bạn đã báo sai — chờ giáo vụ soát"}
          </span>
        )}
      </div>
      <ol className="text-sm text-ink-600 list-decimal pl-5 space-y-0.5">
        <li>
          Tải file đối chiếu — mỗi khách một nhóm, đủ ngày, buổi thứ mấy, tính công hay không, đã đăng Messenger chưa.
        </li>
        <li>So từng khách với nhóm Messenger của khách đó (link nhóm có sẵn trong file).</li>
        <li>Khớp hết thì bấm “Công đúng”. Lệch buổi nào thì bấm “Báo sai” và ghi rõ.</li>
      </ol>
      <p className="text-sm">
        <b className="tabular">{paid}</b> buổi tính công
        {noMess > 0 && (
          <span className="ml-2 font-semibold text-amber-700">· {noMess} buổi đã dạy chưa đăng Messenger</span>
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        <a
          href={`/teacher/earnings/doi-chieu?from=${from}&to=${to}`}
          className="rounded-xl border border-navy-200 bg-white px-3.5 py-2 text-sm font-semibold text-ink-700 hover:bg-ivory-100"
        >
          ⬇ Tải file đối chiếu (Excel)
        </a>
        <form action={action}>
          <input type="hidden" name="period" value={period} />
          <input type="hidden" name="status" value="ok" />
          <button
            type="submit"
            disabled={pending}
            className="rounded-xl bg-mint-600 hover:bg-mint-700 px-3.5 py-2 text-sm font-semibold text-white disabled:opacity-60"
          >
            ✓ Công đúng
          </button>
        </form>
        <button
          type="button"
          onClick={() => setMode(mode ? "" : "issue")}
          className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-sm font-semibold text-amber-800"
        >
          ⚠ Báo sai
        </button>
      </div>
      {mode === "issue" && (
        <form action={action} className="space-y-2">
          <input type="hidden" name="period" value={period} />
          <input type="hidden" name="status" value="issue" />
          <textarea
            name="note"
            rows={3}
            required
            placeholder="VD: Thiếu buổi 05/12 của MS Thủy (có đăng Mess); buổi 09/12 bé Na vắng có báo, không tính buổi"
            className="w-full rounded-xl border border-navy-200 px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={pending}
            className="rounded-xl bg-amber-600 px-3.5 py-2 text-sm font-semibold text-white disabled:opacity-60"
          >
            Gửi cho giáo vụ
          </button>
        </form>
      )}
      {latest?.note && <p className="text-xs text-ink-500">Ghi chú lần trước: {latest.note}</p>}
      {state.error && <p className="text-sm text-coral-700">{state.error}</p>}
      {state.success && <p className="text-sm text-mint-700">✓ Đã gửi — giáo vụ và quản lý đã nhận thông báo.</p>}
    </div>
  );
}
