"use client";

import { useActionState, useState, useTransition } from "react";
import { deletePaymentAction, recordPaymentAction, type PaymentState } from "@/actions/finance";
import { MoneyInput } from "@/components/money-input";
import { formatVND, todayISO, vnDate } from "@/lib/format";

export interface PaymentHistoryRow {
  id: number;
  amount: number;
  paid_at: string;
  note: string | null;
  recorded_by_name: string | null;
}

const initialState: PaymentState = {};

/**
 * Thu học phí — tách riêng khỏi "Gói học": chỉ bấm "Ghi nhận khoản thu" mới
 * cộng vào doanh thu, nên lưu gói học bao nhiêu lần cũng không ghi trùng tiền.
 * Bên dưới là lịch sử đóng tiền của khách (mọi buổi trong tuần của khách).
 */
export default function PaymentWidget({
  classId,
  history,
  suggestedPrice,
  suggestedLabel,
  canRecord,
  canDelete,
}: {
  classId: number;
  history: PaymentHistoryRow[];
  suggestedPrice: number | null;
  suggestedLabel: string;
  canRecord: boolean;
  canDelete: boolean;
}) {
  const [state, formAction, saving] = useActionState(recordPaymentAction, initialState);
  const [amount, setAmount] = useState("");
  const [formKey, setFormKey] = useState(0);
  const [pending, startTransition] = useTransition();
  const total = history.reduce((s, p) => s + p.amount, 0);

  // Ghi xong thì xoá ô số tiền — tránh bấm lần nữa là ghi trùng khoản thu.
  const [handled, setHandled] = useState(state);
  if (state !== handled) {
    setHandled(state);
    if (state.success) {
      setAmount("");
      setFormKey((k) => k + 1);
    }
  }

  return (
    <div className="bg-white rounded-2xl border border-navy-100 p-4 space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-semibold text-ink-900">Thu học phí</h2>
        <span className="text-sm text-ink-500">
          Đã thu: <b className="text-ink-900 tabular">{formatVND(total)}</b>
        </span>
      </div>

      {canRecord && (
        <form key={formKey} action={formAction} className="space-y-3 rounded-xl bg-ivory-50 border border-navy-100 p-3">
          <input type="hidden" name="class_id" value={classId} />
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-ink-500 mb-1" htmlFor="pay-amount">
                Số tiền khách đóng
              </label>
              <MoneyInput
                id="pay-amount"
                name="amount"
                value={amount}
                onValueChange={setAmount}
                placeholder="VD 7.500.000"
                className="w-full rounded-xl border border-navy-200 bg-white px-3 py-2 text-sm tabular"
              />
            </div>
            <div>
              <label className="block text-xs text-ink-500 mb-1" htmlFor="pay-date">
                Ngày đóng
              </label>
              <input
                id="pay-date"
                name="paid_at"
                type="date"
                defaultValue={todayISO()}
                className="w-full rounded-xl border border-navy-200 bg-white px-3 py-2 text-sm"
              />
            </div>
          </div>
          <input
            name="note"
            placeholder="Ghi chú (VD: đóng gói 20 tiết khóa 2, chuyển khoản)"
            className="w-full rounded-xl border border-navy-200 bg-white px-3 py-2 text-sm"
          />
          {suggestedPrice ? (
            <p className="text-xs text-ink-400">
              Giá gợi ý {suggestedLabel}: {formatVND(suggestedPrice)}{" "}
              <button
                type="button"
                onClick={() => setAmount(String(suggestedPrice))}
                className="font-semibold text-wood-600 hover:underline"
              >
                Điền giá này
              </button>
            </p>
          ) : null}
          {state.error && <p className="text-sm text-coral-600">{state.error}</p>}
          {state.success && <p className="text-sm text-mint-700">Đã ghi nhận khoản thu.</p>}
          <button
            type="submit"
            disabled={saving || !amount}
            className="rounded-xl bg-mint-600 hover:bg-mint-700 disabled:opacity-50 text-white text-sm font-semibold px-4 py-2"
          >
            {saving ? "Đang lưu..." : "Ghi nhận khoản thu"}
          </button>
        </form>
      )}

      <div>
        <p className="text-xs font-semibold text-ink-500 uppercase tracking-wide mb-1.5">
          Lịch sử đóng tiền ({history.length})
        </p>
        {history.length === 0 ? (
          <p className="text-sm text-ink-400">Chưa có khoản thu nào.</p>
        ) : (
          <ul className="divide-y divide-navy-100 rounded-xl border border-navy-100">
            {history.map((p) => (
              <li key={p.id} className="px-3 py-2 flex items-center justify-between gap-3 text-sm">
                <div className="min-w-0">
                  <p className="font-semibold text-ink-900 tabular">{formatVND(p.amount)}</p>
                  <p className="text-xs text-ink-500 truncate">
                    {vnDate(p.paid_at)}
                    {p.note ? ` · ${p.note}` : ""}
                    {p.recorded_by_name ? ` · ghi bởi ${p.recorded_by_name}` : ""}
                  </p>
                </div>
                {canDelete && (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => {
                      if (!confirm(`Xoá khoản thu ${formatVND(p.amount)} ngày ${vnDate(p.paid_at)}? Doanh thu sẽ trừ khoản này.`)) return;
                      startTransition(async () => {
                        await deletePaymentAction(p.id);
                      });
                    }}
                    className="shrink-0 text-xs font-semibold text-coral-600 hover:underline disabled:opacity-50"
                  >
                    Xoá
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
