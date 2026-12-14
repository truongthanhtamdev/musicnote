"use client";

import { useState, useTransition } from "react";
import { setTeacherScoreAction } from "@/actions/teachers";

/**
 * Quản lý chấm điểm giáo viên 1–5 sao: hệ thống ưu tiên giáo viên điểm cao
 * khi gợi ý xếp lớp (trang Giao lớp, Tạo lớp, Liên hệ giáo viên). Kèm link
 * nhóm Zalo của giáo viên để giáo vụ bấm vào liên hệ sắp lớp.
 */
export default function ScoreWidget({
  teacherId,
  score,
  note,
  zaloGroupUrl,
  stats,
  canScore,
}: {
  teacherId: number;
  score: number | null;
  note: string | null;
  zaloGroupUrl: string | null;
  stats: {
    rating: number | null;
    ratingCount: number;
    active: number;
    keepRate: number | null;
    convRate: number | null;
    trials: number;
    converted: number;
    autoScore: number | null;
  };
  /** Chỉ chủ trung tâm thấy / chấm điểm; quản lý khác chỉ sửa link nhóm Zalo. */
  canScore: boolean;
}) {
  const [value, setValue] = useState<number | null>(score);
  const [hover, setHover] = useState(0);
  const [text, setText] = useState(note ?? "");
  const [zalo, setZalo] = useState(zaloGroupUrl ?? "");
  const [msg, setMsg] = useState("");
  const [pending, startTransition] = useTransition();
  const shown = hover || value || 0;

  const save = (nextScore: number | null) =>
    startTransition(async () => {
      const res = await setTeacherScoreAction(teacherId, {
        score: nextScore,
        note: text,
        zaloGroupUrl: zalo,
      });
      setMsg(res.error ?? "✓ Đã lưu");
    });

  return (
    <div className="p-5 space-y-4">
      {canScore && (
        <>
          <div>
            <p className="text-xs font-semibold text-ink-500 mb-1">
              Điểm ưu tiên xếp lớp (chỉ bạn thấy)
            </p>
            <div
              className="flex items-center gap-1"
              onMouseLeave={() => setHover(0)}
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  disabled={pending}
                  onMouseEnter={() => setHover(n)}
                  onClick={() => {
                    setValue(n);
                    save(n);
                  }}
                  className={`text-3xl leading-none transition ${n <= shown ? "text-amber-400" : "text-ink-200"}`}
                  aria-label={`${n} sao`}
                >
                  ★
                </button>
              ))}
              <span className="ml-2 text-sm text-ink-600">
                {value ? `${value}/5` : "Chưa chấm"}
              </span>
              {value != null && (
                <button
                  type="button"
                  onClick={() => {
                    setValue(null);
                    save(null);
                  }}
                  className="ml-2 text-xs text-ink-400 hover:text-coral-600"
                >
                  Bỏ chấm
                </button>
              )}
            </div>
          </div>

          <p className="text-xs text-ink-500">
            Hệ thống tự chấm (tham khảo):{" "}
            <b className="text-amber-500">
              {stats.autoScore
                ? "★".repeat(stats.autoScore) + "☆".repeat(5 - stats.autoScore)
                : "chưa đủ dữ liệu"}
            </b>{" "}
            — chốt lớp mới{" "}
            {stats.convRate != null
              ? `${stats.convRate}% (${stats.converted}/${stats.trials} khách học thử)`
              : `chưa đủ (${stats.trials} khách học thử)`}
            , giữ lớp cũ{" "}
            {stats.keepRate != null ? `${stats.keepRate}%` : "chưa đủ"}.
          </p>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-ivory-50 border border-ivory-200 py-2">
              <p className="text-lg font-bold text-ink-900 tabular">
                {stats.rating ?? "–"}
              </p>
              <p className="text-[11px] text-ink-500">
                Khách chấm ({stats.ratingCount} lượt)
              </p>
            </div>
            <div className="rounded-xl bg-ivory-50 border border-ivory-200 py-2">
              <p className="text-lg font-bold text-ink-900 tabular">
                {stats.keepRate != null ? `${stats.keepRate}%` : "–"}
              </p>
              <p className="text-[11px] text-ink-500">Giữ chân khách</p>
            </div>
            <div className="rounded-xl bg-ivory-50 border border-ivory-200 py-2">
              <p className="text-lg font-bold text-ink-900 tabular">
                {stats.active}
              </p>
              <p className="text-[11px] text-ink-500">Khách đang dạy</p>
            </div>
          </div>
        </>
      )}

      <div className="space-y-2">
        {canScore && (
          <>
            <label className="block text-xs font-semibold text-ink-500">
              Ghi chú đánh giá (chỉ bạn thấy)
            </label>
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="VD: dạy trẻ nhỏ rất tốt, đúng giờ, ưu tiên lớp Piano cơ bản"
              className="w-full rounded-xl border border-navy-200 px-3 py-2 text-sm"
            />
          </>
        )}
        <label className="block text-xs font-semibold text-ink-500">
          Link nhóm Zalo với giáo viên
        </label>
        <input
          value={zalo}
          onChange={(e) => setZalo(e.target.value)}
          placeholder="https://zalo.me/g/..."
          className="w-full rounded-xl border border-navy-200 px-3 py-2 text-sm"
        />
        <div className="flex items-center gap-3">
          <button
            type="button"
            disabled={pending}
            onClick={() => save(value)}
            className="rounded-xl bg-navy-700 hover:bg-navy-800 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
          >
            {pending ? "Đang lưu..." : "Lưu"}
          </button>
          {msg && (
            <span
              className={`text-sm ${msg.startsWith("✓") ? "text-mint-700" : "text-coral-700"}`}
            >
              {msg}
            </span>
          )}
        </div>
      </div>
      {canScore && (
        <p className="text-[11px] text-ink-400">
          Thứ tự gợi ý xếp lớp hiện theo: điểm quản lý chấm → điểm khách chấm →
          tỉ lệ giữ chân khách → ai ít lớp hơn. Chưa chấm tính như 3 sao. Điểm
          hệ thống (chốt lớp mới + giữ lớp cũ) đang để tham khảo, sau này sẽ
          thay điểm chấm tay. Chỉ bạn thấy điểm; giáo viên, giáo vụ và quản lý
          khác chỉ thấy thứ tự đề xuất.
        </p>
      )}
    </div>
  );
}
