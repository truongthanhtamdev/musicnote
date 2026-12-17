"use client";

import { useRef, useState, useTransition } from "react";
import { confirmMessengerBackupAction } from "@/actions/attendance";
import { IconCheck } from "@/components/icons";
import { btn } from "@/components/ui";
import { isZaloUrl, openLink } from "@/lib/open-app";

/**
 * Hiện ngay sau khi lưu điểm danh: tin soạn sẵn theo mẫu chung (sửa được) và
 * nút "Gửi điểm danh vào nhóm" — chép tin, mở đúng nhóm Zalo / Messenger của
 * lớp (điện thoại mở thẳng app) và đánh dấu buổi này đã đăng lên nhóm.
 */
export function SendToGroupPanel({
  classId,
  sessionDate,
  message,
  messengerUrl,
  onDone,
}: {
  classId: number;
  sessionDate: string;
  message: string;
  messengerUrl: string | null | undefined;
  onDone?: () => void;
}) {
  const [text, setText] = useState(message);
  const [sent, setSent] = useState(false);
  const [, startTransition] = useTransition();
  const ref = useRef<HTMLTextAreaElement>(null);
  const app = messengerUrl ? (isZaloUrl(messengerUrl) ? "Zalo" : "Messenger") : null;

  function fallbackCopy() {
    ref.current?.select();
    document.execCommand("copy");
  }

  function send() {
    // Chép tin XONG rồi mới mở nhóm — iPhone mở nhóm ngay trong tab này, mở
    // sớm quá thì tin chưa kịp vào bộ nhớ. Chép chỉ mất vài mili giây nên vẫn
    // còn trong cú bấm, trình duyệt không chặn mở app.
    const copyDone = navigator.clipboard
      ? navigator.clipboard.writeText(text).catch(() => fallbackCopy())
      : Promise.resolve(fallbackCopy());
    if (messengerUrl) void copyDone.finally(() => openLink(messengerUrl));
    setSent(true);
    startTransition(() => confirmMessengerBackupAction(classId, sessionDate));
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-mint-700 bg-mint-50 border border-mint-100 rounded-xl px-3 py-2 flex items-center gap-2">
        <IconCheck className="w-4 h-4 shrink-0" />
        Đã lưu điểm danh. Gửi tin này vào nhóm lớp cho phụ huynh:
      </p>

      <textarea
        ref={ref}
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={10}
        aria-label="Tin điểm danh gửi vào nhóm"
        className="w-full rounded-xl border border-navy-200 bg-ivory-50 px-3 py-2 text-sm leading-relaxed"
      />

      <button
        type="button"
        onClick={send}
        className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#00B2FF] to-[#A033FF] text-white py-3 text-base font-semibold hover:brightness-110"
      >
        📤 {app ? `Gửi điểm danh vào nhóm ${app}` : "Chép tin điểm danh"}
      </button>

      {!messengerUrl && (
        <p className="text-xs text-ink-400">
          Lớp này chưa gắn link nhóm — nút chỉ chép tin. Gắn link nhóm ở Lịch dạy → Sửa để lần sau bấm là mở đúng
          nhóm.
        </p>
      )}
      {sent && (
        <p className="text-sm text-mint-700">
          ✓ Đã chép tin{messengerUrl ? ` và mở nhóm ${app}` : ""} — giữ ngón tay vào ô chat → <b>Dán</b> → gửi.
          Nhớ gửi kèm hình ảnh buổi học nhé.
        </p>
      )}

      {onDone && (
        <button type="button" onClick={onDone} className={`${btn.secondary} w-full py-2.5`}>
          {sent ? "Xong" : "Để sau (gửi ở mục “Gửi bản sao lên nhóm” trang Hôm nay)"}
        </button>
      )}
    </div>
  );
}
