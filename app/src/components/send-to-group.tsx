"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Modal } from "@/components/modal";
import { confirmMessengerBackupAction } from "@/actions/attendance";
import { IconCheck } from "@/components/icons";
import { btn } from "@/components/ui";
import { isZaloUrl, openLink } from "@/lib/open-app";
import { buildBackupMessage } from "@/lib/messenger-backup";
import { ATTENDANCE_STATUS_LABELS, type AttendanceStatus } from "@/lib/types";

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
  // "copied" = chỉ chép tin; "sent" = chép + mở nhóm.
  const [done, setDone] = useState<null | "copied" | "sent">(null);
  const [touch, setTouch] = useState(false);
  const [, startTransition] = useTransition();
  const ref = useRef<HTMLTextAreaElement>(null);
  const app = messengerUrl ? (isZaloUrl(messengerUrl) ? "Zalo" : "Messenger") : null;

  function fallbackCopy() {
    ref.current?.select();
    document.execCommand("copy");
  }

  function copyText(): Promise<void> {
    return navigator.clipboard
      ? navigator.clipboard.writeText(text).catch(() => fallbackCopy())
      : Promise.resolve(fallbackCopy());
  }

  function markDone(kind: "copied" | "sent") {
    setTouch(window.matchMedia?.("(pointer: coarse)").matches ?? false);
    setDone(kind);
    startTransition(() => confirmMessengerBackupAction(classId, sessionDate));
  }

  function copyOnly() {
    void copyText();
    markDone("copied");
  }

  function send() {
    // Chép tin XONG rồi mới mở nhóm — iPhone mở nhóm ngay trong tab này, mở
    // sớm quá thì tin chưa kịp vào bộ nhớ. Chép chỉ mất vài mili giây nên vẫn
    // còn trong cú bấm, trình duyệt không chặn mở app.
    void copyText().finally(() => {
      if (messengerUrl) openLink(messengerUrl);
    });
    markDone("sent");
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

      <div className="flex flex-col sm:flex-row gap-2">
        <button type="button" onClick={copyOnly} className={`${btn.secondary} sm:w-40 py-3 text-base justify-center`}>
          📋 Copy tin
        </button>
        {messengerUrl && (
          <button
            type="button"
            onClick={send}
            className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#00B2FF] to-[#A033FF] text-white py-3 text-base font-semibold hover:brightness-110"
          >
            📤 Copy &amp; gửi vào nhóm {app}
          </button>
        )}
      </div>

      {!messengerUrl && (
        <p className="text-xs text-ink-400">
          Lớp này chưa gắn link nhóm nên chưa có nút mở nhóm — copy tin rồi tự mở nhóm để dán. Gắn link nhóm ở Lịch
          dạy → Sửa để lần sau bấm là mở đúng nhóm.
        </p>
      )}
      {done && (
        <p className="text-sm text-mint-700">
          ✓ Đã copy tin{done === "sent" ? ` và mở nhóm ${app}` : ""} —{" "}
          {touch ? (
            <>
              giữ ngón tay vào ô chat → <b>Dán</b> → gửi.
            </>
          ) : (
            <>
              bấm vào ô chat, nhấn <b>Ctrl + V</b> (máy Mac: <b>⌘ + V</b>) → Enter.
            </>
          )}{" "}
          Nhớ gửi kèm hình ảnh buổi học nhé.
        </p>
      )}
      {done === "sent" && app === "Zalo" && !touch && (
        <p className="text-xs text-ink-500 bg-ivory-50 border border-navy-100 rounded-xl px-3 py-2">
          Máy tính: trang zalo.me mở ra → bấm <b>Mở Zalo</b>. Lần đầu trình duyệt hỏi “Mở Zalo?” → tick{" "}
          <b>Luôn cho phép</b> → Mở. Từ lần sau bấm là vào thẳng app Zalo PC.
        </p>
      )}

      {onDone && (
        <button type="button" onClick={onDone} className={`${btn.secondary} w-full py-2.5`}>
          {done ? "Xong" : "Để sau (gửi lại ở trang Hôm nay)"}
        </button>
      )}
    </div>
  );
}

export interface SendToGroupRequest {
  classId: number;
  sessionDate: string;
  message: string;
  messengerUrl: string | null | undefined;
  /** "Bé Bon · 17/12" */
  title?: string;
}

const EVENT = "send-to-group";

/**
 * Mở cửa sổ "Gửi điểm danh vào nhóm" sau khi lưu điểm danh. Cửa sổ nằm ở
 * layout giáo viên (SendToGroupHost), nên vẫn hiện dù thẻ lớp vừa điểm danh đã
 * rời khỏi danh sách "chưa điểm danh".
 */
export function showSendToGroup(req: SendToGroupRequest): void {
  // Gọi từ trong reducer của useActionState: đẩy sang lượt sau để không cập
  // nhật component khác giữa lúc React đang render.
  setTimeout(() => window.dispatchEvent(new CustomEvent<SendToGroupRequest>(EVENT, { detail: req })), 0);
}

export function SendToGroupHost() {
  const [req, setReq] = useState<SendToGroupRequest | null>(null);
  useEffect(() => {
    const on = (e: Event) => setReq((e as CustomEvent<SendToGroupRequest>).detail);
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
  return (
    <Modal open={!!req} onClose={() => setReq(null)} title="Gửi điểm danh vào nhóm" subtitle={req?.title}>
      {req && (
        <SendToGroupPanel
          key={`${req.classId}-${req.sessionDate}`}
          classId={req.classId}
          sessionDate={req.sessionDate}
          message={req.message}
          messengerUrl={req.messengerUrl}
          onDone={() => setReq(null)}
        />
      )}
    </Modal>
  );
}

/**
 * Gọi ngay sau khi lưu điểm danh thành công (trong action của form): soạn tin
 * từ đúng những gì vừa lưu và mở cửa sổ gửi nhóm. Giáo viên vắng thì bỏ qua.
 */
export function sendToGroupAfterSave(
  fd: FormData,
  o: {
    studentName: string;
    messengerUrl: string | null | undefined;
    fallbackNumber?: number;
    /** Kết quả lưu: buổi thứ mấy + khóa đang học do máy chủ đếm. */
    saved?: { sessionNumber?: number; course?: number };
  }
): void {
  const get = (k: string) => String(fd.get(k) || "");
  const status = (get("status") || "completed") as AttendanceStatus;
  if (status === "teacher_absent") return;
  const classId = Number(get("class_id"));
  const sessionDate = get("session_date");
  showSendToGroup({
    classId,
    sessionDate,
    messengerUrl: o.messengerUrl,
    title: `${o.studentName} · ${sessionDate.slice(8, 10)}/${sessionDate.slice(5, 7)}`,
    message: buildBackupMessage({
      studentName: o.studentName,
      sessionDate,
      status,
      statusLabel: ATTENDANCE_STATUS_LABELS[status],
      sessionNumber:
        get("is_trial") === "1"
          ? "0"
          : String(o.saved?.sessionNumber ?? "") ||
            get("session_number") ||
            (o.fallbackNumber ? String(o.fallbackNumber) : ""),
      course: o.saved?.course,
      lessonContent: get("lesson_content"),
      studentComment: get("student_comment"),
      homework: get("homework"),
      nextGoal: get("next_goal"),
      rescheduledDate: get("rescheduled_to_date"),
      rescheduledTime: get("rescheduled_to_time"),
      countsAsUsed: status === "student_absent" && get("counts_as_used") !== "0" && get("counts_as_used") !== "",
    }),
  });
}
