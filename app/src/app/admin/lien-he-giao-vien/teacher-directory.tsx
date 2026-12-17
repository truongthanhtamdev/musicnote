"use client";

import { isZaloUrl, openZaloApp } from "@/lib/open-app";
import { useState, useTransition } from "react";
import { setTeacherGroupLinkAction } from "@/actions/teachers";
import type { BusySlotRow, ClassRow } from "@/lib/types";
import { TeacherScheduleGrid } from "@/components/teacher-schedule-grid";
import { ContactLinks } from "@/components/contact-links";

export interface DirectoryTeacher {
  id: number;
  rank: number;
  name: string;
  phone: string | null;
  zalo: string | null;
  subjects: string[];
  english: boolean;
  /** Số khách đang dạy. */
  active: number;
  classes: ClassRow[];
  busy: BusySlotRow[];
}

/** Ô dán / sửa link nhóm nội bộ của giáo viên (chỉ Quản lý trở lên). */
function GroupLinkEditor({ teacherId, current, onClose }: { teacherId: number; current: string | null; onClose?: () => void }) {
  const [value, setValue] = useState(current ?? "");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();
  function save() {
    setError("");
    startTransition(async () => {
      const r = await setTeacherGroupLinkAction(teacherId, value);
      if (r.error) setError(r.error);
      else {
        setSaved(true);
        onClose?.();
      }
    });
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <input
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setSaved(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") save();
        }}
        placeholder="Dán link nhóm Zalo / Messenger"
        aria-label="Link nhóm nội bộ của giáo viên"
        className="w-60 rounded-xl border border-navy-200 bg-white px-3 py-1.5 text-sm"
      />
      <button
        type="button"
        onClick={save}
        disabled={pending || (!value.trim() && !current)}
        className="rounded-xl bg-wood-500 hover:bg-wood-600 disabled:opacity-50 px-3 py-1.5 text-sm font-semibold text-white"
      >
        {pending ? "Đang lưu…" : "Lưu"}
      </button>
      {onClose && (
        <button type="button" onClick={onClose} className="text-xs font-semibold text-ink-500 hover:text-ink-800">
          Huỷ
        </button>
      )}
      {saved && <span className="text-xs text-mint-700">✓ Đã lưu</span>}
      {error && <span className="text-xs text-coral-700">{error}</span>}
    </div>
  );
}

export default function TeacherDirectory({
  teachers,
  subjects,
  canEditLinks = false,
}: {
  teachers: DirectoryTeacher[];
  subjects: string[];
  canEditLinks?: boolean;
}) {
  const [editing, setEditing] = useState<number | null>(null);
  const missing = teachers.filter((t) => !t.zalo).length;
  const [subject, setSubject] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  // Giáo viên không khai môn nào thì coi như dạy được mọi môn (giống trang Giao lớp).
  const shown = teachers.filter(
    (t) => !subject || t.subjects.length === 0 || t.subjects.some((s) => s.toLowerCase() === subject.toLowerCase())
  );

  return (
    <div className="space-y-3">
      {canEditLinks && missing > 0 && (
        <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
          Còn <b>{missing}</b> giáo viên chưa có link nhóm nội bộ — dán link vào ô cạnh tên giáo viên rồi bấm Lưu. Thực
          tập sinh giáo vụ bấm vào là mở đúng nhóm để hỏi nhận lớp.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {["", ...subjects].map((s) => (
          <button
            key={s || "all"}
            type="button"
            onClick={() => setSubject(s)}
            className={`rounded-full border px-3.5 py-1.5 text-sm font-semibold ${
              subject === s ? "bg-wood-500 border-wood-500 text-white" : "bg-white border-navy-200 text-ink-700"
            }`}
          >
            {s || "Tất cả môn"}
          </button>
        ))}
      </div>

      <ul className="space-y-3">
        {shown.map((t, i) => (
          <li key={t.id} className="rounded-2xl border border-navy-100 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-start gap-3">
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
                  i === 0 ? "bg-wood-500 text-white" : "bg-ivory-100 text-ink-600"
                }`}
                title="Thứ tự đề xuất"
              >
                {i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-ink-900">
                  {t.name}
                  {i === 0 && (
                    <span className="ml-2 rounded-md bg-wood-500 px-1.5 py-0.5 text-[10px] font-bold text-white align-middle">
                      Đề xuất liên hệ trước
                    </span>
                  )}
                </p>
                <p className="text-xs text-ink-500">{t.active} khách đang dạy</p>
                <p className="text-xs text-ink-600 mt-0.5">
                  {t.subjects.length ? t.subjects.join(", ") : "Chưa khai môn"}
                  {t.english ? " · dạy được tiếng Anh" : ""}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {canEditLinks && (editing === t.id || !t.zalo) ? (
                  <GroupLinkEditor
                    teacherId={t.id}
                    current={t.zalo}
                    onClose={t.zalo ? () => setEditing(null) : undefined}
                  />
                ) : t.zalo ? (
                  <>
                    <a
                      href={t.zalo}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => openZaloApp(e, t.zalo!)}
                      className={`rounded-xl px-3.5 py-2 text-sm font-semibold text-white ${
                        isZaloUrl(t.zalo) ? "bg-[#0068ff] hover:bg-[#0056d6]" : "bg-gradient-to-r from-[#00B2FF] to-[#A033FF]"
                      }`}
                    >
                      💬 {isZaloUrl(t.zalo) ? "Nhóm Zalo" : "Nhóm Messenger"}
                    </a>
                    {canEditLinks && (
                      <button
                        type="button"
                        onClick={() => setEditing(t.id)}
                        title="Sửa link nhóm"
                        className="rounded-lg px-2 py-1 text-xs font-semibold text-ink-500 hover:bg-ivory-100"
                      >
                        ✎
                      </button>
                    )}
                  </>
                ) : (
                  <span className="text-[11px] text-ink-400">Chưa có nhóm nội bộ</span>
                )}
                <ContactLinks phone={t.phone} />
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(open === t.id ? null : t.id)}
              className="text-xs font-semibold text-wood-700 hover:underline"
            >
              {open === t.id ? "▲ Ẩn lịch tuần" : "▼ Xem lịch tuần (giờ trống)"}
            </button>
            {open === t.id && (
              <TeacherScheduleGrid teacherId={t.id} classes={t.classes} busySlots={t.busy} mode="view" />
            )}
          </li>
        ))}
      </ul>
      {shown.length === 0 && <p className="text-sm text-ink-500">Chưa có giáo viên dạy môn này.</p>}
    </div>
  );
}
