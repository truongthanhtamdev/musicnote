"use client";

import { useActionState, useState } from "react";
import { importTeacherClassesAction, type ClassExcelReport } from "@/actions/classes";
import { btn, field } from "@/components/ui";

/**
 * Xuất Excel lớp của giáo viên → sửa trên file → tải lên lại. Luôn "Xem trước"
 * để soát danh sách thay đổi rồi mới bấm "Cập nhật vào hệ thống".
 */
export default function ClassExcelPanel({
  teacherId,
  teacherName,
  teachers,
}: {
  teacherId?: number;
  teacherName?: string;
  /** Có danh sách thì cho tick chọn giáo viên cần xuất (trang danh sách giáo viên). */
  teachers?: { id: number; name: string; count: number }[];
}) {
  const [picked, setPicked] = useState<number[]>([]);
  const toggle = (id: number) => setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const allPicked = !!teachers?.length && picked.length === teachers.length;
  const [state, action, pending] = useActionState(importTeacherClassesAction, {} as ClassExcelReport);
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
    <div className="space-y-3">
      {teachers && teachers.length > 0 ? (
        <div className="space-y-2">
          <p className="text-sm font-semibold text-ink-800">
            Bước 1 · Chọn giáo viên cần xuất{" "}
            <span className="font-normal text-ink-500">({picked.length ? `đã chọn ${picked.length}` : "chưa chọn ai"})</span>
          </p>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setPicked(allPicked ? [] : teachers.map((t) => t.id))}
              className="rounded-full border border-navy-300 px-3 py-1 text-xs font-semibold text-ink-700 hover:bg-ivory-100"
            >
              {allPicked ? "Bỏ chọn tất cả" : "Chọn tất cả"}
            </button>
            {teachers.map((t) => {
              const on = picked.includes(t.id);
              return (
                <label
                  key={t.id}
                  className={`cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold ${
                    on ? "border-wood-500 bg-wood-500 text-white" : "border-navy-200 bg-white text-ink-700 hover:bg-ivory-100"
                  }`}
                >
                  <input type="checkbox" className="sr-only" checked={on} onChange={() => toggle(t.id)} />
                  {on ? "✓ " : ""}
                  {t.name} <span className={on ? "text-white/80" : "text-ink-400"}>({t.count})</span>
                </label>
              );
            })}
          </div>
          {picked.length > 0 ? (
            <a href={`/admin/teachers/excel?ids=${picked.join(",")}`} className={btn.primary}>
              ⬇ Xuất Excel lớp của {picked.length === 1 ? teachers.find((t) => t.id === picked[0])?.name : `${picked.length} giáo viên`}
            </a>
          ) : (
            <span className={`${btn.primary} pointer-events-none opacity-50`}>⬇ Chọn giáo viên để xuất Excel</span>
          )}
          <p className="text-sm font-semibold text-ink-800 pt-2">
            Bước 2 · Kiểm tra, sửa trên file Excel cho đúng · Bước 3 · Tải file đã sửa lên lại
          </p>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <a href={`/admin/teachers/excel${teacherId ? `?id=${teacherId}` : ""}`} className={btn.secondary}>
            ⬇ {teacherId ? `Xuất Excel lớp của ${teacherName ?? "giáo viên"}` : "Xuất Excel lớp của tất cả giáo viên"}
          </a>
          <span className="text-xs text-ink-500">Sửa trên file rồi tải lên lại ở ô bên dưới để cập nhật hàng loạt.</span>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="file"
          accept=".xlsx"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          aria-label="Chọn file Excel lớp đã sửa"
          className={`${field} max-w-md file:mr-3 file:rounded-lg file:border-0 file:bg-ivory-100 file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-ink-700`}
        />
        <button type="button" disabled={!file || pending} onClick={() => submit("0")} className={btn.secondary}>
          {pending ? "Đang đọc..." : "Xem trước thay đổi"}
        </button>
        <button type="button" disabled={!file || pending || !previewed} onClick={() => submit("1")} className={btn.primary}>
          Cập nhật vào hệ thống
        </button>
      </div>

      {state.error && <p className="text-sm text-coral-700">{state.error}</p>}
      {state.rows !== undefined && (
        <div className="rounded-xl border border-navy-100 bg-ivory-50 p-3 space-y-2 text-sm">
          <p className="font-semibold text-ink-800">
            {state.dryRun
              ? `Xem trước: ${state.rows} học viên · ${state.changes?.length ?? 0} học viên có thay đổi · ${state.errors?.length ?? 0} dòng lỗi. Chưa ghi gì.`
              : `✓ Đã cập nhật ${state.applied ?? 0} học viên${state.errors?.length ? ` · ${state.errors.length} dòng lỗi (bỏ qua)` : ""}.`}
          </p>
          {!!state.errors?.length && (
            <ul className="space-y-0.5 text-coral-700">
              {state.errors.map((e, i) => (
                <li key={i}>
                  ⚠ Sheet “{e.sheet}” dòng {e.row}: {e.message}
                </li>
              ))}
            </ul>
          )}
          {!!state.changes?.length && (
            <ul className="max-h-96 overflow-y-auto divide-y divide-ivory-200 rounded-lg bg-white border border-ivory-200">
              {state.changes.map((c, i) => (
                <li key={i} className="px-3 py-1.5">
                  <b className="text-ink-800">{c.name}</b>
                  <span className="text-xs text-ink-400">
                    {" "}
                    · {c.id ? `ID ${c.id}` : "buổi mới"} · sheet “{c.sheet}” dòng {c.row}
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
  );
}
