"use client";

import { useState } from "react";
import type { BusySlotRow, ClassRow } from "@/lib/types";
import type { TeacherScore } from "@/lib/teacher-score";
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
  score: TeacherScore;
  classes: ClassRow[];
  busy: BusySlotRow[];
}

export default function TeacherDirectory({ teachers, subjects }: { teachers: DirectoryTeacher[]; subjects: string[] }) {
  const [subject, setSubject] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  // Giáo viên không khai môn nào thì coi như dạy được mọi môn (giống trang Giao lớp).
  const shown = teachers.filter(
    (t) => !subject || t.subjects.length === 0 || t.subjects.some((s) => s.toLowerCase() === subject.toLowerCase())
  );

  return (
    <div className="space-y-3">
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
                title="Thứ tự ưu tiên"
              >
                {i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-ink-900">
                  {t.name}
                  {i === 0 && (
                    <span className="ml-2 rounded-md bg-wood-500 px-1.5 py-0.5 text-[10px] font-bold text-white align-middle">
                      Ưu tiên #1
                    </span>
                  )}
                </p>
                <p className="text-sm">
                  <span className="text-amber-500">
                    {t.score.score ? "★".repeat(t.score.score) + "☆".repeat(5 - t.score.score) : "☆☆☆☆☆"}
                  </span>
                  <span className="ml-2 text-xs text-ink-500">
                    {t.score.score ? "" : "chưa chấm · "}
                    {t.score.rating != null ? `KH chấm ${t.score.rating}★ (${t.score.ratingCount})` : "chưa có KH chấm"}
                    {t.score.keepRate != null ? ` · giữ chân ${t.score.keepRate}%` : ""} · {t.score.active} khách đang dạy
                  </span>
                </p>
                <p className="text-xs text-ink-600 mt-0.5">
                  {t.subjects.length ? t.subjects.join(", ") : "Chưa khai môn"}
                  {t.english ? " · dạy được tiếng Anh" : ""}
                </p>
                {t.score.note && <p className="text-xs text-ink-500 mt-0.5 italic">“{t.score.note}”</p>}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {t.zalo ? (
                  <a
                    href={t.zalo}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-xl bg-[#0068ff] hover:bg-[#0056d6] px-3.5 py-2 text-sm font-semibold text-white"
                  >
                    💬 Nhóm Zalo
                  </a>
                ) : (
                  <span className="text-[11px] text-ink-400">Chưa có nhóm Zalo</span>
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
