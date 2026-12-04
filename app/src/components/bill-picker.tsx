"use client";

import { useRef, useState, useTransition } from "react";
import { attachBillAction } from "@/actions/finance";

/**
 * Thu nhỏ ảnh bill ngay trên điện thoại thành JPEG trước khi gửi: ảnh chụp
 * màn hình chuyển khoản có khi vài MB, gửi nguyên thì vượt giới hạn 1MB của
 * server action. Cạnh dài 1600px vẫn đọc rõ số tiền, mã giao dịch.
 */
export async function fileToJpegDataUrl(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Không đọc được ảnh"));
      el.src = url;
    });
    let max = 1600;
    let quality = 0.75;
    for (let i = 0; i < 4; i++) {
      const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.naturalWidth * scale);
      canvas.height = Math.round(img.naturalHeight * scale);
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL("image/jpeg", quality);
      if (data.length < 900_000) return data;
      max = Math.round(max * 0.8);
      quality -= 0.1;
    }
    throw new Error("Ảnh quá lớn");
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Ô chọn ảnh bill trong form thu tiền — gửi kèm qua ô ẩn tên `bill`. */
export function BillPicker({ name = "bill" }: { name?: string }) {
  const [data, setData] = useState("");
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <input type="hidden" name={name} value={data} />
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          setError("");
          try {
            setData(await fileToJpegDataUrl(file));
          } catch {
            setError("Không đọc được ảnh này, thử ảnh khác nhé");
          }
        }}
      />
      {data ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- ảnh xem trước từ máy người dùng */}
          <img src={data} alt="Ảnh bill" className="h-14 w-14 rounded-lg object-cover border border-navy-100" />
          <button
            type="button"
            onClick={() => input.current?.click()}
            className="text-xs font-semibold text-wood-700 hover:underline"
          >
            Đổi ảnh
          </button>
          <button type="button" onClick={() => setData("")} className="text-xs font-semibold text-coral-600">
            Bỏ ảnh
          </button>
        </>
      ) : (
        <button
          type="button"
          onClick={() => input.current?.click()}
          className="rounded-lg border border-dashed border-navy-300 bg-white px-3 py-2 text-xs font-semibold text-ink-700 hover:bg-ivory-100"
        >
          📷 Đính kèm ảnh bill (không bắt buộc)
        </button>
      )}
      {error && <span className="text-xs text-coral-600 w-full">{error}</span>}
    </div>
  );
}

/**
 * Trong danh sách khoản thu: có bill thì link xem, chưa có thì nút bổ sung
 * (chọn ảnh là lưu luôn, không cần bấm thêm).
 */
export function BillLink({ paymentId, hasBill }: { paymentId: number; hasBill: boolean }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);

  return (
    <span className="inline-flex items-center gap-1.5 shrink-0">
      {hasBill && (
        <a
          href={`/admin/bill/${paymentId}`}
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs font-semibold text-mint-700 hover:underline"
        >
          🧾 Xem bill
        </a>
      )}
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          setError("");
          let data: string;
          try {
            data = await fileToJpegDataUrl(file);
          } catch {
            setError("Ảnh lỗi");
            return;
          }
          startTransition(async () => {
            const res = await attachBillAction(paymentId, data);
            if (res.error) setError(res.error);
          });
        }}
      />
      <button
        type="button"
        disabled={pending}
        onClick={() => input.current?.click()}
        className={`text-xs font-semibold hover:underline disabled:opacity-60 ${hasBill ? "text-ink-400" : "text-wood-700"}`}
      >
        {pending ? "Đang lưu..." : hasBill ? "Đổi" : "+ Bổ sung bill"}
      </button>
      {error && <span className="text-xs text-coral-600">{error}</span>}
    </span>
  );
}
