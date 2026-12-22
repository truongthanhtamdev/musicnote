"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { restoreCustomerAction, teacherPauseCustomerAction } from "@/actions/classes";

const btn = "rounded-lg border px-2.5 py-1 text-xs font-semibold disabled:opacity-60";

/**
 * Việc giáo viên tự làm với một khách: xem / sửa điểm danh và bỏ khỏi lịch
 * (chuyển "Không học", trả lớp về trung tâm, giữ lịch sử). Gộp lớp và xoá khách do quản lý làm trong hồ sơ lớp.
 */
export function CustomerActions({ ids, mainId, name, paused }: { ids: number[]; mainId: number; name: string; paused: boolean }) {
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const pause = () => {
    if (
      !confirm(
        `Bỏ ${name} khỏi lịch dạy?\n\nLớp chuyển sang trạng thái “Không học” và trả về trung tâm — không còn trong lịch và danh sách của bạn. Các buổi bạn đã dạy và tiền công vẫn giữ nguyên.\n\nKhách học lại thì nhắn quản lý mở lại lớp.`
      )
    )
      return;
    startTransition(async () => {
      try {
        const res = await teacherPauseCustomerAction(ids);
        if (res.error) setError(res.error);
        else {
          setError("");
          router.refresh();
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Có lỗi, thử lại nhé");
      }
    });
  };

  return (
    <div className="border-t border-navy-100 pt-2.5 space-y-2">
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
            onClick={pause}
            className={`${btn} border-navy-200 bg-white text-ink-700 hover:bg-ivory-100`}
          >
            ⏸ Bỏ khỏi lịch
          </button>
        )}
        <span className="ml-auto text-[11px] text-ink-400">Gộp lớp / xoá khách: nhắn quản lý</span>
      </div>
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
