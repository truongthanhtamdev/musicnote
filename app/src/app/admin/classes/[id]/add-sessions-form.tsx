"use client";

import { useActionState, useState } from "react";
import { addPackageSessionsAction } from "@/actions/classes";
import type { FormState } from "@/actions/teachers";
import { PACKAGE_OPTIONS, getSuggestedPackagePrice } from "@/lib/types";
import { formatVND, todayISO } from "@/lib/format";
import { MoneyInput } from "@/components/money-input";
import { BillPicker } from "@/components/bill-picker";

const initialState: FormState = {};

/**
 * Gia hạn kiểu cộng dồn: khách đang học dở gói mà đăng ký thêm buổi. Giữ nguyên
 * số buổi đã học, chỉ cộng thêm vào tổng — xem trước kết quả trước khi lưu.
 */
export default function AddSessionsForm({
  classId,
  subject,
  used,
  total,
  canRecordPayment,
}: {
  classId: number;
  subject: string;
  used: number;
  /** Tổng buổi được học hiện tại (gồm buổi tặng). */
  total: number;
  canRecordPayment: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState(addPackageSessionsAction, initialState);
  const [add, setAdd] = useState("");
  const [bonus, setBonus] = useState("0");
  const [amount, setAmount] = useState("");
  const [formKey, setFormKey] = useState(0);

  const [handled, setHandled] = useState(state);
  if (state !== handled) {
    setHandled(state);
    if (state.success) {
      setAdd("");
      setBonus("0");
      setAmount("");
      setFormKey((k) => k + 1);
      if (!state.error) setOpen(false);
    }
  }

  function pick(n: string) {
    setAdd(n);
    const suggested = getSuggestedPackagePrice(subject, Number(n));
    if (suggested) setAmount(String(suggested));
  }

  const addN = Number(add) || 0;
  const bonusN = Number(bonus) || 0;
  const newTotal = total + addN + bonusN;

  if (!open) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="rounded-lg bg-mint-600 hover:bg-mint-700 text-white text-sm font-semibold px-3.5 py-2"
        >
          ➕ Gia hạn: đăng ký thêm buổi
        </button>
        {state.success && <span className="text-sm text-mint-700">✓ Đã cộng thêm buổi vào gói.</span>}
      </div>
    );
  }

  return (
    <form key={formKey} action={formAction} className="rounded-xl border border-mint-200 bg-mint-50/50 p-3 space-y-2.5">
      <input type="hidden" name="class_id" value={classId} />
      <p className="text-sm font-semibold text-ink-900">➕ Khách đăng ký thêm buổi (giữ nguyên số buổi đã học)</p>
      <div className="grid grid-cols-2 gap-2.5">
        <div>
          <label className="block text-xs text-ink-500 mb-1" htmlFor="as-add">
            Số buổi đăng ký thêm
          </label>
          <input
            id="as-add"
            name="add_sessions"
            type="number"
            min={1}
            required
            value={add}
            onChange={(e) => pick(e.target.value)}
            placeholder="VD: 50"
            className="w-full rounded-xl border border-navy-200 bg-white px-3 py-2 text-sm tabular"
          />
        </div>
        <div>
          <label className="block text-xs text-ink-500 mb-1" htmlFor="as-bonus">
            Tặng thêm (buổi)
          </label>
          <input
            id="as-bonus"
            name="add_bonus"
            type="number"
            min={0}
            value={bonus}
            onChange={(e) => setBonus(e.target.value)}
            className="w-full rounded-xl border border-navy-200 bg-white px-3 py-2 text-sm tabular"
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs text-ink-400">Chọn nhanh:</span>
        {PACKAGE_OPTIONS.map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => pick(String(n))}
            className={`text-xs rounded-lg px-2 py-1 border ${
              add === String(n)
                ? "border-mint-500 bg-white text-mint-700 font-semibold"
                : "border-navy-200 bg-white text-ink-600 hover:bg-ivory-100"
            }`}
          >
            +{n} buổi
          </button>
        ))}
      </div>

      <p className="text-sm text-ink-700 bg-white rounded-lg border border-mint-100 px-3 py-2">
        Hiện tại: đã học <b className="tabular">{used}</b>/<b className="tabular">{total}</b> buổi
        {addN > 0 && (
          <>
            {" "}
            → sau khi lưu: <b className="tabular text-mint-700">{used}/{newTotal}</b> buổi, còn{" "}
            <b className="tabular text-mint-700">{Math.max(0, newTotal - used)}</b> buổi
          </>
        )}
      </p>

      {canRecordPayment && (
        <>
          <div className="grid grid-cols-2 gap-2.5">
            <MoneyInput
              name="amount"
              value={amount}
              onValueChange={setAmount}
              placeholder="Học phí đóng thêm"
              aria-label="Học phí đóng thêm"
              className="w-full rounded-xl border border-navy-200 bg-white px-3 py-2 text-sm tabular"
            />
            <input
              name="paid_at"
              type="date"
              defaultValue={todayISO()}
              aria-label="Ngày đóng"
              className="w-full rounded-xl border border-navy-200 bg-white px-3 py-2 text-sm"
            />
          </div>
          <input
            name="note"
            placeholder={`Ghi chú (mặc định: Gia hạn thêm ${addN || "…"} buổi)`}
            className="w-full rounded-xl border border-navy-200 bg-white px-3 py-2 text-sm"
          />
          {addN > 0 && getSuggestedPackagePrice(subject, addN) && (
            <p className="text-xs text-ink-400">
              Giá gợi ý {subject} {addN} buổi: {formatVND(getSuggestedPackagePrice(subject, addN)!)} — sửa nếu khác.
            </p>
          )}
          <BillPicker />
        </>
      )}

      {state.error && <p className="text-sm text-coral-600">{state.error}</p>}
      <div className="flex items-center gap-2">
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg bg-mint-600 hover:bg-mint-700 disabled:opacity-60 text-white text-sm font-semibold px-4 py-2"
        >
          {pending ? "Đang lưu..." : "Lưu gia hạn"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="text-sm text-ink-500 hover:text-ink-900">
          Huỷ
        </button>
      </div>
    </form>
  );
}
