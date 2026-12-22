"use client";

import { useActionState, useState } from "react";
import { importAttendanceExcelAction } from "@/actions/attendance";
import type { AttendanceExcelReport } from "@/lib/attendance-excel";
import { btn, field } from "@/components/ui";

/**
 * Sửa điểm danh bằng Excel: tải file (theo bộ lọc đang chọn) → sửa → tải lên.
 * Luôn "Xem trước" để soát danh sách thay đổi rồi mới "Cập nhật vào hệ thống".
 */
export default function AttendanceExcelPanel({
  from,
  to,
  extraQuery,
}: {
  /** Khoảng ngày đang lọc trên trang — mặc định cho ô ngày của file. */
  from: string;
  to: string;
  /** Bộ lọc khác của trang (giáo viên, trạng thái, học viên), dạng "&teacherId=6". */
  extraQuery: string;
}) {
  const [fromDate, setFromDate] = useState(from);
  const [toDate, setToDate] = useState(to);
  const badRange = !!fromDate && !!toDate && fromDate > toDate;
  const downloadHref = `/admin/attendance/excel?from=${fromDate}&to=${toDate}${extraQuery}`;
  const [state, action, pending] = useActionState(importAttendanceExcelAction, {} as AttendanceExcelReport);
  // Giữ file trong state: React xoá ô chọn file sau mỗi lần action chạy xong.
  const [file, setFile] = useState<File | null>(null);
  const submit = (commit: "0" | "1") => {
    if (!file) return;
    const fd = new FormData();
    fd.set("file", file);
    fd.set("commit", commit);
    action(fd);
  };
  const previewed = state.dryRun && (state.changes?.length ?? 0) > 0;

  return (
    <details className="rounded-2xl border border-navy-100 bg-white" open={state.rows !== undefined || !!state.error}>
      <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-ink-800">
        ✎ Sửa điểm danh bằng Excel <span className="font-normal text-ink-500">— tải về, sửa trên file, tải lên lại</span>
      </summary>
      <div className="space-y-3 border-t border-navy-100 p-4">
        <ol className="list-decimal space-y-1 pl-5 text-sm text-ink-600">
          <li>
            Chọn từ ngày nào đến ngày nào rồi tải file (giáo viên / trạng thái theo bộ lọc phía dưới):
            <span className="mt-1.5 flex flex-wrap items-center gap-2">
              <label className="text-xs text-ink-500" htmlFor="ax-from">
                Từ ngày
              </label>
              <input
                id="ax-from"
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="w-40 rounded-xl border border-navy-200 bg-white px-3 py-1.5 text-sm tabular"
              />
              <label className="text-xs text-ink-500" htmlFor="ax-to">
                đến ngày
              </label>
              <input
                id="ax-to"
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="w-40 rounded-xl border border-navy-200 bg-white px-3 py-1.5 text-sm tabular"
              />
              {badRange ? (
                <span className="text-xs text-coral-700">“Từ ngày” phải trước “đến ngày”</span>
              ) : (
                <a href={downloadHref} className={btn.secondary}>
                  ⬇ Tải Excel điểm danh
                </a>
              )}
            </span>
          </li>
          <li>
            Sửa ô trắng trên file: trạng thái, ngày, học thử, nội dung bài, ghi chú, học bù, nhận xét. Gõ <b>X</b> ở cột XOÁ để xoá buổi trùng.
            Thêm buổi bị sót: thêm dòng, để trống ID buổi, điền ID lớp + ngày.
          </li>
          <li>Tải file lên ở dưới → <b>Xem trước thay đổi</b> → soát lại → <b>Cập nhật vào hệ thống</b>.</li>
        </ol>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="file"
            accept=".xlsx"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            aria-label="Chọn file Excel điểm danh đã sửa"
            className={`${field} max-w-md file:mr-3 file:rounded-lg file:border-0 file:bg-ivory-100 file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-ink-700`}
          />
          <button type="button" disabled={!file || pending} onClick={() => submit("0")} className={btn.secondary}>
            {pending ? "Đang đọc..." : "Xem trước thay đổi"}
          </button>
          <button type="button" disabled={!file || pending || !previewed} onClick={() => submit("1")} className={btn.primary}>
            Cập nhật vào hệ thống
          </button>
        </div>
        <p className="text-xs text-ink-400">
          Sửa ở đây đi qua đúng quy tắc như sửa tay từng buổi: số buổi đã học của khách, lương giáo viên, thưởng học thử đều tính lại theo.
          Mọi thay đổi được ghi vào nhật ký.
        </p>

        {state.error && <p className="text-sm text-coral-700">{state.error}</p>}
        {state.rows !== undefined && (
          <div className="space-y-2 rounded-xl border border-navy-100 bg-ivory-50 p-3 text-sm">
            <p className="font-semibold text-ink-800">
              {state.dryRun
                ? `Xem trước: ${state.rows} dòng · ${state.changes?.length ?? 0} buổi có thay đổi · ${state.errors?.length ?? 0} dòng lỗi. Chưa ghi gì.`
                : `✓ Đã cập nhật ${state.applied ?? 0} buổi${state.errors?.length ? ` · ${state.errors.length} dòng lỗi (bỏ qua)` : ""}.`}
            </p>
            {!!state.errors?.length && (
              <ul className="space-y-0.5 text-coral-700">
                {state.errors.map((e, i) => (
                  <li key={i}>
                    ⚠ Dòng {e.row}: {e.message}
                  </li>
                ))}
              </ul>
            )}
            {!!state.changes?.length && (
              <ul className="max-h-96 divide-y divide-ivory-200 overflow-y-auto rounded-lg border border-ivory-200 bg-white">
                {state.changes.map((c, i) => (
                  <li key={i} className="px-3 py-1.5">
                    <b className="text-ink-800">{c.name}</b>
                    <span className="text-xs text-ink-400">
                      {" "}
                      · {c.id ? `ID buổi ${c.id}` : "buổi mới"} · dòng {c.row}
                    </span>
                    <span className="block text-xs text-ink-600">{c.items.join(" · ")}</span>
                  </li>
                ))}
              </ul>
            )}
            {state.dryRun && !state.changes?.length && <p className="text-ink-500">File không có gì khác so với hệ thống.</p>}
          </div>
        )}
      </div>
    </details>
  );
}
