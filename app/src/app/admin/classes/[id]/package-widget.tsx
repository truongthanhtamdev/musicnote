"use client";

import { useActionState, useState, useTransition } from "react";
import {
  saveClassPackageAction,
  setPackageAction,
  renewPackageAction,
  sharePackageAction,
} from "@/actions/classes";
import type { FormState } from "@/actions/teachers";
import { UsedSessionsEditor } from "@/components/used-sessions-editor";
import MarkPaidButton from "../../cham-khach/mark-paid-button";
import { PACKAGE_OPTIONS, getSuggestedPackagePrice } from "@/lib/types";
import { todayISO, formatVND } from "@/lib/format";
import { MoneyInput } from "@/components/money-input";
import type { PackageProgress, TuitionStatus } from "@/lib/queries";
import AddSessionsForm from "./add-sessions-form";

const initialState: FormState = {};

export default function PackageWidget({
  classId,
  subject,
  progress,
  siblingsWithPackage,
  tuition,
  canRecordPayment,
  wheelBonus = null,
  rateSlot = null,
}: {
  classId: number;
  subject: string;
  progress: PackageProgress | null;
  siblingsWithPackage: { id: number; label: string; progress: PackageProgress }[];
  tuition: TuitionStatus | null;
  canRecordPayment: boolean;
  /** Số buổi tặng khách quay trúng ở vòng quay may mắn (tìm theo số điện thoại). */
  wheelBonus?: number | null;
  /** Ô chọn mức lương giáo viên cho lớp (chỉ Quản lý trở lên). */
  rateSlot?: React.ReactNode;
}) {
  const [isPending, startTransition] = useTransition();
  const [state, formAction, saving] = useActionState(saveClassPackageAction, initialState);
  const [formKey, setFormKey] = useState(0);
  // Ô này là số buổi khách TRẢ TIỀN, không gồm buổi tặng — nên đọc `registered`
  // chứ không phải `total` (total = registered + bonus).
  const [total, setTotal] = useState(progress ? String(progress.registered) : "");
  // Chưa có gói mà khách từng quay trúng vòng quay: điền sẵn số buổi tặng đã hứa.
  const [bonus, setBonus] = useState(progress ? String(progress.bonus) : String(wheelBonus ?? 0));
  const [courseCount, setCourseCount] = useState(progress ? String(progress.courseCount) : "1");
  const [used, setUsed] = useState(progress ? String(progress.used) : "0");
  const [amount, setAmount] = useState("");

  // Lưu xong thì đồng bộ lại các ô theo số liệu mới từ server và xoá ô học
  // phí, tránh bấm lưu lần nữa là ghi trùng một khoản thu. Chỉnh state ngay
  // trong lúc render (thay vì dùng effect) đỡ được một vòng render thừa.
  const [handledState, setHandledState] = useState(state);
  if (state !== handledState) {
    setHandledState(state);
    if (state.success) {
      setTotal(progress ? String(progress.registered) : total);
      setBonus(progress ? String(progress.bonus) : bonus);
      setCourseCount(progress ? String(progress.courseCount) : courseCount);
      setUsed(progress ? String(progress.used) : used);
      setAmount("");
      setFormKey((k) => k + 1);
    }
  }

  // Đổi số buổi đăng ký thì gợi ý luôn học phí theo bảng giá — admin sửa lại
  // nếu khách được giá khác.
  function pickTotal(value: string) {
    setTotal(value);
    const suggested = getSuggestedPackagePrice(subject, Number(value));
    if (suggested) setAmount(String(suggested));
  }

  const suggested = getSuggestedPackagePrice(subject, Number(total));

  return (
    <div className="bg-white rounded-2xl border border-navy-100 p-4">
      <h2 className="font-semibold text-ink-900 mb-3 flex items-center gap-2">
        Gói học &amp; học phí
        {progress && (
          <span className="rounded-lg bg-navy-700 px-2 py-0.5 text-xs font-bold text-white">
            Khóa {progress.courseCount || 1}
          </span>
        )}
      </h2>
      {rateSlot}

      {progress ? (
        <div className="mb-4">
          <div className="flex items-baseline justify-between mb-1 gap-2">
            <UsedSessionsEditor progress={progress} size="sm" />
            {progress.used > progress.total ? (
              <span className="rounded-lg bg-coral-50 border border-coral-200 px-2 py-0.5 text-xs font-bold text-coral-700 shrink-0">
                Học vượt {progress.used - progress.total} tiết
              </span>
            ) : (
              <span
                className={`text-xs font-medium shrink-0 ${
                  progress.remaining <= 3 ? "text-amber-600" : "text-ink-400"
                }`}
              >
                Còn {progress.remaining} tiết
              </span>
            )}
          </div>
          {progress.queued > 0 && (
            <p className="mb-1 text-xs font-semibold text-mint-700">
              ✓ Đã đăng ký khóa mới {progress.queued} buổi — học hết {progress.total} buổi khóa này thì tự đếm lại từ buổi 1.
            </p>
          )}
          <div className="h-2 rounded-full bg-ivory-200 overflow-hidden">
            <div
              className={`h-full rounded-full ${
                progress.used > progress.total ? "bg-coral-500" : progress.remaining <= 3 ? "bg-amber-500" : "bg-wood-500"
              }`}
              style={{ width: `${Math.min(100, (progress.used / progress.total) * 100)}%` }}
            />
          </div>
          <p className="text-xs text-ink-400 mt-1">Bắt đầu tính từ {progress.startedAt}</p>
          {progress.sharedWith.length > 0 && (
            <p className="text-xs text-wood-600 mt-1">
              Dùng chung gói với {progress.sharedWith.length} lịch học khác của học viên này — học
              buổi nào cũng trừ chung vào {progress.total} tiết trên.
            </p>
          )}
        </div>
      ) : (
        <p className="text-sm text-ink-500 mb-4">Lớp chưa đăng ký gói — nhập bên dưới để đăng ký.</p>
      )}

      {tuition?.markedPaid ? (
        <p className="text-sm mb-3 flex flex-wrap items-center gap-2">
          <span className="rounded-lg bg-mint-50 border border-mint-200 px-2.5 py-1 text-xs font-semibold text-mint-700">
            ✓ Đã đóng tiền
          </span>
          <span className="text-xs text-ink-500">đánh dấu tay (thu ngoài hệ thống)</span>
          {canRecordPayment && (
            <MarkPaidButton classId={classId} name="khách này" paid={false} className="text-xs font-semibold text-ink-500 hover:text-coral-600" />
          )}
        </p>
      ) : (
        // Đánh dấu "đã đóng tiền" là việc của người thu tiền (Quản lý trở lên).
        canRecordPayment && tuition?.needsFollowUp && (
          <div className="mb-2">
            <MarkPaidButton classId={classId} name="Khách này" label="Bấm nếu khách đã đóng tiền (thu ngoài hệ thống)" />
          </div>
        )
      )}

      {tuition && !tuition.markedPaid && (tuition.paid > 0 || tuition.needsFollowUp) && (
        <p
          className={`text-sm mb-3 ${
            tuition.needsFollowUp ? "text-amber-700 font-medium" : "text-mint-700"
          }`}
        >
          {tuition.paid === 0
            ? "Chưa đóng học phí"
            : `Đã thu ${formatVND(tuition.paid)}${
                tuition.outstanding > 0 ? ` · còn thiếu ${formatVND(tuition.outstanding)}` : " · đã đủ"
              }`}
        </p>
      )}

      <form key={formKey} action={formAction} className="space-y-3 border-t border-navy-100 pt-3">
        <input type="hidden" name="class_id" value={classId} />

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-ink-500 mb-1" htmlFor="pk-total">
              Số buổi đã đăng ký
            </label>
            <input
              id="pk-total"
              name="total_sessions"
              type="number"
              min={1}
              required
              value={total}
              onChange={(e) => pickTotal(e.target.value)}
              placeholder="VD: 50"
              className="w-full rounded-xl border border-navy-200 px-3 py-2 text-sm tabular"
            />
          </div>
          <div>
            <label className="block text-xs text-ink-500 mb-1" htmlFor="pk-used">
              Đã học đến hiện tại
            </label>
            <input
              id="pk-used"
              name="used_sessions"
              type="number"
              min={0}
              value={used}
              onChange={(e) => setUsed(e.target.value)}
              className="w-full rounded-xl border border-navy-200 px-3 py-2 text-sm tabular"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-ink-500 mb-1" htmlFor="pk-bonus">
              Số buổi tặng
            </label>
            <input
              id="pk-bonus"
              name="bonus_sessions"
              type="number"
              min={0}
              value={bonus}
              onChange={(e) => setBonus(e.target.value)}
              placeholder="0"
              className="w-full rounded-xl border border-navy-200 px-3 py-2 text-sm tabular"
            />
          </div>
          <div>
            <label className="block text-xs text-ink-500 mb-1" htmlFor="pk-courses">
              Số khóa đã đăng ký
            </label>
            <input
              id="pk-courses"
              name="course_count"
              type="number"
              min={1}
              value={courseCount}
              onChange={(e) => setCourseCount(e.target.value)}
              className="w-full rounded-xl border border-navy-200 px-3 py-2 text-sm tabular"
            />
          </div>
        </div>

        {wheelBonus ? (
          <p className="text-xs text-wood-700 bg-wood-50 border border-wood-100 rounded-lg px-2.5 py-1.5">
            🎁 Khách quay trúng <b>+{wheelBonus} buổi tặng</b> khi đăng ký khóa ở vòng quay may mắn
            {progress ? " — nhớ cộng vào ô Số buổi tặng nếu chưa cộng." : " — đã điền sẵn vào ô Số buổi tặng."}
          </p>
        ) : null}

        {Number(bonus) > 0 && (
          <p className="text-xs text-ink-500">
            Tổng được học:{" "}
            <span className="font-semibold text-ink-900 tabular">
              {Number(total || 0) + Number(bonus || 0)} tiết
            </span>{" "}
            ({total || 0} đăng ký + {bonus} tặng). Học phí chỉ tính trên số buổi đăng ký.
          </p>
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-ink-400">Chọn nhanh:</span>
          {PACKAGE_OPTIONS.map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => pickTotal(String(n))}
              className={`text-xs rounded-lg px-2 py-1 border ${
                total === String(n)
                  ? "border-wood-400 bg-wood-50 text-wood-700 font-semibold"
                  : "border-navy-200 text-ink-600 hover:bg-ivory-100"
              }`}
            >
              {n} tiết
            </button>
          ))}
        </div>

        {canRecordPayment && (
          <>
            <div className="grid grid-cols-2 gap-3 pt-1">
              <div>
                <label className="block text-xs text-ink-500 mb-1" htmlFor="pk-amount">
                  Học phí đã đóng
                </label>
                <MoneyInput
                  id="pk-amount"
                  name="amount"
                  value={amount}
                  onValueChange={setAmount}
                  placeholder="Bỏ trống nếu chưa đóng"
                  className="w-full rounded-xl border border-navy-200 px-3 py-2 text-sm tabular"
                />
              </div>
              <div>
                <label className="block text-xs text-ink-500 mb-1" htmlFor="pk-paid-at">
                  Ngày đóng
                </label>
                <input
                  id="pk-paid-at"
                  name="paid_at"
                  type="date"
                  defaultValue={todayISO()}
                  className="w-full rounded-xl border border-navy-200 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <input
              name="note"
              placeholder="Ghi chú khoản thu (VD: đóng gói 50 tiết)"
              className="w-full rounded-xl border border-navy-200 px-3 py-2 text-sm"
            />
            <p className="text-xs text-ink-400 -mt-1">
              {suggested
                ? `Giá gợi ý cho ${subject} ${total} tiết: ${formatVND(suggested)} — sửa lại nếu khác.`
                : "Bỏ trống ô học phí nếu chỉ muốn cập nhật số buổi."}
            </p>
          </>
        )}

        {Number(used) > (Number(total) || 0) + (Number(bonus) || 0) && Number(total) > 0 && (
          <p className="text-sm rounded-lg bg-coral-50 border border-coral-200 px-3 py-2 text-coral-700">
            Đã học {used} tiết, gói chỉ {(Number(total) || 0) + (Number(bonus) || 0)} tiết →{" "}
            <b>học vượt {Number(used) - (Number(total) || 0) - (Number(bonus) || 0)} tiết</b>. Vẫn lưu được; khách sẽ
            hiện ở bộ lọc &quot;Học vượt&quot; để thu tiền / gia hạn.
          </p>
        )}
        {state.error && <p className="text-sm text-coral-600">{state.error}</p>}
        {state.success && (
          <p className="text-sm text-mint-600">Đã lưu gói học{canRecordPayment ? " và học phí" : ""}.</p>
        )}
        {state.success && state.notice && (
          <p className="text-sm font-semibold text-coral-700">⚠ {state.notice}</p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="submit"
            disabled={saving || isPending}
            className="bg-wood-500 hover:bg-wood-600 disabled:opacity-60 text-white text-sm font-medium rounded-lg px-4 py-2"
          >
            {saving ? "Đang lưu..." : progress ? "Cập nhật gói học" : "Đăng ký gói học"}
          </button>
          {progress && (
            <>
              <button
                type="button"
                disabled={isPending || saving}
                onClick={() => {
                  if (
                    confirm(
                      `Làm mới gói ${progress.total} tiết, đếm lại từ 0 tính từ hôm nay?\n\n` +
                        `Số buổi còn dư (${progress.remaining}) sẽ mất. Nếu khách đăng ký thêm buổi mà vẫn giữ buổi còn dư thì bấm "Gia hạn: đăng ký thêm buổi".`
                    )
                  ) {
                    startTransition(() => renewPackageAction(progress.packageId, progress.total));
                  }
                }}
                className="text-sm border border-navy-200 text-ink-600 hover:bg-ivory-100 rounded-lg px-3 py-1.5"
              >
                Làm mới (đếm lại từ 0)
              </button>
              <button
                type="button"
                disabled={isPending || saving}
                onClick={() => {
                  if (confirm("Bỏ gói học của lớp này? Lịch sử điểm danh vẫn giữ nguyên.")) {
                    startTransition(() => setPackageAction(classId, null));
                  }
                }}
                className="text-sm text-ink-400 hover:text-coral-600 rounded-lg px-2 py-1.5"
              >
                Bỏ gói
              </button>
            </>
          )}
        </div>
      </form>

      {progress && (
        <div className="mt-3 pt-3 border-t border-navy-100">
          <AddSessionsForm
            classId={classId}
            subject={subject}
            used={progress.used}
            total={progress.total}
            canRecordPayment={canRecordPayment}
          />
        </div>
      )}

      {siblingsWithPackage.length > 0 && (
        <div className="mt-3 pt-3 border-t border-navy-100">
          <label className="block text-xs text-ink-500 mb-1">
            Học viên này có lịch học khác đã có gói — dùng chung gói đó (học 2-3 buổi/tuần cùng trừ
            vào 1 gói):
          </label>
          <select
            defaultValue=""
            disabled={isPending}
            onChange={(e) => {
              if (e.target.value)
                startTransition(() => sharePackageAction(classId, Number(e.target.value)));
            }}
            className="w-full rounded-xl border border-navy-200 px-2 py-1.5 text-sm"
          >
            <option value="">-- Chọn lịch học để dùng chung gói --</option>
            {siblingsWithPackage.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label} (đã dùng {s.progress.used}/{s.progress.total} tiết)
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}
