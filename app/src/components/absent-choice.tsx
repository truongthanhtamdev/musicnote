/**
 * Học viên vắng: giáo viên BẮT BUỘC chọn tính buổi hay không — không chọn sẵn,
 * để mỗi buổi vắng là một quyết định có chủ ý (đối chiếu công và số tiết khớp).
 * Gửi lên ô `counts_as_used` = "1" (tính) / "0" (không tính).
 */
export function AbsentChoice({
  defaultValue,
  compact = false,
  idPrefix,
}: {
  /** Lựa chọn đã lưu (sửa buổi cũ); null / undefined là chưa chọn. */
  defaultValue?: boolean | null;
  compact?: boolean;
  idPrefix: string;
}) {
  const opts = [
    {
      value: "1",
      title: "Tính buổi",
      hint: "Off không phép / báo sát giờ — trừ 1 tiết của khách, giáo viên được tính công.",
      on: "peer-checked:border-amber-500 peer-checked:bg-amber-50",
    },
    {
      value: "0",
      title: "Không tính buổi",
      hint: "Khách có báo trước — không trừ tiết, không tính công.",
      on: "peer-checked:border-navy-500 peer-checked:bg-navy-50",
    },
  ];
  const checked = defaultValue == null ? undefined : defaultValue ? "1" : "0";
  return (
    <fieldset className={compact ? "flex flex-wrap items-center gap-1.5" : "mt-3 space-y-1.5"}>
      <legend className={compact ? "sr-only" : "text-sm font-semibold text-ink-800 mb-1.5"}>
        Học viên vắng — tính buổi hay không? <span className="text-coral-600">*</span>
      </legend>
      <div className={compact ? "flex gap-1.5" : "grid grid-cols-1 sm:grid-cols-2 gap-2"}>
        {opts.map((o) => (
          <label key={o.value} className="block cursor-pointer">
            <input
              type="radio"
              name="counts_as_used"
              value={o.value}
              required
              defaultChecked={checked === o.value}
              id={`${idPrefix}-abs-${o.value}`}
              className="peer sr-only"
            />
            <span
              className={`block rounded-xl border-2 border-navy-200 bg-white transition ${o.on} ${
                compact ? "px-2.5 py-1 text-xs font-semibold text-ink-700" : "px-3.5 py-2.5"
              }`}
            >
              {compact ? (
                o.title
              ) : (
                <>
                  <span className="block text-sm font-bold text-ink-900">{o.title}</span>
                  <span className="block text-xs text-ink-500 mt-0.5">{o.hint}</span>
                </>
              )}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
