"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  mergeClassIntoAction,
  restoreCustomerAction,
  softDeleteCustomerAction,
  teacherPauseCustomerAction,
} from "@/actions/classes";

const btn = "rounded-lg border px-2.5 py-1 text-xs font-semibold disabled:opacity-60";

/**
 * Ba việc giáo viên tự làm với một khách — đều giữ lịch sử điểm danh, học phí:
 * bỏ khỏi lịch (Tạm OFF), gộp vào khách khác (khách bị ghi thành hai), xoá
 * (vào mục Khách đã xoá, khôi phục được nếu lỡ tay).
 */
export function CustomerActions({
  ids,
  mainId,
  name,
  paused,
  others,
}: {
  ids: number[];
  mainId: number;
  name: string;
  paused: boolean;
  others: { mainId: number; ids?: number[]; label: string; dupe?: boolean }[];
}) {
  const [mode, setMode] = useState<"" | "merge">("");
  const [target, setTarget] = useState("");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const run = (fn: () => Promise<{ error?: string }>) =>
    startTransition(async () => {
      try {
        const res = await fn();
        if (res.error) setError(res.error);
        else {
          setError("");
          setMode("");
          router.refresh();
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Có lỗi, thử lại nhé");
      }
    });
  const picked = others.find((o) => String(o.mainId) === target);
  const dupes = others.filter((o) => o.dupe);
  // Khách học 3–4 buổi/tuần bị ghi thành 3–4 thẻ: gộp hết các thẻ đó vào thẻ này một lần.
  const mergeAll = () => {
    if (!confirm(`Gộp cả ${dupes.length + 1} thẻ thành 1 khách ${name}? Các buổi về chung 1 thẻ, dùng chung gói; điểm danh và học phí giữ nguyên.`)) return;
    run(async () => {
      for (const o of dupes) {
        const res = await mergeClassIntoAction(o.mainId, mainId, o.ids ?? []);
        if (res.error) return res;
      }
      return {};
    });
  };
  const merge = (o: { mainId: number; label: string }) => {
    if (confirm(`Gộp "${name}" vào khách "${o.label}"? Các buổi về chung 1 thẻ, dùng chung gói; điểm danh và học phí giữ nguyên.`))
      run(() => mergeClassIntoAction(mainId, o.mainId, ids));
  };

  return (
    <div className="border-t border-navy-100 pt-2.5 space-y-2">
      {dupes.length > 1 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-300 bg-amber-100/70 px-2.5 py-2 text-xs text-amber-900">
          <span className="min-w-0 flex-1">
            🔗 Khách này đang bị ghi thành <b>{dupes.length + 1} thẻ</b> — học {dupes.length + 1} buổi/tuần thì gộp hết về 1 thẻ.
          </span>
          <button
            type="button"
            disabled={pending}
            onClick={mergeAll}
            className="rounded-lg bg-navy-700 px-3 py-1.5 font-semibold text-white disabled:opacity-60"
          >
            {pending ? "Đang gộp..." : `Gộp cả ${dupes.length + 1} thẻ thành 1 khách`}
          </button>
        </div>
      )}
      {dupes.map((o) => (
        <div
          key={o.mainId}
          className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs text-amber-800"
        >
          <span className="min-w-0 flex-1">
            🔗 Trùng khách với: <b>{o.label}</b>
          </span>
          <button
            type="button"
            disabled={pending}
            onClick={() => merge(o)}
            className="rounded-lg bg-navy-700 px-3 py-1.5 font-semibold text-white disabled:opacity-60"
          >
            {pending ? "Đang gộp..." : "Gộp thành 1 khách"}
          </button>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-1.5">
        <Link
          href={`/teacher/attendance?classId=${mainId}`}
          className={`${btn} border-navy-200 bg-white text-ink-700 hover:bg-ivory-100`}
        >
          📋 Xem / sửa điểm danh
        </Link>
        {!paused && (
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              if (confirm(`Bỏ ${name} khỏi lịch dạy (Tạm OFF)? Khách ẩn khỏi lịch dạy, lịch sử vẫn giữ; khách học lại thì mở mục “Khách đã bỏ khỏi lịch” cuối trang, chọn Đang học.`))
                run(() => teacherPauseCustomerAction(ids));
            }}
            className={`${btn} border-navy-200 bg-white text-ink-700 hover:bg-ivory-100`}
          >
            ⏸ Bỏ khỏi lịch
          </button>
        )}
        {others.length > 0 && (
          <button
            type="button"
            disabled={pending}
            onClick={() => setMode(mode === "merge" ? "" : "merge")}
            className={`${btn} ${mode === "merge" ? "border-navy-700 bg-navy-700 text-white" : "border-navy-200 bg-white text-ink-700 hover:bg-ivory-100"}`}
          >
            🔗 Gộp với khách khác
          </button>
        )}
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            if (confirm(`Xoá khách ${name}? Khách rời lịch dạy và chuyển xuống mục "Khách đã xoá" — lỡ tay thì bấm Khôi phục.`))
              run(() => softDeleteCustomerAction(ids));
          }}
          className={`${btn} ml-auto border-coral-100 bg-white text-coral-600 hover:bg-coral-50`}
        >
          🗑 Xoá khách
        </button>
      </div>
      {mode === "merge" && (
        <div className="rounded-lg bg-ivory-50 border border-ivory-200 p-2.5 space-y-2">
          <p className="text-xs text-ink-600">
            Khách này thật ra là <b>buổi khác của khách nào</b>? Gộp xong thành 1 khách học nhiều buổi/tuần, dùng chung gói,
            mang tên của khách được chọn. Điểm danh và học phí giữ nguyên.
          </p>
          <select
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            className="w-full rounded-lg border border-navy-200 bg-white px-2.5 py-1.5 text-sm"
          >
            <option value="">-- Chọn khách --</option>
            {others.map((o) => (
              <option key={o.mainId} value={o.mainId}>
                {`${o.dupe ? "🔗 " : ""}${o.label}`}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={!picked || pending}
            onClick={() => {
              if (picked) merge(picked);
            }}
            className="rounded-lg bg-navy-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
          >
            {pending ? "Đang gộp..." : "Gộp vào khách này"}
          </button>
        </div>
      )}
      {error && <p className="text-xs text-coral-700">{error}</p>}
    </div>
  );
}

/** Mục "Khách đã xoá": khôi phục về đúng trạng thái trước khi xoá. */
export function DeletedList({
  items,
}: {
  items: { ids: number[]; name: string; subject: string; schedule: string[]; at: string }[];
}) {
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState<string>("");
  const router = useRouter();
  if (!items.length) return null;
  return (
    <details className="rounded-2xl border border-navy-100 bg-white">
      <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-ink-700">
        🗑 Khách đã xoá ({items.length}) — bấm để xem, khôi phục nếu lỡ tay
      </summary>
      <ul className="divide-y divide-ivory-200 border-t border-ivory-200">
        {items.map((t) => (
          <li key={t.ids.join("-")} className="px-4 py-2.5 flex flex-wrap items-center gap-2 text-sm">
            <span className="min-w-0 flex-1">
              <b className="text-ink-800">{t.name}</b>
              <span className="text-xs text-ink-500">
                {" "}
                · {t.subject}
                {t.schedule.length ? ` · ${t.schedule.join(", ")}` : ""} · xoá {t.at.slice(8, 10)}/{t.at.slice(5, 7)}
              </span>
            </span>
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                setBusy(t.ids.join("-"));
                startTransition(async () => {
                  await restoreCustomerAction(t.ids);
                  router.refresh();
                });
              }}
              className="rounded-lg bg-mint-600 hover:bg-mint-700 px-3 py-1 text-xs font-semibold text-white disabled:opacity-60"
            >
              {pending && busy === t.ids.join("-") ? "Đang khôi phục..." : "↩ Khôi phục"}
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}
