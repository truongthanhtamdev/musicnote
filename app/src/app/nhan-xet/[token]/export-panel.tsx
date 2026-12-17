"use client";

import { useState } from "react";

/**
 * Xuất lịch sử học ra Google Sheets (sheet tự cập nhật bằng IMPORTDATA) hoặc
 * tải Excel — chỉ hiện cho giáo viên / trung tâm.
 */
export default function ExportPanel({ token }: { token: string }) {
  const [step, setStep] = useState<string | null>(null);
  return (
    <div className="mt-3 rounded-xl bg-white p-3 text-sm">
      <p className="font-semibold text-ink-900">Xuất lịch sử học (mọi tháng) để gửi phụ huynh</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={async () => {
            const formula = `=IMPORTDATA("${window.location.origin}/nhan-xet/${token}/csv")`;
            try {
              await navigator.clipboard.writeText(formula);
              setStep("✓ Đã chép công thức. Trong Google Sheets vừa mở: bấm ô A1 → dán (Ctrl+V) → Enter. Sheet tự cập nhật khi giáo viên điểm danh thêm.");
            } catch {
              window.prompt("Chép công thức này, dán vào ô A1 của Google Sheets:", formula);
            }
            window.open("https://sheets.new", "_blank", "noopener");
          }}
          className="rounded-xl bg-[#188038] px-3.5 py-2 font-semibold text-white hover:brightness-110"
        >
          📊 Mở bằng Google Sheets
        </button>
        <a href={`/nhan-xet/${token}/xlsx`} className="rounded-xl border border-navy-200 bg-white px-3.5 py-2 font-semibold text-ink-700 hover:bg-ivory-100">
          ⬇ Tải Excel (.xlsx)
        </a>
      </div>
      {step && <p className="mt-2 rounded-lg bg-mint-50 px-3 py-2 text-mint-700">{step}</p>}
      <p className="mt-2 text-xs text-ink-500">
        Google Sheets: đặt tên file, bấm <b>Chia sẻ</b> → “Bất kỳ ai có đường liên kết đều xem được” → gửi link cho phụ huynh.
      </p>
    </div>
  );
}
