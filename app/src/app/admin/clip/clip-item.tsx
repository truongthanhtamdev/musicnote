"use client";

import { useTransition } from "react";
import {
  deleteClipAction,
  setClipPublicAction,
  setClipTitleAction,
} from "@/actions/clips";
import { ClipPlayer } from "@/components/clip-player";
import type { ClipRow } from "@/lib/clip-url";
import { inlineAction } from "@/components/ui";

export default function ClipItem({
  clip,
  canEdit = true,
  canPublish = true,
  byLine,
}: {
  clip: ClipRow;
  /** Sửa mô tả / xoá: Quản lý, hoặc chính người thêm clip. */
  canEdit?: boolean;
  /** Bật / tắt hiện trên trang chủ: chỉ Quản lý. */
  canPublish?: boolean;
  /** "Thủy · 03/12" — ai thêm, ngày nào. */
  byLine?: string;
}) {
  const [pending, startTransition] = useTransition();

  return (
    <li className={pending ? "opacity-60" : ""}>
      <ClipPlayer clip={clip} />
      <p className="mt-2 text-sm font-medium text-ink-900 leading-snug">
        {clip.title || "(chưa có mô tả)"}
      </p>
      {clip.subject && (
        <p className="text-xs text-wood-600 font-semibold">{clip.subject}</p>
      )}
      {byLine && <p className="text-[11px] text-ink-400">{byLine}</p>}
      {canPublish ? (
        <label className="mt-2 flex items-center gap-2 text-xs text-ink-600">
          <input
            type="checkbox"
            checked={!!clip.is_public}
            disabled={pending}
            onChange={(e) =>
              startTransition(() =>
                setClipPublicAction(clip.id, e.target.checked),
              )
            }
            className="w-4 h-4 accent-wood-500"
          />
          Hiện trên trang chủ
        </label>
      ) : (
        <p
          className={`mt-2 text-xs font-semibold ${clip.is_public ? "text-mint-700" : "text-amber-700"}`}
        >
          {clip.is_public
            ? "✓ Đang hiện trên trang chủ"
            : "Chờ quản lý duyệt lên trang chủ"}
        </p>
      )}
      <div className="mt-1.5 flex items-center gap-3 text-xs">
        <a
          href={clip.url}
          target="_blank"
          rel="noopener noreferrer"
          className={`${inlineAction} font-semibold text-ink-500 hover:text-ink-900`}
        >
          Mở link gốc
        </a>
        {canEdit && (
          <>
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                const title = window.prompt(
                  "Mô tả hiện dưới clip (VD: Bé An — 3 tháng học Piano):",
                  clip.title ?? "",
                );
                if (title !== null)
                  startTransition(() => setClipTitleAction(clip.id, title));
              }}
              className={`${inlineAction} font-semibold text-wood-600 hover:text-wood-700`}
            >
              Sửa mô tả
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                if (
                  window.confirm(
                    "Xoá clip này khỏi web? (Clip trên kênh vẫn còn.)",
                  )
                ) {
                  startTransition(() => deleteClipAction(clip.id));
                }
              }}
              className={`${inlineAction} font-semibold text-coral-600 hover:text-coral-700`}
            >
              Xoá
            </button>
          </>
        )}
      </div>
    </li>
  );
}
