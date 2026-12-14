"use client";

import { useActionState, useState } from "react";
import { recordPaymentAction, type PaymentState } from "@/actions/finance";
import { getSuggestedPackagePrice } from "@/lib/types";
import { formatVND, todayISO } from "@/lib/format";
import { MoneyInput } from "@/components/money-input";
import { NewAccountBox } from "../finance/new-payment-form";
import { BillLink, BillPicker } from "@/components/bill-picker";

const initialState: PaymentState = {};

/** "2026-12-03" → "03/12/2026". */
function dmy(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

/**
 * Thực tập sinh tự thu tiền khách của mình ngay trên thẻ khách: xem khách đã
 * đóng bao nhiêu, những lần nào, rồi ghi khoản mới (kèm tạo tài khoản đăng
 * nhập cho khách nếu chưa có). Sửa / xoá khoản thu vẫn là việc của chủ trung tâm.
 */
export default function CollectPayment({
  classId,
  name,
  subject,
  packageTotal,
  paidAmount,
  payments,
  hasAccount,
  loginPhone,
  existingAccountName,
}: {
  classId: number;
  name: string;
  subject: string;
  packageTotal: number | null;
  paidAmount: number;
  payments: { id: number; amount: number; paidAt: string; note: string | null; hasBill: boolean }[];
  hasAccount: boolean;
  loginPhone: string | null;
  existingAccountName: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState(recordPaymentAction, initialState);
  // Chọn khóa ngay lúc thu tiền ("bấm tiết"): 20 tiết, hoặc 50 tiết tặng 5.
  const [course, setCourse] = useState<0 | 20 | 50>(0);
  const suggested = course
    ? getSuggestedPackagePrice(subject, course)
    : packageTotal
      ? getSuggestedPackagePrice(subject, packageTotal)
      : null;
  const [amount, setAmount] = useState(suggested && paidAmount === 0 ? String(suggested) : "");
  function pickCourse(n: 0 | 20 | 50) {
    setCourse(n);
    const price = n ? getSuggestedPackagePrice(subject, n) : null;
    if (price) setAmount(String(price));
  }
  const [createAccount, setCreateAccount] = useState(!existingAccountName);
  const [formKey, setFormKey] = useState(0);

  // Lưu xong: đóng form, xoá số đã gõ. Làm ngay trong lúc render (không dùng
  // effect) theo cách form thu tiền ở trang Doanh thu đang làm.
  const [handled, setHandled] = useState(state);
  if (state !== handled) {
    setHandled(state);
    if (state.success) {
      setAmount("");
      setCourse(0);
      setFormKey((k) => k + 1);
      if (!state.account && !state.linkedTo) setOpen(false);
    }
  }

  return (
    <div className="rounded-xl bg-ivory-50 border border-navy-100 px-3 py-2.5 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-ink-500">Đã thu</span>
        <b className={`text-sm tabular ${paidAmount > 0 ? "text-mint-700" : "text-ink-400"}`}>
          {paidAmount > 0 ? formatVND(paidAmount) : "0đ"}
        </b>
        {payments.length > 0 && (
          <span className="text-[11px] text-ink-400">
            · {payments.length} lần, gần nhất {dmy(payments[0].paidAt)}
          </span>
        )}
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className={`ml-auto rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
            open ? "bg-white border border-navy-200 text-ink-700" : "bg-wood-500 text-white hover:bg-wood-600"
          }`}
        >
          {open ? "Đóng" : "💰 Thu tiền"}
        </button>
      </div>

      {state.account && <NewAccountBox account={state.account} />}
      {state.linkedTo && (
        <p className="text-xs text-mint-700 bg-mint-50 border border-mint-100 rounded-lg px-3 py-2">
          Đã gắn lớp vào tài khoản có sẵn <b>{state.linkedTo.name}</b> (đăng nhập {state.linkedTo.login}).
        </p>
      )}
      {state.success && !open && !state.account && !state.linkedTo && (
        <p className="text-xs text-mint-700">✓ Đã ghi nhận khoản thu.</p>
      )}
      {state.success && state.error && !open && <p className="text-xs text-coral-600">{state.error}</p>}
      {!open && payments.some((p) => !p.hasBill) && (
        <p className="text-[11px] text-amber-700">
          Còn {payments.filter((p) => !p.hasBill).length} khoản chưa có ảnh bill — bấm Thu tiền để xem và bổ sung.
        </p>
      )}

      {open && (
        <>
          {payments.length > 0 && (
            <ul className="text-xs text-ink-600 divide-y divide-ivory-200 border-y border-ivory-200">
              {payments.slice(0, 5).map((p) => (
                <li key={p.id} className="flex items-center gap-2 py-1">
                  <span className="tabular text-ink-400 w-20 shrink-0">{dmy(p.paidAt)}</span>
                  <b className="tabular">{formatVND(p.amount)}</b>
                  {p.note && <span className="truncate text-ink-500 min-w-0">· {p.note}</span>}
                  <span className="ml-auto">
                    <BillLink paymentId={p.id} hasBill={p.hasBill} />
                  </span>
                </li>
              ))}
            </ul>
          )}
          <form key={formKey} action={formAction} className="space-y-2">
            <input type="hidden" name="class_id" value={classId} />
            <div className="grid grid-cols-2 gap-2">
              <MoneyInput
                name="amount"
                required
                placeholder="Số tiền (VNĐ)"
                value={amount}
                onValueChange={setAmount}
                aria-label={`Số tiền ${name} đóng`}
                className="rounded-lg border border-navy-200 bg-white px-3 py-2 text-sm tabular w-full"
              />
              <input
                name="paid_at"
                type="date"
                required
                defaultValue={todayISO()}
                aria-label="Ngày thu"
                className="rounded-lg border border-navy-200 bg-white px-3 py-2 text-sm"
              />
            </div>
            <input
              name="note"
              placeholder="Ghi chú (VD: gói 20 buổi, chuyển khoản Vietcombank)"
              className="w-full rounded-lg border border-navy-200 bg-white px-3 py-2 text-sm"
            />
            <BillPicker />
            <input type="hidden" name="package_sessions" value={course || ""} />
            <input type="hidden" name="package_bonus" value={course === 50 ? 5 : 0} />
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-ink-500">Khóa khách mua:</span>
              {([
                [0, "Không đổi gói"],
                [20, "20 tiết"],
                [50, "50 tiết + 5 tặng"],
              ] as const).map(([n, text]) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => pickCourse(n)}
                  className={`rounded-lg border px-2 py-1 text-xs font-semibold ${
                    course === n ? "border-wood-500 bg-wood-50 text-wood-700" : "border-navy-200 bg-white text-ink-600"
                  }`}
                >
                  {text}
                </button>
              ))}
            </div>
            {course > 0 && (
              <p className="text-[11px] text-ink-500">
                {paidAmount > 0
                  ? `Khách đã từng đóng tiền nên đây là khóa mới ${course} tiết${course === 50 ? " + 5 tặng" : ""}: học hết khóa đang học thì tự đếm lại từ buổi 1.`
                  : `Gói của khách thành ${course} tiết${course === 50 ? " + 5 tặng" : ""}, lớp chuyển sang “Đang học”.`}
              </p>
            )}
            {suggested && (
              <p className="text-[11px] text-ink-400">
                Giá gói {course || packageTotal} buổi {subject}: {formatVND(suggested)} — sửa lại nếu khách đóng khác.
              </p>
            )}
            {!hasAccount && loginPhone && (
              <label className="flex items-start gap-2 text-xs text-ink-700 cursor-pointer">
                <input
                  type="checkbox"
                  name="create_account"
                  checked={createAccount}
                  onChange={(e) => setCreateAccount(e.target.checked)}
                  className="w-4 h-4 mt-0.5 accent-wood-600 shrink-0"
                />
                <span>
                  {existingAccountName ? (
                    <>
                      Gắn vào tài khoản có sẵn <b>{existingAccountName}</b> (số {loginPhone}) — chỉ tick khi đúng khách
                      này.
                    </>
                  ) : (
                    <>Tạo luôn tài khoản đăng nhập cho khách (tên đăng nhập {loginPhone}, mật khẩu hiện sau khi lưu).</>
                  )}
                </span>
              </label>
            )}
            {state.error && <p className="text-xs text-coral-600">{state.error}</p>}
            <button
              type="submit"
              disabled={pending}
              className="w-full rounded-lg bg-mint-600 hover:bg-mint-700 disabled:opacity-60 text-white text-sm font-semibold py-2"
            >
              {pending ? "Đang lưu..." : `Ghi nhận khoản thu của ${name}`}
            </button>
            <p className="text-[11px] text-ink-400">
              Ghi nhầm thì báo chủ trung tâm sửa — bạn không tự xoá được khoản đã ghi.
            </p>
          </form>
        </>
      )}
    </div>
  );
}
